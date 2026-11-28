import { load, type CheerioAPI } from "cheerio";
import { isIP } from "node:net";
import { createHash } from "node:crypto";
import { extractDocumentText } from "./document-extraction.ts";

const USER_AGENT = "EduCoreBot";
const PAGE_LIMIT = 10;
const MAX_HTML_BYTES = 5_000_000;
const MAX_DOCUMENT_BYTES = 12_000_000;
const robotsCache = new Map<string, Promise<string>>();

export type ScrapedCategory =
  | "overview"
  | "news"
  | "contact"
  | "extracurricular"
  | "teachers"
  | "classTeachers"
  | "places"
  | "admissions"
  | "jobVacancies"
  | "textbooks"
  | "timetable"
  | "regulations"
  | "documents"
  | "studyPlans"
  | "consultations"
  | "specialty"
  | "profile"
  | "faculty"
  | "galleries"
  | "departments"
  | "studyPrograms"
  | "academicCalendar"
  | "examSessions"
  | "tuitionFees"
  | "scholarships"
  | "internationalPrograms"
  | "studentActivities";

export interface ScrapeOptions {
  maxPages?: number;
  maxSectionPages?: number;
  maxNewsArticles?: number;
  maxDocuments?: number;
  maxGalleryImages?: number;
  requestDelayMs?: number;
  trustedHosts?: string[];
  seedUrls?: { url: string; category: ScrapedCategory }[];
}

function isSourceProtectionError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return /(?:HTTP|returned HTTP)\s+(?:401|403|429|503)\b/i.test(message);
}

async function fetchGalleryImage(url: URL, trustedHosts: Set<string>): Promise<Uint8Array> {
  let current = url;
  for (let redirectCount = 0; redirectCount <= 4; redirectCount++) {
    if (
      !["http:", "https:"].includes(current.protocol) ||
      !isPublicHostname(current.hostname) ||
      !trustedHosts.has(canonicalHost(current.hostname))
    ) {
      throw new Error(`Refusing image URL outside the official site: ${current.href}`);
    }
    if (!(await isAllowedByRobots(current))) throw new Error(`robots.txt disallows ${current.href}`);
    const response = await fetch(current, {
      redirect: "manual",
      headers: { "user-agent": USER_AGENT, accept: "image/*" },
      signal: AbortSignal.timeout(10_000),
    });
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const location = response.headers.get("location");
      if (!location) throw new Error(`${current.href} redirected without a location`);
      if (redirectCount === 4) throw new Error(`Too many redirects for ${url.href}`);
      current = new URL(location, current);
      continue;
    }
    if (!response.ok) throw new Error(`${current.href} returned HTTP ${response.status}`);
    const contentType = response.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
    if (!contentType?.startsWith("image/")) throw new Error("Gallery URL did not return an image.");
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.length > 2_000_000) throw new Error("Gallery thumbnail exceeds 2 MB.");
    const isJpeg = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
    const isPng = bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
    const isWebp = new TextDecoder().decode(bytes.subarray(8, 12)) === "WEBP";
    const isGif = new TextDecoder().decode(bytes.subarray(0, 3)) === "GIF";
    if (!isJpeg && !isPng && !isWebp && !isGif) {
      throw new Error("Gallery response does not have a recognized image signature.");
    }
    return bytes;
  }
  throw new Error(`Could not fetch gallery image ${url.href}`);
}

export type ContentQualityStatus =
  | "sufficient_content"
  | "needs_review"
  | "insufficient_content"
  | "duplicate"
  | "extraction_failed";

export type TemporalStatus = "current" | "upcoming" | "historical" | "undated";

export interface ScrapedLink {
  category: ScrapedCategory;
  title: string;
  url: string;
  sourcePage: string;
}

export interface ScrapedNews {
  title: string;
  url: string;
  summary: string | null;
  publishedAt: string | null;
  sourcePage: string;
}

export interface ScrapedDocument extends ScrapedLink {
  category: ScrapedCategory;
  originalText: string;
  extractedText: string;
  publishedAt: string | null;
  qualityStatus: ContentQualityStatus;
  qualityReason: string | null;
  extractionMethod: string;
  errorDetails: string | null;
  academicPeriod: string | null;
  temporalStatus: TemporalStatus;
}

export interface ScrapedImage {
  imageUrl: string;
  sourceUrl: string;
  caption: string;
  qualityStatus: ContentQualityStatus;
  qualityReason: string | null;
  contentHash: string | null;
}

export interface ScrapedPage {
  url: string;
  category: ScrapedCategory | null;
  title: string;
  description: string | null;
  originalText: string;
  text: string;
  qualityStatus: ContentQualityStatus;
  qualityReason: string | null;
  extractionMethod: string;
  extractionErrors: string[];
  address: string | null;
  phone: string | null;
  email: string | null;
  links: ScrapedLink[];
  documents: ScrapedDocument[];
  images: ScrapedImage[];
  news: ScrapedNews[];
  academicPeriod: string | null;
  temporalStatus: TemporalStatus;
}

export interface ScrapeResult {
  homepageUrl: string;
  description: string | null;
  address: string | null;
  phone: string | null;
  email: string | null;
  pages: ScrapedPage[];
  errors: string[];
  coverage: {
    pendingSections: number;
    pendingNewsArticles: number;
    pendingDocuments: number;
    blockedBySource: boolean;
    complete: boolean;
  };
  summaries?: { category: string; summary: string; contentHash: string; sourceUrl: string | null }[];
  summaryWarning?: string;
}

interface RobotsRule {
  allow: boolean;
  pattern: string;
}

function normalizedText(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

function normalizedKey(value: string): string {
  return normalizedText(value).toLocaleLowerCase("bg-BG")
    .replace(/[^\p{L}\p{N}]+/gu, " ");
}

export function extractAcademicPeriod(text: string): string | null {
  const currentStart = new Date().getFullYear() - (new Date().getMonth() < 8 ? 1 : 0);
  const matches = [...text.matchAll(/\b(20\d{2})\s*[-–/]\s*(20\d{2}|\d{2})\b/g)]
    .map((match) => {
      const start = Number(match[1]);
      const endPart = match[2];
      const end = endPart.length === 2
        ? Math.floor(start / 100) * 100 + Number(endPart) + (Number(endPart) < start % 100 ? 100 : 0)
        : Number(endPart);
      return { start, end };
    })
    .filter(({ start, end }) => end > start && end <= start + 10);
  matches.sort((a, b) => Math.abs(a.start - currentStart) - Math.abs(b.start - currentStart));
  const match = matches[0];
  return match ? `${match.start}/${match.end}` : null;
}

export function temporalStatusForPeriod(period: string | null): TemporalStatus {
  if (!period) return "undated";
  const start = Number(period.split("/")[0]);
  const currentStart = new Date().getFullYear() - (new Date().getMonth() < 8 ? 1 : 0);
  if (start > currentStart) return "upcoming";
  if (Number(period.split("/")[1]) < currentStart + 1) return "historical";
  return "current";
}

function canonicalHost(hostname: string): string {
  return hostname.toLowerCase().replace(/^www\./, "");
}

function isPublicHostname(hostname: string): boolean {
  const normalized = hostname.toLowerCase();
  return !isIP(normalized) &&
    normalized.includes(".") &&
    !/(?:^|\.)(?:localhost|local|internal|test)$/.test(normalized);
}

function parseRobotsRules(text: string): RobotsRule[] {
  const groups: { agents: string[]; rules: RobotsRule[] }[] = [];
  let current: { agents: string[]; rules: RobotsRule[] } | null = null;
  let groupHasRules = false;

  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.split("#", 1)[0].trim();
    if (!line) continue;

    const separator = line.indexOf(":");
    if (separator < 0) continue;
    const key = line.slice(0, separator).trim().toLowerCase();
    const value = line.slice(separator + 1).trim();

    if (key === "user-agent") {
      if (!current || groupHasRules) {
        current = { agents: [], rules: [] };
        groups.push(current);
        groupHasRules = false;
      }
      current.agents.push(value.toLowerCase());
      continue;
    }

    if (current && (key === "allow" || key === "disallow") && value) {
      current.rules.push({ allow: key === "allow", pattern: value });
      groupHasRules = true;
    }
  }

  const exact = groups.filter((group) =>
    group.agents.some((agent) => agent === USER_AGENT.toLowerCase()),
  );
  const applicable = exact.length
    ? exact
    : groups.filter((group) => group.agents.includes("*"));
  return applicable.flatMap((group) => group.rules);
}

