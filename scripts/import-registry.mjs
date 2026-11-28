import { DatabaseSync } from "node:sqlite";
import path from "node:path";

const registryUrl = "https://rvu.nacid.bg/api/RuPublic/Filtered";
const officialSite = "https://mg-babatonka.bg/";
const db = new DatabaseSync(path.join(process.cwd(), "educore.db"));

const regions = [
  ["Благоевград", "blagoevgrad"], ["Бургас", "burgas"], ["Варна", "varna"],
  ["Велико Търново", "veliko-tarnovo"], ["Видин", "vidin"], ["Враца", "vratsa"],
  ["Габрово", "gabrovo"], ["Добрич", "dobrich"], ["Кърджали", "kardzhali"],
  ["Кюстендил", "kyustendil"], ["Ловеч", "lovech"], ["Монтана", "montana"],
  ["Пазарджик", "pazardzhik"], ["Перник", "pernik"], ["Плевен", "pleven"],
  ["Пловдив", "plovdiv"], ["Разград", "razgrad"], ["Русе", "ruse"],
  ["Силистра", "silistra"], ["Сливен", "sliven"], ["Смолян", "smolyan"],
  ["София", "sofia-oblast"], ["София (столица)", "sofia"],
  ["Стара Загора", "stara-zagora"], ["Търговище", "targovishte"],
  ["Хасково", "haskovo"], ["Шумен", "shumen"], ["Ямбол", "yambol"],
];

const regionByDistrictCode = {
  BLG: "blagoevgrad", BGS: "burgas", VAR: "varna", VTR: "veliko-tarnovo",
  VID: "vidin", VRC: "vratsa", GAB: "gabrovo", DOB: "dobrich",
  KRZ: "kardzhali", KNL: "kyustendil", LOV: "lovech", MON: "montana",
  PAZ: "pazardzhik", PER: "pernik", PVN: "pleven", PDV: "plovdiv",
  RAZ: "razgrad", RSE: "ruse", SLS: "silistra", SLV: "sliven",
  SML: "smolyan", SFO: "sofia-oblast", SOF: "sofia", SZR: "stara-zagora",
  TGV: "targovishte", HKV: "haskovo", SHU: "shumen", JAM: "yambol",
};

const transliteration = {
  а: "a", б: "b", в: "v", г: "g", д: "d", е: "e", ж: "zh", з: "z",
  и: "i", й: "y", к: "k", л: "l", м: "m", н: "n", о: "o", п: "p",
  р: "r", с: "s", т: "t", у: "u", ф: "f", х: "h", ц: "ts", ч: "ch",
  ш: "sh", щ: "sht", ъ: "a", ь: "y", ю: "yu", я: "ya",
};

function slugify(value) {
  return [...value.toLocaleLowerCase("bg-BG")]
    .map((character) => transliteration[character] ?? character)
    .join("")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

function normalizeName(value) {
  return value.toLocaleLowerCase("bg-BG")
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/[^\p{L}\p{N}]/gu, "");
}

function websiteUrl(value) {
  if (!value) return null;
  const withProtocol = /^https?:\/\//i.test(value) ? value : `https://${value}`;
  try {
    const url = new URL(withProtocol);
    return ["http:", "https:"].includes(url.protocol) ? url.toString() : null;
  } catch {
    return null;
  }
}

async function fetchUniversities() {
  const response = await fetch(registryUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({
      limit: 100,
      offset: 0,
      name: null,
      institutionSearchType: 1,
      institutionActiveStatus: 1,
      currentPage: 1,
    }),
    signal: AbortSignal.timeout(20000),
  });
  if (!response.ok) throw new Error(`NACID върна HTTP ${response.status}.`);
  const result = await response.json();
  if (!Array.isArray(result.result) || result.result.length !== result.totalCount) {
    throw new Error("NACID върна непълен или невалиден регистър; базата не е променена.");
  }
  return result.result;
}

