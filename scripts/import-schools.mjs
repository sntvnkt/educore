import { inflateRawSync } from "node:zlib";
import { load } from "cheerio";
import { getDb } from "../lib/db.ts";

const directoryOrigin = "https://www.uchilishtata.bg";
const listingPath = "/училища-к2.html";
const geonamesUrl = "https://download.geonames.org/export/dump/BG.zip";
const requestIntervalMs = 350;
const userAgent = "EduCoreSchoolImporter/1.0";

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

function normalizedName(value) {
  return value.toLocaleLowerCase("bg-BG")
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/[^\p{L}\p{N}]/gu, "");
}

function slugify(value) {
  return [...value.toLocaleLowerCase("bg-BG")]
    .map((character) => transliteration[character] ?? character)
    .join("")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

function sleep(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

function assertAllowedPath(pathname, robotsText) {
  const rules = [];
  let applies = false;
  for (const rawLine of robotsText.split(/\r?\n/)) {
    const [rawKey, ...parts] = rawLine.split("#", 1)[0].split(":");
    if (!rawKey || parts.length === 0) continue;
    const key = rawKey.trim().toLowerCase();
    const value = parts.join(":").trim();
    if (key === "user-agent") {
      applies = value === "*";
    } else if (applies && (key === "allow" || key === "disallow") && value) {
      rules.push({ allow: key === "allow", path: value });
    }
  }
  const matching = rules
    .filter((rule) => pathname.startsWith(rule.path))
    .sort((a, b) => b.path.length - a.path.length);
  if (matching[0] && !matching[0].allow) {
    throw new Error(`Directory robots.txt disallows ${pathname}.`);
  }
}

async function fetchText(url, accept = "text/html") {
  const parsed = new URL(url);
  if (parsed.origin !== directoryOrigin) {
    throw new Error(`Refusing unexpected directory host: ${parsed.origin}`);
  }
  const response = await fetch(parsed, {
    headers: { accept, "user-agent": userAgent },
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) throw new Error(`${parsed.href} returned HTTP ${response.status}.`);
  return response.text();
}

function recordsFromListing(html, pageUrl) {
  const $ = (awaitImportCheerio(html));
  const records = [];
  $(".fcard").each((_, card) => {
    const item = $(card);
    const profileUrl = item.find("h3 a").attr("href");
    const name = item.find("h3 a").text().replace(/\s+/g, " ").trim();
    if (!profileUrl || !name) return;
    const parsedProfileUrl = new URL(profileUrl, pageUrl);
    if (parsedProfileUrl.origin !== directoryOrigin) return;

    const metadata = item.find(".fcard__meta p");
    records.push({
      name,
      profileUrl: parsedProfileUrl.href,
      address: metadata.eq(0).text().replace(/\s+/g, " ").trim() || null,
      phone: metadata.eq(1).text().replace(/\s+/g, " ").trim() || null,
      website: null,
      email: null,
      coordinates: null,
    });
  });
  return records;
}

function awaitImportCheerio(html) {
  return load(html);
}

function parseProfile(html, record) {
  const $ = load(html);
  const profileAddress = $('a.pcon__row[href*="google.com/maps/search"]').first();
  const addressText = profileAddress.text().replace(/\s+/g, " ").trim();
  const profileAddressMatch = addressText.match(/Адрес\s*(.*?)\s*Карта/i);
  if (profileAddressMatch?.[1]) record.address = profileAddressMatch[1].trim();

  const websiteAnchor = $('a.pcon__row').filter((_, element) =>
    $(element).text().toLocaleLowerCase("bg-BG").includes("уебсайт"),
  ).first();
  if (websiteAnchor.length) {
    const candidate = websiteAnchor.attr("href");
    try {
      const website = new URL(candidate ?? "");
      if (
        ["http:", "https:"].includes(website.protocol) &&
        website.hostname !== "www.uchilishtata.bg" &&
        !/(^|\.)google\./i.test(website.hostname)
      ) {
        record.website = website.href;
      }
    } catch {
      record.website = null;
    }
  }

  const email = $('a[href^="mailto:"]').first().attr("href");
  if (email) record.email = email.slice("mailto:".length).split("?")[0] || null;
  const phones = $('a[href^="tel:"]').toArray()
    .map((element) => $(element).attr("href")?.slice("tel:".length).trim())
    .filter(Boolean);
  if (phones.length) record.phone = [...new Set(phones)].join(", ");

  const mapUrl = profileAddress.attr("href");
  if (mapUrl) {
    try {
      const query = new URL(mapUrl).searchParams.get("query") ?? "";
      const [latitude, longitude] = query.split(",").map(Number);
      if (Number.isFinite(latitude) && Number.isFinite(longitude)) {
        record.coordinates = { latitude, longitude };
      }
    } catch {
      record.coordinates = null;
    }
  }
}

function unzipEntry(zip, entryName) {
  let endOffset = -1;
  for (let offset = zip.length - 22; offset >= Math.max(0, zip.length - 65_557); offset--) {
    if (zip.readUInt32LE(offset) === 0x06054b50) {
      endOffset = offset;
      break;
    }
  }
  if (endOffset < 0) throw new Error("GeoNames archive has no ZIP directory.");

  const entryCount = zip.readUInt16LE(endOffset + 10);
  let directoryOffset = zip.readUInt32LE(endOffset + 16);
  for (let index = 0; index < entryCount; index++) {
    if (zip.readUInt32LE(directoryOffset) !== 0x02014b50) {
      throw new Error("GeoNames ZIP directory is malformed.");
    }
    const method = zip.readUInt16LE(directoryOffset + 10);
    const compressedSize = zip.readUInt32LE(directoryOffset + 20);
    const fileNameLength = zip.readUInt16LE(directoryOffset + 28);
    const extraLength = zip.readUInt16LE(directoryOffset + 30);
    const commentLength = zip.readUInt16LE(directoryOffset + 32);
    const localHeaderOffset = zip.readUInt32LE(directoryOffset + 42);
    const fileName = zip.toString(
      "utf8",
      directoryOffset + 46,
      directoryOffset + 46 + fileNameLength,
    );
    if (fileName === entryName) {
      if (zip.readUInt32LE(localHeaderOffset) !== 0x04034b50) {
        throw new Error("GeoNames ZIP file entry is malformed.");
      }
      const localNameLength = zip.readUInt16LE(localHeaderOffset + 26);
      const localExtraLength = zip.readUInt16LE(localHeaderOffset + 28);
      const dataOffset = localHeaderOffset + 30 + localNameLength + localExtraLength;
      const compressed = zip.subarray(dataOffset, dataOffset + compressedSize);
      if (method === 0) return compressed;
      if (method === 8) return inflateRawSync(compressed);
      throw new Error(`Unsupported GeoNames ZIP compression method: ${method}`);
    }
    directoryOffset += 46 + fileNameLength + extraLength + commentLength;
  }
  throw new Error(`GeoNames archive does not contain ${entryName}.`);
}

function geonamesData(text) {
  const places = [];
  const municipalityRegions = new Map();
  const placeRegions = new Map();

  for (const line of text.split(/\r?\n/)) {
    if (!line) continue;
    const fields = line.split("\t");
    const featureClass = fields[6];
    const featureCode = fields[7];
    const admin2 = fields[11];
    const regionSlug = regionByDistrictCode[admin2?.slice(0, 3)];
    if (!regionSlug) continue;

    const names = [fields[1], fields[2], ...(fields[3]?.split(",") ?? [])].filter(Boolean);
    if (featureClass === "A" && featureCode === "ADM2") {
      for (const name of names) {
        const cleaned = name.replace(/^(?:obshtina|municipality)\s+/i, "");
        const key = normalizedName(cleaned);
        if (key) municipalityRegions.set(key, regionSlug);
      }
    } else if (featureClass === "P" && featureCode.startsWith("PPL")) {
      const latitude = Number(fields[4]);
      const longitude = Number(fields[5]);
      places.push({ latitude, longitude, regionSlug });
      for (const name of names) {
        const key = normalizedName(name);
        if (!key) continue;
        const regions = placeRegions.get(key) ?? new Set();
        regions.add(regionSlug);
        placeRegions.set(key, regions);
      }
    }
  }
  if (places.length === 0) throw new Error("GeoNames returned no Bulgarian settlements.");
  return { places, municipalityRegions, placeRegions };
}

function locationNames(record) {
  const address = record.address ?? "";
  const locality = address.match(/(?:^|,\s*)(?:гр\.?|с\.|град|село)\s*([^,]+)/i)?.[1]?.trim()
    ?? address.split(",")[0]?.trim()
    ?? "";
  const municipality = address.match(/общ(?:ина)?\.?\s*([^,]+)/i)?.[1]?.trim() ?? "";
  return { locality, municipality };
}

function regionFor(record, geography) {
  const { locality, municipality } = locationNames(record);
  const municipalitySlug = geography.municipalityRegions.get(normalizedName(municipality));
  if (municipalitySlug) return municipalitySlug;

  const placeMatches = geography.placeRegions.get(normalizedName(locality));
  if (placeMatches?.size === 1) return [...placeMatches][0];

  if (record.coordinates) {
    const { latitude, longitude } = record.coordinates;
    let nearest = null;
    let nearestDistance = Infinity;
    for (const place of geography.places) {
      const latDiff = place.latitude - latitude;
      const lonDiff = (place.longitude - longitude) * Math.cos(latitude * Math.PI / 180);
      const distance = latDiff * latDiff + lonDiff * lonDiff;
      if (distance < nearestDistance) {
        nearestDistance = distance;
        nearest = place;
      }
    }
    if (nearest && nearestDistance < 0.04) return nearest.regionSlug;
  }
  return "unknown-region";
}

function localityFor(record) {
  const { locality, municipality } = locationNames(record);
  return locality || municipality || "Населено място неуточнено";
}

function profileRequestQueue() {
  let nextRequestAt = Date.now();
  return async function pacedFetch(url) {
    const requestAt = Math.max(Date.now(), nextRequestAt);
    nextRequestAt = requestAt + requestIntervalMs;
    const wait = requestAt - Date.now();
    if (wait > 0) await sleep(wait);
    return fetchText(url);
  };
}

const initialRobots = await fetchText(`${directoryOrigin}/robots.txt`, "text/plain");
assertAllowedPath(listingPath, initialRobots);

const firstPageUrl = new URL(listingPath, directoryOrigin);
const firstPageHtml = await fetchText(firstPageUrl.href);
const firstPage = awaitImportCheerio(firstPageHtml);
const pageNumbers = firstPage("a[href*='page=']").toArray()
  .map((element) => Number(new URL(firstPage(element).attr("href"), firstPageUrl).searchParams.get("page")))
  .filter((page) => Number.isInteger(page) && page > 1);
const pageCount = Math.max(1, ...pageNumbers);
if (pageCount > 250) throw new Error(`Unexpected school-directory page count: ${pageCount}`);

const records = recordsFromListing(firstPageHtml, firstPageUrl.href);
for (let page = 2; page <= pageCount; page++) {
  const pageUrl = new URL(listingPath, directoryOrigin);
  pageUrl.searchParams.set("page", String(page));
  assertAllowedPath(pageUrl.pathname, initialRobots);
  await sleep(250);
  records.push(...recordsFromListing(await fetchText(pageUrl.href), pageUrl.href));
}
if (records.length === 0) throw new Error("School directory returned no school entries.");

const uniqueRecords = new Map();
for (const record of records) {
  const key = `${normalizedName(record.name)}|${normalizedName(localityFor(record))}`;
  if (!uniqueRecords.has(key)) uniqueRecords.set(key, record);
}
const schools = [...uniqueRecords.values()];
console.log(`Намерени ${records.length} записи (${schools.length} уникални); извличане на контакти и сайтове...`);

const pacedFetch = profileRequestQueue();
let nextIndex = 0;
let completedProfiles = 0;
let profileFailures = 0;
async function profileWorker() {
  while (nextIndex < schools.length) {
    const record = schools[nextIndex++];
    try {
      const html = await pacedFetch(record.profileUrl);
      parseProfile(html, record);
    } catch (error) {
      profileFailures++;
      if (profileFailures <= 15) {
        console.warn(
          `WARN ${record.name}: ${error instanceof Error ? error.message : "неуспешна профилна страница"}`,
        );
      }
    } finally {
      completedProfiles++;
      if (completedProfiles % 100 === 0) {
        console.log(`Профили обработени: ${completedProfiles}/${schools.length}`);
      }
    }
  }
}
await Promise.all(Array.from({ length: 2 }, () => profileWorker()));

const geonamesResponse = await fetch(geonamesUrl, {
  headers: { "user-agent": userAgent },
  signal: AbortSignal.timeout(30_000),
});
if (!geonamesResponse.ok) {
  throw new Error(`GeoNames returned HTTP ${geonamesResponse.status}.`);
}
const geography = geonamesData(
  unzipEntry(Buffer.from(await geonamesResponse.arrayBuffer()), "BG.txt").toString("utf8"),
);

const db = getDb();
const regionIds = new Map(
  db.prepare("SELECT slug, id FROM regions").all().map((row) => [row.slug, row.id]),
);
const category = db.prepare("SELECT id FROM institution_categories WHERE slug = 'uchilishta'").get();
if (!category) throw new Error("School category is missing from the database.");
let unknownRegionId = regionIds.get("unknown-region");
if (!unknownRegionId) {
  const region = db.prepare("INSERT INTO regions (name, slug) VALUES (?, ?)").run("Област неуточнена", "unknown-region");
  unknownRegionId = Number(region.lastInsertRowid);
  regionIds.set("unknown-region", unknownRegionId);
}

const existingSchools = db.prepare(`
  SELECT id, name, slug, municipality FROM educational_institutions WHERE category_id = ?
`).all(category.id);
const schoolByKey = new Map(
  existingSchools.map((school) => [
    `${normalizedName(school.name)}|${normalizedName(school.municipality)}`,
    school,
  ]),
);

const insertSchool = db.prepare(`
  INSERT INTO educational_institutions
    (region_id, category_id, municipality, name, slug, institution_type, address, phone, email, website, updated_at)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
`);
const updateSchool = db.prepare(`
  UPDATE educational_institutions SET
    region_id = ?, municipality = ?, address = COALESCE(?, address),
    phone = COALESCE(?, phone), email = COALESCE(?, email),
    website = COALESCE(website, ?), institution_type = COALESCE(institution_type, ?),
    updated_at = ?
  WHERE id = ?
`);
const insertSource = db.prepare(`
  INSERT INTO sources (institution_id, url, source_type, extracted_at, status)
  SELECT ?, ?, ?, ?, 'unverified'
  WHERE NOT EXISTS (SELECT 1 FROM sources WHERE institution_id = ? AND url = ?)
`);

db.exec("BEGIN IMMEDIATE");
try {
  let added = 0;
  let updated = 0;
  let unknownRegions = 0;
  for (const school of schools) {
    const locality = localityFor(school);
    const regionSlug = regionFor(school, geography);
    const regionId = regionIds.get(regionSlug) ?? unknownRegionId;
    if (regionSlug === "unknown-region" || !regionIds.has(regionSlug)) unknownRegions++;
    const key = `${normalizedName(school.name)}|${normalizedName(locality)}`;
    const existing = schoolByKey.get(key);
    const now = new Date().toISOString();
    let institutionId;
    if (existing) {
      updateSchool.run(
        regionId, locality, school.address, school.phone, school.email,
        school.website, "Училище", now, existing.id,
      );
      institutionId = existing.id;
      updated++;
    } else {
      let slug = slugify(`${school.name} ${locality}`);
      if (db.prepare("SELECT 1 FROM educational_institutions WHERE slug = ?").get(slug)) {
        const profileId = school.profileUrl.match(/(\d+)\.html(?:$|[?#])/)?.[1] ?? String(added + 1);
        slug = `${slug}-${profileId}`;
      }
      const result = insertSchool.run(
        regionId,
        category.id,
        locality,
        school.name,
        slug,
        "Училище",
        school.address,
        school.phone,
        school.email,
        school.website,
        now,
      );
      institutionId = Number(result.lastInsertRowid);
      schoolByKey.set(key, { id: institutionId, name: school.name, slug, municipality: locality });
      added++;
    }
    insertSource.run(
      institutionId,
      school.profileUrl,
      "third-party-school-directory",
      now,
      institutionId,
      school.profileUrl,
    );
    if (school.website) {
      insertSource.run(
        institutionId,
        school.website,
        "school-website-listed-in-directory",
        now,
        institutionId,
        school.website,
      );
    }
  }
  db.exec("COMMIT");
  console.log(
    `Училища: добавени ${added}, обновени ${updated}, неуточнена област ${unknownRegions}; профилни страници без данни ${profileFailures}.`,
  );
} catch (error) {
  db.exec("ROLLBACK");
  throw error;
}