function robotsPatternMatches(pattern: string, target: string): boolean {
  const endAnchored = pattern.endsWith("$");
  const body = endAnchored ? pattern.slice(0, -1) : pattern;
  const escaped = body.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*");
  return new RegExp(`^${escaped}${endAnchored ? "$" : ""}`).test(target);
}

async function getRobotsText(origin: string): Promise<string> {
  const cached = robotsCache.get(origin);
  if (cached) return cached;

  const result = (async () => {
    const response = await fetch(new URL("/robots.txt", origin), {
      headers: { "user-agent": USER_AGENT },
      signal: AbortSignal.timeout(10_000),
    });
    if (response.status === 404 || response.status === 410) return "";
    if (!response.ok) {
      throw new Error(`robots.txt returned HTTP ${response.status}`);
    }
    return response.text();
  })();
  robotsCache.set(origin, result);
  try {
    return await result;
  } catch (error) {
    robotsCache.delete(origin);
    throw error;
  }
}

async function isAllowedByRobots(url: URL): Promise<boolean> {
  const rules = parseRobotsRules(await getRobotsText(url.origin));
  const target = `${url.pathname}${url.search}`;
  let matchingRule: RobotsRule | null = null;
  for (const rule of rules) {
    if (
      robotsPatternMatches(rule.pattern, target) &&
      (!matchingRule || rule.pattern.length > matchingRule.pattern.length ||
        (rule.pattern.length === matchingRule.pattern.length && rule.allow))
    ) {
      matchingRule = rule;
    }
  }
  return matchingRule?.allow ?? true;
}

async function fetchHtml(url: URL): Promise<{ url: URL; $: CheerioAPI } | null> {
  if (!["http:", "https:"].includes(url.protocol)) return null;
  let current = url;
  let response: Response | null = null;
  for (let redirectCount = 0; redirectCount <= 4; redirectCount++) {
    if (!isPublicHostname(current.hostname)) {
      throw new Error(`Refusing non-public hostname: ${current.hostname}`);
    }
    if (!(await isAllowedByRobots(current))) return null;
    response = await fetch(current, {
      redirect: "manual",
      headers: {
        "user-agent": USER_AGENT,
        accept: "text/html,application/xhtml+xml",
      },
      signal: AbortSignal.timeout(15_000),
    });
    if (![301, 302, 303, 307, 308].includes(response.status)) break;
    const location = response.headers.get("location");
    if (!location) throw new Error(`${current.href} redirected without a location`);
    if (redirectCount === 4) throw new Error(`Too many redirects for ${url.href}`);
    current = new URL(location, current);
    if (!["http:", "https:"].includes(current.protocol)) {
      throw new Error(`Refusing redirect to unsupported protocol: ${current.protocol}`);
    }
  }
  if (!response) throw new Error(`Could not fetch ${url.href}`);
  if (!response.ok) throw new Error(`${current.href} returned HTTP ${response.status}`);

  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("text/html") && !contentType.includes("application/xhtml+xml")) {
    return null;
  }
  const contentLength = Number(response.headers.get("content-length") ?? 0);
  if (contentLength > MAX_HTML_BYTES) {
    throw new Error(`HTML page exceeds ${MAX_HTML_BYTES} bytes`);
  }
  return { url: current, $: load(await response.text()) };
}

async function fetchDocument(url: URL): Promise<Uint8Array> {
  let current = url;
  for (let redirectCount = 0; redirectCount <= 4; redirectCount++) {
    if (!["http:", "https:"].includes(current.protocol) || !isPublicHostname(current.hostname)) {
      throw new Error(`Refusing unsupported document URL: ${current.href}`);
    }
    if (!(await isAllowedByRobots(current))) throw new Error(`robots.txt disallows ${current.href}`);
    const response = await fetch(current, {
      redirect: "manual",
      headers: { "user-agent": USER_AGENT, accept: "application/pdf,application/octet-stream,*/*;q=0.1" },
      signal: AbortSignal.timeout(20_000),
    });
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const location = response.headers.get("location");
      if (!location) throw new Error(`${current.href} redirected without a location`);
      if (redirectCount === 4) throw new Error(`Too many redirects for ${url.href}`);
      current = new URL(location, current);
      continue;
    }
    if (!response.ok) throw new Error(`${current.href} returned HTTP ${response.status}`);
    const size = Number(response.headers.get("content-length") ?? 0);
    if (size > MAX_DOCUMENT_BYTES) throw new Error(`Document exceeds ${MAX_DOCUMENT_BYTES} bytes`);
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.length > MAX_DOCUMENT_BYTES) throw new Error(`Document exceeds ${MAX_DOCUMENT_BYTES} bytes`);
    return bytes;
  }
  throw new Error(`Could not fetch ${url.href}`);
}

function classifySection(text: string): ScrapedCategory | null {
  const value = text.toLocaleLowerCase("bg-BG");
  if (/submit.?news|add.?news|publish.?news|default\./.test(value)) return null;
  if (/новин|news|събит|event|актуалн/.test(value)) return "news";
  if (/контакт|свържете се|contact|reach.?us/.test(value)) return "contact";
  if (/академичен календар|academic calendar/.test(value)) return "academicCalendar";
  if (/изпитна сесия|изпит|exam session/.test(value)) return "examSessions";
  if (/такс|tuition|fees/.test(value)) return "tuitionFees";
  if (/стипенд|scholarship/.test(value)) return "scholarships";
  if (/еразъм|erasmus|международ|international mobility/.test(value)) return "internationalPrograms";
  if (/студентски съвет|клубове и състави|спорт и туризъм|student.?clubs/.test(value)) return "studentActivities";
  if (/катедр|department/.test(value)) return "departments";
  if (/факултет|faculty|структур/.test(value)) return "faculty";
  if (/разписани|график|timetable|schedule/.test(value)) return "timetable";
  if (/педагогически персонал|преподавател|учител|teacher|staff/.test(value)) return "teachers";
  if (/ръководство|управление/.test(value)) return "teachers";
  if (/класни ръководители|класен ръководител|class teacher/.test(value)) return "classTeachers";
  if (/правилник|регламент|етичен кодекс|regulation|rules|policy/.test(value)) return "regulations";
  if (/учебник|учебна литература|textbook|bibliograph/.test(value)) return "textbooks";
  if (/обучение|образователна програм|учебна програм|study program|degree program|education/.test(value)) return "studyPrograms";
  if (/учебен план|учебни план|curricul|study.?plan/.test(value)) return "studyPlans";
  if (/консултац|приемно време|consultation|office.?hours/.test(value)) return "consultations";
  if (/специалност|specialt/.test(value)) return "specialty";
  if (/профил|profile/.test(value)) return "profile";
  if (/галери|gallery/.test(value)) return "galleries";
  if (/извънклас|клуб|спорт|ученически живот|extracurricular|student.?life|clubs?/.test(value)) return "extracurricular";
  if (/свободна длъжност|свободна позиция|обявен конкурс за работа|job vacancy/.test(value)) return "jobVacancies";
  if (/прием|кандидатств|admission|application|candidate/.test(value)) return "admissions";
  if (/документ|образец|заявлен|формуляр|administrative|document|forms?/.test(value)) return "documents";
  return null;
}