function ensureSchema() {
  db.exec(`
    PRAGMA foreign_keys = ON;
    PRAGMA busy_timeout = 30000;
    CREATE TABLE IF NOT EXISTS regions (
      id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE, slug TEXT NOT NULL UNIQUE
    );
    CREATE TABLE IF NOT EXISTS institution_categories (
      id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE, slug TEXT NOT NULL UNIQUE
    );
    CREATE TABLE IF NOT EXISTS educational_institutions (
      id INTEGER PRIMARY KEY, region_id INTEGER NOT NULL, category_id INTEGER NOT NULL,
      municipality TEXT NOT NULL, name TEXT NOT NULL, slug TEXT NOT NULL UNIQUE,
      description TEXT, institution_type TEXT, address TEXT, phone TEXT, email TEXT,
      website TEXT, logo_url TEXT, official_registry_id TEXT UNIQUE,
      last_scraped_at TEXT, updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY(region_id) REFERENCES regions(id),
      FOREIGN KEY(category_id) REFERENCES institution_categories(id)
    );
    CREATE TABLE IF NOT EXISTS sources (
      id INTEGER PRIMARY KEY, institution_id INTEGER NOT NULL, url TEXT NOT NULL,
      source_type TEXT, extracted_at TEXT, status TEXT DEFAULT 'pending',
      FOREIGN KEY(institution_id) REFERENCES educational_institutions(id) ON DELETE CASCADE
    );
  `);
  const columns = db.prepare("PRAGMA table_info(educational_institutions)").all();
  if (!columns.some((column) => column.name === "official_registry_id")) {
    db.exec("ALTER TABLE educational_institutions ADD COLUMN official_registry_id TEXT");
    db.exec("CREATE UNIQUE INDEX educational_institutions_registry_idx ON educational_institutions(official_registry_id)");
  }
  const insertRegion = db.prepare("INSERT OR IGNORE INTO regions (name, slug) VALUES (?, ?)");
  for (const region of regions) insertRegion.run(...region);
  db.prepare("INSERT OR IGNORE INTO institution_categories (name, slug) VALUES ('Училища', 'uchilishta')").run();
  db.prepare("INSERT OR IGNORE INTO institution_categories (name, slug) VALUES ('Университети', 'universiteti')").run();
}

function upsertInstitution(record, regionSlug, categorySlug, sourceUrl) {
  const region = db.prepare("SELECT id FROM regions WHERE slug = ?").get(regionSlug);
  const category = db.prepare("SELECT id FROM institution_categories WHERE slug = ?").get(categorySlug);
  if (!region || !category) throw new Error(`Няма настроена област или категория за ${record.name}.`);

  const rows = db.prepare(
    "SELECT id, slug, name FROM educational_institutions WHERE category_id = ?"
  ).all(category.id);
  const normalized = normalizeName(record.name);
  const existing = (record.registryId
    ? db.prepare("SELECT id, slug FROM educational_institutions WHERE official_registry_id = ?").get(record.registryId)
    : null) ?? rows.find((row) => normalizeName(row.name) === normalized);
  let slug = existing?.slug ?? slugify(record.name);
  if (!existing && db.prepare("SELECT 1 FROM educational_institutions WHERE slug = ?").get(slug)) {
    slug = `${slug}-${record.registryId ?? "institution"}`;
  }

  const now = new Date().toISOString();
  let institutionId;
  if (existing) {
    db.prepare(`
      UPDATE educational_institutions SET
        region_id = ?, category_id = ?, municipality = ?, name = ?, slug = ?,
        institution_type = ?, website = COALESCE(?, website),
        official_registry_id = COALESCE(?, official_registry_id), updated_at = ?
      WHERE id = ?
    `).run(region.id, category.id, record.municipality, record.name, slug,
      record.institutionType, record.website, record.registryId ?? null, now, existing.id);
    institutionId = existing.id;
  } else {
    const result = db.prepare(`
      INSERT INTO educational_institutions
        (region_id, category_id, municipality, name, slug, institution_type, website, official_registry_id, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(region.id, category.id, record.municipality, record.name, slug,
      record.institutionType, record.website, record.registryId ?? null, now);
    institutionId = Number(result.lastInsertRowid);
  }
  const hasSource = db.prepare(
    "SELECT 1 FROM sources WHERE institution_id = ? AND url = ?"
  ).get(institutionId, sourceUrl);
  if (!hasSource) {
    db.prepare("INSERT INTO sources (institution_id, url, source_type, extracted_at, status) VALUES (?, ?, ?, ?, 'verified')")
      .run(institutionId, sourceUrl, record.sourceType, now);
  }
  return existing ? "updated" : "added";
}

const universities = await fetchUniversities();
ensureSchema();
db.exec("BEGIN IMMEDIATE");
try {
  let added = 0;
  let updated = 0;
  for (const university of universities) {
    const districtCode = university.settlement?.districtCode;
    const regionSlug = regionByDistrictCode[districtCode];
    if (!regionSlug) throw new Error(`Непознат код на област за ${university.name}: ${districtCode}`);
    const outcome = upsertInstitution({
      registryId: String(university.id),
      name: university.name,
      municipality: university.settlement?.settlementName ?? "",
      institutionType: university.organizationType?.name ?? "Висше училище",
      website: websiteUrl(university.webPageUrl),
      sourceType: "NACID — регистър на висшите училища",
    }, regionSlug, "universiteti", registryUrl);
    if (outcome === "added") added++;
    else updated++;
  }

  const schoolOutcome = upsertInstitution({
    registryId: null,
    name: "Математическа гимназия „Баба Тонка“",
    municipality: "Русе",
    institutionType: "Държавно училище",
    website: officialSite,
    sourceType: "Официален уебсайт на учебното заведение",
  }, "ruse", "uchilishta", officialSite);
  if (schoolOutcome === "added") added++;
  else updated++;

  db.exec("COMMIT");
  console.log(`NACID: ${universities.length} официално регистрирани висши училища; добавени ${added}, обновени ${updated}.`);
} catch (error) {
  db.exec("ROLLBACK");
  throw error;
}