const categoryEvidence: Record<Exclude<ScrapedCategory, "overview">, RegExp> = {
  news: /новин|събит|публикац|news|event/i,
  contact: /контакт|адрес|тел\.?|телефон|e-?mail|@|contact/i,
  extracurricular: /клуб|инициатив|проект|състезан|извънклас|дейност|club|project/i,
  teachers: /педагогически персонал|педагогически състав|академичен състав|учителски екип|учителски състав|преподавателски състав|списък на учителите|списък на преподавателите|ръководство|teacher/i,
  classTeachers: /класен ръководител|класни ръководители|кабинет|class teacher/i,
  places: /свободни места|свободна позиция|вакант|обявен конкурс|план-прием|държавен прием|прием след \w+|профил\/професия/i,
  admissions: /(?:прием\s+(?:на|след|в)|кандидатств|кандидатстудент|admission|application|свободни места)/i,
  jobVacancies: /свободна длъжност|свободна (?:работна )?позиция|конкурс за заемане на длъжност|обявен конкурс|job vacancy/i,
  textbooks: /учебник|учебна литература|списък с учебници|учебно помагало|textbook/i,
  timetable: /разписани|график|звънец|понеделник|вторник|сряда|четвъртък|петък|timetable/i,
  regulations: /правилник|наредба|етичен кодекс|регламент|regulation|policy/i,
  documents: /служебна бележка|образец|заявлен|формуляр|заповед|документ/i,
  studyPlans: /уч[еe]бен план|уч[еe]бна програм|curriculum|study plan/i,
  consultations: /консултац|приемно време|office hours/i,
  specialty: /специалност|професионално направление|degree program/i,
  profile: /профил|профилиран|profile/i,
  faculty: /факултет|faculty/i,
  galleries: /галери|gallery/i,
  departments: /катедр|department/i,
  studyPrograms: /образователна програм|учебна програм|бакалавър|магистър|докторант|study program|degree program/i,
  academicCalendar: /академичен календар|academic calendar/i,
  examSessions: /изпитна сесия|график на изпит|изпит|exam session/i,
  tuitionFees: /такси за обуч|семестриална такса|такса за обучение|tuition|fees/i,
  scholarships: /стипенд|scholarship/i,
  internationalPrograms: /еразъм|erasmus|международна мобилност|international program/i,
  studentActivities: /студентски съвет|студентски клуб|клубове и състави|спорт и туризъм|student.?clubs/i,
};

function hasUsefulCategoryEvidence(category: ScrapedCategory, text: string): boolean {
  if (category === "overview") return text.length >= 100;
  const value = text.toLocaleLowerCase("bg-BG");
  if (!categoryEvidence[category].test(value)) return false;
  switch (category) {
    case "news":
      return text.length >= 100 &&
        (/новин|събит|публикац|news|event/i.test(value) || /\b20\d{2}\b/.test(text));
    case "timetable":
      return (text.match(/\b\d{1,2}[:.]\d{2}\b/g) ?? []).length >= 2 &&
        (/понеделник|вторник|сряда|четвъртък|петък/i.test(value) ||
          /седмично разписание|разписание по класове|график.{0,30}(?:час|звънец)|timetable/i.test(value));
    case "teachers": {
      const staffNameCount = text.match(/\p{Lu}[\p{L}'’-]+\s+\p{Lu}[\p{L}'’-]+/gu)?.length ?? 0;
      return (
        (/педагогически персонал|педагогически състав|академичен състав|учителски екип|учителски състав|преподавателски състав|списък на учителите|списък на преподавателите|teacher/i.test(value) &&
          staffNameCount >= 2) ||
        (staffNameCount >= 2 && /учител|преподавател|директор|ректор|длъжност/i.test(value)) ||
        (/ръководство/i.test(value) && /директор|ректор|заместник|проректор/i.test(value) &&
          staffNameCount >= 1)
      );
    }
    case "classTeachers":
      return /[1-9]|[IVX]{1,3}/i.test(text) &&
        /\p{Lu}[\p{L}'’-]+\s+\p{Lu}[\p{L}'’-]+/u.test(text) &&
        (/кабинет|\b[А-Я]\s*\d{1,3}\b/i.test(text));
    case "textbooks":
      return /учебник|учебна литература|списък с учебници|учебно помагало/i.test(value) &&
        /издател|автор|учебен предмет|клас|математ|български|истори|биологи|хими|физик/i.test(value) &&
        (text.split("\n").filter((line) => line.includes("|")).length >= 2 ||
          /за \d{1,2}\.?\s*(?:клас|класове)/i.test(value));
    case "places": {
      const admissionTableRows = text.match(/^\s*\d{1,2}(?:\s+|\n)/gm)?.length ?? 0;
      return text.length >= 80 && (
        (/профил\/професия/i.test(value) &&
          /записани/i.test(value) &&
          /училище/i.test(value) &&
          /паралелк/i.test(value) &&
          admissionTableRows >= 5) ||
        (/(?:план-прием|държавен прием|прием след \w+)/i.test(value) &&
          (/клас|училище|паралелк|профил|професия/i.test(value)) &&
          (/\b20\d{2}\b|брой ученици|брой паралелки/i.test(value))) ||
        (/свободна позиция|вакант|обявен конкурс/i.test(value) &&
          (/\b20\d{2}\b|\b\d+\b|срок/i.test(value))) ||
          (/свободни места/i.test(value) && /\d+\s*(?:свободни\s+)?места/i.test(value))
      );
    }
    case "admissions":
      return text.length >= 80 && (
        (/свободни места/i.test(value) && /\d+\s*(?:свободни\s+)?места/i.test(value)) ||
        (/(?:прием\s+(?:на|след|в)|кандидатств|кандидатстудент|admission|application)/i.test(value) &&
          (/клас|бакалавър|магистър|докторант|кандидат|документ|квалификац/i.test(value)) &&
          (/\b20\d{2}\b|срок|дата|такс/i.test(value)))
      );
    case "jobVacancies":
      return text.length >= 60 &&
        /свободна длъжност|свободна (?:работна )?позиция|конкурс за заемане на длъжност|обявен конкурс|вакант/i.test(value) &&
        /учител|работ|длъжност|кандидат|изискван|срок/i.test(value) &&
        (/\b20\d{2}\b|изискван|срок|кандидат|документ/i.test(value));
    case "extracurricular":
      return /извънклас|ученически клуб|кръжок|клуб|спортна дейност|отбор/i.test(value) &&
        text.length >= 50;
    case "consultations":
      return /консултац|приемно време/i.test(value) &&
        (/\b\d{1,2}[:.]\d{2}\b/.test(text) || /\p{Lu}[\p{L}'’-]+\s+\p{Lu}[\p{L}'’-]+/u.test(text));
    case "documents":
      return /служебна бележка|образец|заявлен|формуляр|заповед/i.test(value) && text.length >= 45;
    case "studyPlans":
      return /уч[еe]бен план|уч[еe]бна програм/i.test(value) &&
        /клас|предмет|часове|профил|специалност/i.test(value) && text.length >= 60;
    case "regulations":
      return /правилник|наредба|етичен кодекс|регламент/i.test(value) && text.length >= 100;
    case "specialty":
    case "profile":
    case "faculty":
      return text.length >= 50;
    case "contact":
      return /@|(?:\+?359|0)\s*[\d ()/-]{6,}/.test(text) ||
        /гр\.|с\.|ул\.|бул\.|адрес/i.test(value);
    case "galleries":
      return text.length >= 80 &&
        text.split("\n").filter((line) => normalizedText(line).length >= 12).length >= 3;
    case "departments":
      return text.length >= 80 && /катедра/i.test(value) &&
        (text.match(/(?:катедра|department)/gi)?.length ?? 0) >= 2;
    case "studyPrograms":
      return text.length >= 100 &&
        /образователна програм|учебна програм|бакалавър|магистър|докторант|degree program/i.test(value) &&
        /специалност|професионално направление|квалификац|образователно-квалификационна степен/i.test(value);
    case "academicCalendar":
      return text.length >= 100 && /\b20\d{2}\b/.test(text) &&
        /семестър|учебна година|начало|край|ваканц|academic year/i.test(value);
    case "examSessions":
      return text.length >= 80 &&
        /изпитна сесия|график.{0,30}изпит|изпит.{0,30}график|exam session/i.test(value) &&
        (/\b\d{1,2}[./-]\d{1,2}[./-]20\d{2}\b|семестър/i.test(text));
    case "tuitionFees":
      return text.length >= 60 &&
        /такс|tuition|fees/i.test(value) &&
        /(?:\d[\d\s.,]*\s*(?:лв\.?|лева|евро|eur|bgn)|(?:лв\.?|лева|евро|eur|bgn)\s*\d)/i.test(text);
    case "scholarships":
      return text.length >= 60 && /стипенд/i.test(value) &&
        (/кандидат|срок|размер|семестър|учебна година/i.test(value) || /\d/.test(text));
    case "internationalPrograms":
      return text.length >= 80 && /еразъм|erasmus|международна мобилност/i.test(value) &&
        /студент|мобилност|партньор|програм|кандидат/i.test(value);
    case "studentActivities":
      return text.length >= 60 &&
        /студентски съвет|студентски клуб|клубове и състави|спорт и туризъм|студентски организац/i.test(value);
    default:
      return false;
  }
}

export function classifyContent(
  text: string,
  hint: ScrapedCategory | null = null,
  homepage = false,
): ScrapedCategory | null {
  const firstLine = text.split("\n").map((line) => line.replace(/^#{1,6}\s+/, "").trim())
    .find(Boolean) ?? "";
  const explicitNewsHeading = /^(?:новин|актуално|news|събития)/i.test(firstLine);
  if (
    hasUsefulCategoryEvidence("news", text) &&
    (hint === "news" || explicitNewsHeading)
  ) return "news";
  for (const category of ["jobVacancies", "admissions"] as const) {
    if (hasUsefulCategoryEvidence(category, text)) return category;
  }
  if (
    hint && hint !== "overview" && hint !== "places" &&
    hasUsefulCategoryEvidence(hint, text)
  ) return hint;
  const categories: Exclude<ScrapedCategory, "overview" | "news">[] = [
    "timetable", "academicCalendar", "jobVacancies", "admissions", "examSessions", "tuitionFees",
    "scholarships", "internationalPrograms", "studentActivities",
    "textbooks", "teachers", "classTeachers", "places",
    "departments", "studyPrograms",
    "studyPlans", "consultations", "regulations", "extracurricular",
    "documents", "specialty", "profile", "faculty", "galleries",
    "contact",
  ];
  for (const category of categories) {
    if (hasUsefulCategoryEvidence(category, text)) return category;
  }
  if (hint && hint !== "overview" && hasUsefulCategoryEvidence(hint, text)) return hint;
  return homepage && hasUsefulCategoryEvidence("overview", text) ? "overview" : null;
}

function extractBlocks($: CheerioAPI, root: ReturnType<CheerioAPI>): string[] {
  const removeDocumentLinks = (node: ReturnType<CheerioAPI>) => {
    node.find("a[href]").each((_, anchor) => {
      const path = ($(anchor).attr("href") ?? "").split(/[?#]/, 1)[0];
      if (/\.(?:pdf|docx?|xlsx?|pptx?|odt|ods|rtf)$/i.test(path)) $(anchor).remove();
    });
  };
  const blocks: string[] = [];
  root.find("h1, h2, h3, h4, h5, h6, p, li, tr, blockquote, dt, dd").each((_, element) => {
    const item = $(element);
    const tag = element.tagName.toLowerCase();
    if (tag === "h1") return;
    if (["li", "blockquote", "dd"].includes(tag) && item.find("p, li, blockquote, dd").length) return;
    const textRoot = item.clone();
    removeDocumentLinks(textRoot);
    const text = tag === "tr"
      ? textRoot.find("th, td").toArray().map((cell) => normalizedText($(cell).text())).filter(Boolean).join(" | ")
      : normalizedText(textRoot.text());
    if (text) blocks.push(["h2", "h3", "h4", "h5", "h6"].includes(tag) ? `## ${text}` : text);
  });
  root.find("div").each((_, element) => {
    const item = $(element);
    if (item.find("h1, h2, h3, h4, h5, h6, p, li, tr, blockquote, dt, dd, div").length) return;
    const textRoot = item.clone();
    removeDocumentLinks(textRoot);
    const text = normalizedText(textRoot.text());
    if (text) blocks.push(text);
  });
  const looseTextRoot = root.clone();
  looseTextRoot.find("h1, h2, h3, h4, h5, h6, p, li, tr, blockquote, dt, dd").remove();
  removeDocumentLinks(looseTextRoot);
  looseTextRoot.find("br").replaceWith("\n");
  const represented = new Set(blocks.map((block) => normalizedKey(block.replace(/^## /, ""))));
  for (const line of looseTextRoot.text().split(/\n+/).map(normalizedText)) {
    const key = normalizedKey(line);
    if (key && !represented.has(key)) {
      represented.add(key);
      blocks.push(line);
    }
  }
  if (blocks.length === 0) {
    const text = normalizedText(root.text());
    if (text) blocks.push(text);
  }
  return blocks;
}

function removeBoilerplate($: CheerioAPI, root: ReturnType<CheerioAPI>): void {
  root.find("script, style, nav, header, footer, form, noscript, iframe, svg, button, input, select, textarea, [hidden], [aria-hidden='true']").remove();
  root.find("[id], [class]").each((_, element) => {
    const item = $(element);
    const marker = `${item.attr("id") ?? ""} ${item.attr("class") ?? ""}`;
    if (/(?:^|[\s_-])(?:nav(?:igation)?|menu|footer|breadcrumbs?|sidebar|side-column|cookie|consent|social|search|login|topbar|toolbar|pagination|advert|banner)(?:$|[\s_-])/i.test(marker)) {
      item.remove();
    }
  });
}

export interface ExtractedContent {
  originalText: string;
  cleanedText: string;
  method: "html-structured";
}

export function extractStructuredContent(html: string, pageTitle = ""): ExtractedContent {
  const $ = load(html);
  const selectors: [string, number][] = [
    ["#content", 20_000], ["#page-content", 20_000], [".page-content", 18_000],
    ["main", 16_000], ["[role='main']", 16_000], ["article", 14_000],
    ["#main-content", 14_000], ["#maincontent", 14_000], [".article-content", 14_000],
    [".post-content", 14_000], [".news-content", 14_000], [".news_content", 14_000],
    [".content-body", 14_000], [".entry-content", 14_000], [".content", 10_000],
    ["body", 0],
  ];
  let best = { originalText: "", cleanedText: "", score: Number.NEGATIVE_INFINITY };
  const seenCandidates = new WeakSet<object>();
  for (const [selector, priority] of selectors) {
    $(selector).each((_, candidate) => {
      if (seenCandidates.has(candidate)) return;
      seenCandidates.add(candidate);
      const rawRoot = $(candidate).clone();
      const originalText = normalizedText(rawRoot.text()).slice(0, 30_000);
      const cleanRoot = $(candidate).clone();
      removeBoilerplate($, cleanRoot);
      cleanRoot.find("h1").remove();
      const seen = new Set<string>();
      const cleanedText = extractBlocks($, cleanRoot)
        .map((line) => normalizedText(line))
        .filter((line) => {
          const key = normalizedKey(line.replace(/^#{1,6}\s+/, ""));
          if (!key || key === normalizedKey(pageTitle) || seen.has(key)) return false;
          if (/^(?:тук|прочети още|виж още|повече|към началото|начало)$/i.test(line)) return false;
          seen.add(key);
          return true;
        })
        .join("\n");
      const score = cleanedText.length + Math.min(seen.size, 30) * 6 + priority;
      if (cleanedText && score > best.score) {
        best = { originalText, cleanedText, score };
      }
    });
  }
  return {
    originalText: best.originalText,
    cleanedText: best.cleanedText,
    method: "html-structured",
  };
}

export function assessContentQuality(
  text: string,
  title: string,
  category: ScrapedCategory | null,
  duplicate = false,
): { status: ContentQualityStatus; reason: string | null } {
  const content = normalizedText(text);
  if (!content) return { status: "insufficient_content", reason: "Основно съдържание не е извлечено." };
  if (duplicate) return { status: "duplicate", reason: "Съдържанието дублира друга страница." };
  const contentKey = normalizedKey(content);
  const titleKey = normalizedKey(title);
  if (titleKey && (contentKey === titleKey || contentKey.replace(titleKey, "").trim().length < 8)) {
    return { status: "insufficient_content", reason: "Извлечено е само заглавие, без основно съдържание." };
  }
  const rawLines = content.split(/\n+/).map(normalizedText).filter(Boolean);
  const lines = rawLines.map(normalizedKey).filter(Boolean);
  const informationLines = rawLines.filter((line) =>
    !/^#{1,6}\s/.test(line) &&
    !/^(?:за да го видите|натиснете тук|вижте тук|от тук|тук|download|click here)\b/i.test(line),
  );
  if (informationLines.length === 0) {
    return { status: "insufficient_content", reason: "Съдържанието съдържа само заглавия или връзки към материали." };
  }
  const repeatedLines = lines.length - new Set(lines).size;
  if (lines.length > 2 && repeatedLines / lines.length > 0.35) {
    return { status: "needs_review", reason: "Открити са повтарящи се блокове текст." };
  }
  if (/^(?:мък|asdf|qwerty|lorem ipsum|test|тук|n\/a|placeholder)$/i.test(content)) {
    return { status: "insufficient_content", reason: "Текстът изглежда като placeholder или junk." };
  }
  const tokens = content.toLocaleLowerCase("bg-BG").match(/[\p{L}\p{N}]+/gu) ?? [];
  const tokenCounts = new Map<string, number>();
  for (const token of tokens) tokenCounts.set(token, (tokenCounts.get(token) ?? 0) + 1);
  let mostCommonToken = 0;
  for (const count of tokenCounts.values()) mostCommonToken = Math.max(mostCommonToken, count);
  if (tokens.length >= 4 && mostCommonToken / tokens.length > 0.65) {
    return { status: "insufficient_content", reason: "Текстът съдържа повтарящ се junk фрагмент." };
  }
  const shortButValid =
    /@|(?:\+?359|0)\s*[\d ()/-]{6,}/.test(content) ||
    /\b(?:кабинет|стая|час|понеделник|вторник|сряда|четвъртък|петък)\b/i.test(content) ||
    (category === "teachers" && /\p{Lu}[\p{L}'’-]+\s+\p{Lu}[\p{L}'’-]+/u.test(content));
  if (content.length < 35 && !shortButValid) {
    return { status: "insufficient_content", reason: "Съдържанието е твърде кратко за надеждна употреба." };
  }
  if (!category || !hasUsefulCategoryEvidence(category, `${title}\n${content}`)) {
    return { status: "needs_review", reason: "Съдържанието не потвърждава зададената категория." };
  }
  return { status: "sufficient_content", reason: null };
}

function cleanDocumentText(text: string): string {
  const seen = new Set<string>();
  return text.split(/\r?\n/)
    .map((line) => normalizedText(line))
    .filter((line) => {
      const key = normalizedKey(line);
      if (!key || seen.has(key) || /^(?:\d+\s*\/\s*\d+|страница\s+\d+|page\s+\d+)$/i.test(line)) {
        return false;
      }
      seen.add(key);
      return true;
    })
    .join("\n");
}

function isDocumentUrl(url: URL): boolean {
  return /\.(pdf|docx?|xlsx?|pptx?|odt|ods|rtf)$/i.test(url.pathname);
}

export function isSharePointUtilityUrl(url: URL): boolean {
  return /(?:^|\/)_layouts(?:\/|$)/i.test(url.pathname) ||
    /\/(?:Authenticate|CopyUtil)\.aspx$/i.test(url.pathname);
}

function isNewsArticleUrl(url: URL): boolean {
  const value = `${url.pathname}${url.search}`.toLowerCase();
  if (isSharePointUtilityUrl(url)) return false;
  if (/\.(?:pdf|docx?|xlsx?|pptx?|odt|ods|rtf)(?:$|[?#])/.test(value)) return false;
  return (
    /(?:news|novini)\.php\?(?:[^#]*[.&])?(?:item|extend)\./.test(value) ||
    /\/(?:news|novini|news-and-events|articles?)\/[^/?#]+/.test(value) ||
    /(?:articleid|news_id|newsid)=/.test(value)
  );
}

export function newsIdentity(value: string): string {
  const url = new URL(value);
  const article = `${url.pathname}${url.search}`.match(/[?&](?:item|extend)\.(\d+)(?:\.|$)/i);
  return article ? `${url.origin}${url.pathname}#article-${article[1]}` : url.href;
}

function extractDate(text: string): string | null {
  const iso = text.match(/\b(20\d{2})[-/.](\d{1,2})[-/.](\d{1,2})\b/);
  if (iso) return `${iso[1]}-${iso[2].padStart(2, "0")}-${iso[3].padStart(2, "0")}`;
  const local = text.match(/\b(\d{1,2})[./](\d{1,2})[./](20\d{2})\b/);
  if (local) return `${local[3]}-${local[2].padStart(2, "0")}-${local[1].padStart(2, "0")}`;
  const bulgarianMonths: Record<string, string> = {
    януари: "01", февруари: "02", март: "03", април: "04", май: "05", юни: "06",
    юли: "07", август: "08", септември: "09", октомври: "10", ноември: "11", декември: "12",
  };
  const bulgarian = text.match(/\b(\d{1,2})\s+(януари|февруари|март|април|май|юни|юли|август|септември|октомври|ноември|декември)\s+(20\d{2})\b/i);
  if (bulgarian) {
    return `${bulgarian[3]}-${bulgarianMonths[bulgarian[2].toLocaleLowerCase("bg-BG")]}-${bulgarian[1].padStart(2, "0")}`;
  }
  return null;
}

function extractNews($: CheerioAPI, pageUrl: string): ScrapedNews[] {
  const items = new Map<string, ScrapedNews>();
  $("a[href]").each((_, element) => {
    const anchor = $(element);
    const title = normalizedText(anchor.text());
    if (title.length < 15 || /^(новини|news|актуално|виж още|прочети още)$/i.test(title)) return;

    let url: URL;
    try {
      url = new URL(anchor.attr("href") ?? "", pageUrl);
    } catch {
      return;
    }
    if (!["http:", "https:"].includes(url.protocol) || !isNewsArticleUrl(url)) return;

    const parent = anchor.closest("article, .news-item, .post, .news, .item, li");
    const context = normalizedText(parent.length ? parent.text() : anchor.parent().parent().text());
    const summaryText = context.replace(title, "").trim();
    const isMetadataOnly = /^\d{1,2}\s+\p{L}+\s+20\d{2}\s*[-–]\s*\d{1,2}:\d{2}(?::\d{2})?(?:\s*,[^,]*){0,3}\s*,?$/u.test(summaryText);
    const summary = !isMetadataOnly && summaryText.length > 40
      ? summaryText.slice(0, 700)
      : null;
    const timeValue = parent.find("time").first().attr("datetime") ??
      parent.find("time").first().text() ??
      context;
    items.set(newsIdentity(url.href), {
      title: title.slice(0, 400),
      url: url.href,
      summary,
      publishedAt: extractDate(timeValue),
      sourcePage: pageUrl,
    });
  });
  return [...items.values()].slice(0, 20);
}

function extractDescription($: CheerioAPI): string | null {
  const description =
    $('meta[name="description"]').attr("content") ??
    $('meta[property="og:description"]').attr("content");
  const text = normalizedText(description ?? "");
  return text ? text.slice(0, 1500) : null;
}

function textWithLineBreaks(element: ReturnType<CheerioAPI>): string {
  const copy = element.clone();
  copy.find("br").replaceWith("\n");
  copy.find("p, li, tr, h1, h2, h3, h4, h5, h6, address").append("\n");
  return copy.text();
}

function extractAddress($: CheerioAPI): string | null {
  const address = normalizedText($("address").first().text());
  if (address) return address.slice(0, 500);
  const root = $("#content").first().length ? $("#content").first() : $("body").first();
  const lines = textWithLineBreaks(root).split(/\n+/).map(normalizedText).filter(Boolean);
  const index = lines.findIndex((line) => /(?:ул\.|бул\.|пл\.)/i.test(line));
  if (index < 0) return null;
  const addressLines = [lines[index]];
  if (lines[index + 1] && /(?:гр\.|град|с\.|село)/i.test(lines[index + 1])) {
    addressLines.push(lines[index + 1]);
  }
  const result = normalizedText(addressLines.join(" "))
    .replace(/(\d)(?:гр\.|град|с\.|село)/i, "$1 $2")
    .replace(/(?:тел(?:ефон)?|phone|e-?mail|@).*$/i, "")
    .trim();
  return result ? result.slice(0, 500) : null;
}

function extractContact($: CheerioAPI): { phone: string | null; email: string | null } {
  const root = $("#content").first().length ? $("#content").first() : $("body").first();
  const text = textWithLineBreaks(root);
  const linkedPhone = $('a[href^="tel:"]').first().attr("href")?.slice(4);
  const candidates = [
    linkedPhone,
    ...[...text.matchAll(/(?:\+?359|0)\s*[\d ()/-]{6,}/g)].map((match) => match[0]),
  ].filter((value): value is string => Boolean(value));
  const phone = candidates.find((candidate) => {
    const digits = candidate.replace(/\D/g, "").length;
    return digits >= 8 && digits <= 15;
  }) ?? null;
  const email = normalizedText(
    $('a[href^="mailto:"]').first().attr("href")?.slice(7) ??
      text.match(/[\p{L}\d._%+-]+@[\p{L}\d.-]+\.[\p{L}]{2,}/u)?.[0] ??
      "",
  ).split("?")[0] || null;
  return { phone, email };
}

export function extractGalleryImages(
  $: CheerioAPI,
  pageUrl: string,
  category: ScrapedCategory | null,
): ScrapedImage[] {
  if (category !== "galleries") return [];
  const root = $("#content, #page-content, .page-content, main, article, [role='main']").first();
  if (!root.length) return [];
  const cleanRoot = root.clone();
  removeBoilerplate($, cleanRoot);
  const pageOrigin = new URL(pageUrl).origin;
  const images: ScrapedImage[] = [];
  const seen = new Set<string>();
  cleanRoot.find("img[src]").each((_, element) => {
    if (images.length >= 20) return;
    const image = $(element);
    let target: URL;
    try {
      target = new URL(image.attr("src") ?? "", pageUrl);
    } catch {
      return;
    }
    if (
      !["http:", "https:"].includes(target.protocol) ||
      target.origin !== pageOrigin ||
      seen.has(target.href)
    ) return;
    const caption = normalizedText(image.attr("alt") || image.closest("a").text());
    if (!caption || /^(?:image|photo|снимка|изображение)$/i.test(caption)) return;
    seen.add(target.href);
    images.push({
      imageUrl: target.href,
      sourceUrl: pageUrl,
      caption: caption.slice(0, 300),
      qualityStatus: "needs_review",
      qualityReason: "Официалната миниатюра все още не е проверена като изображение.",
      contentHash: null,
    });
  });
  return images;
}

function parsePage(url: string, $: CheerioAPI, category: ScrapedCategory | null = null): ScrapedPage {
  const contact = extractContact($);
  const title = [
    $("h1").first().text(),
    $("#content h2, #page-content h2, main h2, article h2, .page-title").first().text(),
    $("title").text(),
  ].map(normalizedText).find(Boolean)?.slice(0, 300) ?? "";
  const extracted = extractStructuredContent($.html() ?? "", title);
  const homepage = /^\/?$|^\/index\.html?$/i.test(new URL(url).pathname);
  const isNewsIndex = /\/(?:news|novini)\.php$/i.test(new URL(url).pathname);
  const actualCategory = classifyContent(
    `${title}\n${extracted.cleanedText}`,
    category ?? (isNewsIndex ? "news" : null),
    homepage,
  );
  const quality = assessContentQuality(extracted.cleanedText, title, actualCategory);
  const academicPeriod = extractAcademicPeriod(extracted.cleanedText);
  const page: ScrapedPage = {
    url,
    category: actualCategory,
    title,
    description: extractDescription($),
    originalText: extracted.originalText,
    text: extracted.cleanedText.slice(0, 30_000),
    qualityStatus: quality.status,
    qualityReason: quality.reason,
    extractionMethod: extracted.method,
    extractionErrors: [],
    address: extractAddress($),
    phone: contact.phone,
    email: contact.email,
    links: [],
    documents: [],
    images: extractGalleryImages($, url, actualCategory),
    news: extractNews($, url),
    academicPeriod,
    temporalStatus: temporalStatusForPeriod(academicPeriod),
  };
  const seenLinks = new Set<string>();

  $("a[href]").each((_, element) => {
    const anchor = $(element);
    const title = normalizedText(anchor.text());
    if (!title || title.length < 3) return;
    let target: URL;
    try {
      target = new URL(anchor.attr("href") ?? "", url);
    } catch {
      return;
    }
    if (!["http:", "https:"].includes(target.protocol) || isSharePointUtilityUrl(target)) return;
    target.hash = "";

    const category = isNewsArticleUrl(target)
      ? null
      : classifySection(`${title} ${target.pathname} ${target.search}`);
    const key = `${category ?? ""}|${target.href}`;
    if (seenLinks.has(key)) return;
    seenLinks.add(key);

    if (isDocumentUrl(target)) {
      const documentCategory = category && category !== "news" ? category : "documents";
      page.documents.push({
        category: documentCategory,
        title: title.slice(0, 300),
        url: target.href,
        sourcePage: url,
        originalText: "",
        extractedText: "",
        publishedAt: null,
        qualityStatus: "insufficient_content",
        qualityReason: "Документът още не е извлечен.",
        extractionMethod: "not-extracted",
        errorDetails: null,
        academicPeriod: null,
        temporalStatus: "undated",
      });
    } else if (category) {
      page.links.push({
        category,
        title: title.slice(0, 300),
        url: target.href,
        sourcePage: url,
      });
    }
  });
  return page;
}

function failedPage(url: string, title: string, reason: string): ScrapedPage {
  return {
    url,
    category: null,
    title,
    description: null,
    originalText: "",
    text: "",
    qualityStatus: "extraction_failed",
    qualityReason: reason,
    extractionMethod: "html-fetch",
    extractionErrors: [reason],
    address: null,
    phone: null,
    email: null,
    links: [],
    documents: [],
    images: [],
    news: [],
    academicPeriod: null,
    temporalStatus: "undated",
  };
}

const categoryPriority: ScrapedCategory[] = [
  "news",
  "contact",
  "jobVacancies",
  "admissions",
  "places",
  "faculty",
  "departments",
  "studyPrograms",
  "academicCalendar",
  "examSessions",
  "tuitionFees",
  "scholarships",
  "internationalPrograms",
  "studentActivities",
  "teachers",
  "classTeachers",
  "extracurricular",
  "documents",
  "regulations",
  "studyPlans",
  "timetable",
  "textbooks",
  "galleries",
  "specialty",
  "profile",
  "consultations",
];

export async function scrapeInstitutionWebsite(
  website: string,
  options: ScrapeOptions = {},
): Promise<ScrapeResult> {
  const pageLimit = options.maxPages ?? PAGE_LIMIT;
  const sectionPageLimit = options.maxSectionPages ?? 7;
  const newsArticleLimit = options.maxNewsArticles ?? 2;
  const documentLimit = options.maxDocuments ?? 20;
  const galleryImageLimit = options.maxGalleryImages ?? 40;
  const requestDelayMs = Math.max(1000, options.requestDelayMs ?? 1200);
  const delayBetweenRequests = () =>
    new Promise((resolve) => setTimeout(resolve, requestDelayMs));
  const initialUrl = new URL(website);
  if (!["http:", "https:"].includes(initialUrl.protocol)) {
    throw new Error(`Unsupported institution website protocol: ${initialUrl.protocol}`);
  }
  initialUrl.hash = "";

  const rootResponse = await fetchHtml(initialUrl);
  if (!rootResponse) throw new Error(`Homepage is not crawlable: ${initialUrl.href}`);

  const rootPage = parsePage(rootResponse.url.href, rootResponse.$);
  const pages = [rootPage];
  const errors: string[] = [];
  let blockedBySource = false;
  const queued = new Set([rootResponse.url.href]);
  const trustedHosts = new Set([
    canonicalHost(rootResponse.url.hostname),
    ...(options.trustedHosts ?? []).map(canonicalHost),
  ]);
  const candidatesByUrl = new Map<string, ScrapedLink>();
  for (const seed of options.seedUrls ?? []) {
    try {
      const target = new URL(seed.url, rootResponse.url);
      if (!["http:", "https:"].includes(target.protocol) ||
          !trustedHosts.has(canonicalHost(target.hostname))) continue;
      candidatesByUrl.set(target.href, {
        category: seed.category,
        title: seed.category,
        url: target.href,
        sourcePage: rootResponse.url.href,
      });
    } catch {
      errors.push(`Invalid seed URL: ${seed.url}`);
    }
  }
  const enqueueLinks = (links: ScrapedLink[]) => {
    for (const link of links) {
      try {
        const target = new URL(link.url);
        if (
          !["http:", "https:"].includes(target.protocol) ||
          !trustedHosts.has(canonicalHost(target.hostname)) ||
          isSharePointUtilityUrl(target) ||
          queued.has(target.href) ||
          (link.category === "news" && /[?&]default\./i.test(target.href))
        ) continue;
        if (!candidatesByUrl.has(target.href)) candidatesByUrl.set(target.href, link);
      } catch {
        continue;
      }
    }
  };
  enqueueLinks(rootPage.links);

  let sectionAttempts = 0;
  while (pages.length < pageLimit && sectionAttempts < sectionPageLimit) {
    const link = [...candidatesByUrl.values()]
      .sort((a, b) => categoryPriority.indexOf(a.category) - categoryPriority.indexOf(b.category))
      .find((candidate) => !queued.has(candidate.url));
    if (!link) break;
    const target = new URL(link.url);
    candidatesByUrl.delete(target.href);
    if (queued.has(target.href)) continue;
    queued.add(target.href);
    sectionAttempts++;

    try {
      const fetched = await fetchHtml(target);
      if (!fetched) {
        pages.push(failedPage(target.href, link.title, "Страницата не може да бъде извлечена като HTML."));
        continue;
      }
      if (!trustedHosts.has(canonicalHost(fetched.url.hostname))) {
        throw new Error(`Refusing page redirected to untrusted host: ${fetched.url.hostname}`);
      }
      const page = parsePage(fetched.url.href, fetched.$, link.category);
      queued.add(fetched.url.href);
      pages.push(page);
      enqueueLinks(page.links);
    } catch (error) {
      const reason = error instanceof Error ? error.message : "Unknown error";
      errors.push(`${target.href}: ${reason}`);
      pages.push(failedPage(target.href, link.title, reason));
      if (isSourceProtectionError(error)) {
        blockedBySource = true;
        break;
      }
    }
    await delayBetweenRequests();
  }

  let articleAttempts = 0;
  for (const item of rootPage.news) {
    if (blockedBySource) break;
    if (pages.length >= pageLimit || articleAttempts >= newsArticleLimit) break;
    const target = new URL(item.url);
    if (
      queued.has(target.href) ||
      canonicalHost(target.hostname) !== canonicalHost(rootResponse.url.hostname)
    ) continue;
    queued.add(target.href);
    articleAttempts++;
    try {
      const fetched = await fetchHtml(target);
      if (!fetched) {
        pages.push(failedPage(target.href, item.title, "Статията не може да бъде извлечена като HTML."));
        continue;
      }
      const page = parsePage(fetched.url.href, fetched.$, "news");
      const articleMetadata = page.text.match(
        /\b\d{1,2}\s+(?:януари|февруари|март|април|май|юни|юли|август|септември|октомври|ноември|декември)\s+20\d{2}\b/i,
      )?.[0] ?? "";
      const articleSummary = page.text.split("\n").filter((line) => !line.startsWith("## ")).join(" ").trim();
      const articleQuality = assessContentQuality(
        articleSummary,
        item.title,
        "news",
      );
      page.news = page.category === "news" && articleQuality.status === "sufficient_content"
        ? [{
            title: item.title,
            url: item.url,
            summary: articleSummary.slice(0, 1500),
            publishedAt: extractDate(articleMetadata),
            sourcePage: fetched.url.href,
          }]
        : [];
      pages.push(page);
    } catch (error) {
      const reason = error instanceof Error ? error.message : "Unknown error";
      errors.push(`${target.href}: ${reason}`);
      pages.push(failedPage(target.href, item.title, reason));
      if (isSourceProtectionError(error)) {
        blockedBySource = true;
        break;
      }
    }
    await delayBetweenRequests();
  }
  const pendingNewsArticles = rootPage.news.filter((item) => {
    try {
      const target = new URL(item.url);
      return canonicalHost(target.hostname) === canonicalHost(rootResponse.url.hostname) &&
        !queued.has(target.href);
    } catch {
      return false;
    }
  }).length;
  const pendingSections = [...candidatesByUrl.keys()].filter((url) => !queued.has(url)).length;

  const discoveredDocuments = new Map<string, ScrapedDocument>();
  for (const document of pages.flatMap((page) => page.documents)) {
    if (!discoveredDocuments.has(document.url)) discoveredDocuments.set(document.url, document);
  }
  let processedDocuments = 0;
  for (const document of discoveredDocuments.values()) {
    if (blockedBySource) break;
    if (processedDocuments >= documentLimit) break;
    processedDocuments++;
    const extension = new URL(document.url).pathname.split(".").pop()?.toLowerCase() ?? "";
    try {
      const bytes = await fetchDocument(new URL(document.url));
      const extraction = await extractDocumentText(bytes, extension);
      document.originalText = extraction.text;
      document.extractedText = cleanDocumentText(extraction.text);
      document.publishedAt = extractDate(extraction.text);
      document.academicPeriod = extractAcademicPeriod(document.extractedText);
      document.temporalStatus = temporalStatusForPeriod(document.academicPeriod);
      document.extractionMethod = extraction.method;
      document.errorDetails = extraction.error;
      document.category = classifyContent(document.extractedText, document.category) ?? "documents";
      const quality = extraction.error
        ? { status: "extraction_failed" as const, reason: extraction.error }
        : assessContentQuality(document.extractedText, document.title, document.category);
      document.qualityStatus = quality.status;
      document.qualityReason = quality.reason;
    } catch (error) {
      const message = error instanceof Error ? error.message : `Document extraction failed for .${extension || "unknown"}.`;
      document.qualityStatus = "extraction_failed";
      document.qualityReason = message;
      document.extractionMethod = extension === "pdf" ? "pdfjs-text" : "unsupported-format";
      document.errorDetails = message;
      errors.push(`${document.url}: ${message}`);
      if (isSourceProtectionError(error)) {
        blockedBySource = true;
        break;
      }
    }
    await delayBetweenRequests();
  }
  const pendingDocuments = Math.max(0, discoveredDocuments.size - processedDocuments);

  const discoveredImages = new Map<string, ScrapedImage>();
  for (const image of pages.flatMap((page) => page.images)) {
    if (!discoveredImages.has(image.imageUrl)) discoveredImages.set(image.imageUrl, image);
  }
  let processedImages = 0;
  for (const image of discoveredImages.values()) {
    if (blockedBySource) break;
    if (processedImages >= galleryImageLimit) {
      image.qualityReason = "Надхвърлен е лимитът за проверка на галерийни изображения.";
      continue;
    }
    processedImages++;
    try {
      const bytes = await fetchGalleryImage(new URL(image.imageUrl), trustedHosts);
      image.qualityStatus = "sufficient_content";
      image.qualityReason = null;
      image.contentHash = createHash("sha256").update(bytes).digest("hex");
    } catch (error) {
      image.qualityStatus = "extraction_failed";
      image.qualityReason = error instanceof Error ? error.message : "Проверката на изображението е неуспешна.";
      errors.push(`${image.imageUrl}: ${image.qualityReason}`);
      if (isSourceProtectionError(error)) {
        blockedBySource = true;
        break;
      }
    }
    await delayBetweenRequests();
  }
  for (const page of pages) {
    for (const image of page.images) {
      const checkedImage = discoveredImages.get(image.imageUrl);
      if (checkedImage) Object.assign(image, checkedImage);
    }
  }

  const seenPageHashes = new Set<string>();
  for (const page of pages) {
    if (!page.text) continue;
    const hash = createHash("sha256").update(normalizedKey(page.text)).digest("hex");
    if (seenPageHashes.has(hash) && page.qualityStatus === "sufficient_content") {
      page.qualityStatus = "duplicate";
      page.qualityReason = "Съдържанието дублира друга извлечена страница.";
    }
    seenPageHashes.add(hash);
  }

  const pageWith = <K extends "address" | "phone" | "email">(field: K) =>
    pages.find((page) => page.category === "contact" && page[field])?.[field] ??
    pages.find((page) => page[field])?.[field] ?? null;
  return {
    homepageUrl: rootResponse.url.href,
    description: rootPage.description,
    address: pageWith("address"),
    phone: pageWith("phone"),
    email: pageWith("email"),
    pages,
    errors,
    coverage: {
      pendingSections,
      pendingNewsArticles,
      pendingDocuments,
      blockedBySource,
      complete: pendingSections === 0 && pendingNewsArticles === 0 &&
        pendingDocuments === 0 &&
        !blockedBySource &&
        !pages.some((page) => page.qualityStatus === "extraction_failed"),
    },
  };
}
