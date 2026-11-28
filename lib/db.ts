import { DatabaseSync } from "node:sqlite";
import path from "node:path";

const db = new DatabaseSync(path.join(process.cwd(), "educore.db"));

db.exec(`
  PRAGMA foreign_keys = ON;
  PRAGMA busy_timeout = 30000;
  PRAGMA journal_mode = WAL;
  CREATE TABLE IF NOT EXISTS regions (
    id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE, slug TEXT NOT NULL UNIQUE
  );
  CREATE TABLE IF NOT EXISTS municipalities (
    id INTEGER PRIMARY KEY, region_id INTEGER NOT NULL, name TEXT NOT NULL,
    FOREIGN KEY(region_id) REFERENCES regions(id)
  );
  CREATE TABLE IF NOT EXISTS institution_categories (
    id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE, slug TEXT NOT NULL UNIQUE
  );
  CREATE TABLE IF NOT EXISTS educational_institutions (
    id INTEGER PRIMARY KEY,
    region_id INTEGER NOT NULL,
    category_id INTEGER NOT NULL,
    municipality TEXT NOT NULL,
    name TEXT NOT NULL,
    slug TEXT NOT NULL UNIQUE,
    description TEXT,
    institution_type TEXT,
    address TEXT,
    phone TEXT,
    email TEXT,
    website TEXT,
    logo_url TEXT,
    official_registry_id TEXT UNIQUE,
    last_scraped_at TEXT,
    updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(region_id) REFERENCES regions(id),
    FOREIGN KEY(category_id) REFERENCES institution_categories(id)
  );
  CREATE TABLE IF NOT EXISTS institution_contacts (
    id INTEGER PRIMARY KEY, institution_id INTEGER NOT NULL,
    kind TEXT NOT NULL, value TEXT NOT NULL, verified INTEGER DEFAULT 0,
    FOREIGN KEY(institution_id) REFERENCES educational_institutions(id) ON DELETE CASCADE
  );
  CREATE TABLE IF NOT EXISTS news (
    id INTEGER PRIMARY KEY, institution_id INTEGER, title TEXT NOT NULL,
    summary TEXT, url TEXT, published_at TEXT, source_url TEXT,
    FOREIGN KEY(institution_id) REFERENCES educational_institutions(id) ON DELETE CASCADE
  );
  CREATE TABLE IF NOT EXISTS sources (
    id INTEGER PRIMARY KEY, institution_id INTEGER NOT NULL, url TEXT NOT NULL,
    source_type TEXT, extracted_at TEXT, status TEXT DEFAULT 'pending',
    FOREIGN KEY(institution_id) REFERENCES educational_institutions(id) ON DELETE CASCADE
  );
  CREATE TABLE IF NOT EXISTS category_summaries (
    institution_id INTEGER NOT NULL, category TEXT NOT NULL, summary TEXT NOT NULL,
    content_hash TEXT NOT NULL, source_url TEXT, updated_at TEXT NOT NULL,
    PRIMARY KEY(institution_id, category),
    FOREIGN KEY(institution_id) REFERENCES educational_institutions(id) ON DELETE CASCADE
  );
  CREATE TABLE IF NOT EXISTS ai_provider_state (
    provider TEXT PRIMARY KEY, next_request_at INTEGER NOT NULL,
    quota_day TEXT NOT NULL, daily_requests INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS scraping_logs (
    id INTEGER PRIMARY KEY, institution_id INTEGER NOT NULL, started_at TEXT,
    finished_at TEXT, status TEXT NOT NULL, message TEXT,
    FOREIGN KEY(institution_id) REFERENCES educational_institutions(id) ON DELETE CASCADE
  );
  CREATE TABLE IF NOT EXISTS teachers (
    id INTEGER PRIMARY KEY, institution_id INTEGER NOT NULL, name TEXT, position TEXT,
    subjects TEXT, qualification TEXT, contact TEXT, source_url TEXT,
    FOREIGN KEY(institution_id) REFERENCES educational_institutions(id) ON DELETE CASCADE
  );
  CREATE TABLE IF NOT EXISTS extracurricular_activities (
    id INTEGER PRIMARY KEY, institution_id INTEGER NOT NULL, name TEXT NOT NULL,
    kind TEXT, description TEXT, source_url TEXT, official_url TEXT,
    FOREIGN KEY(institution_id) REFERENCES educational_institutions(id) ON DELETE CASCADE
  );
  CREATE TABLE IF NOT EXISTS available_places (
    id INTEGER PRIMARY KEY, institution_id INTEGER NOT NULL, label TEXT, places INTEGER,
    academic_year TEXT, source_url TEXT, official_url TEXT,
    FOREIGN KEY(institution_id) REFERENCES educational_institutions(id) ON DELETE CASCADE
  );
  CREATE TABLE IF NOT EXISTS textbooks (
    id INTEGER PRIMARY KEY, institution_id INTEGER NOT NULL, grade TEXT, subject TEXT,
    title TEXT, publisher TEXT, authors TEXT, source_url TEXT, official_url TEXT,
    FOREIGN KEY(institution_id) REFERENCES educational_institutions(id) ON DELETE CASCADE
  );
  CREATE TABLE IF NOT EXISTS timetables (
    id INTEGER PRIMARY KEY, institution_id INTEGER NOT NULL, grade TEXT, parallel TEXT,
    weekday TEXT, timetable_url TEXT, source_url TEXT,
    FOREIGN KEY(institution_id) REFERENCES educational_institutions(id) ON DELETE CASCADE
  );
  CREATE TABLE IF NOT EXISTS class_teachers (
    id INTEGER PRIMARY KEY, institution_id INTEGER NOT NULL, grade TEXT, parallel TEXT,
    teacher_name TEXT, classroom TEXT, source_url TEXT,
    FOREIGN KEY(institution_id) REFERENCES educational_institutions(id) ON DELETE CASCADE
  );
  CREATE TABLE IF NOT EXISTS classrooms (
    id INTEGER PRIMARY KEY, institution_id INTEGER NOT NULL, name TEXT, details TEXT, source_url TEXT,
    FOREIGN KEY(institution_id) REFERENCES educational_institutions(id) ON DELETE CASCADE
  );
  CREATE TABLE IF NOT EXISTS regulations (
    id INTEGER PRIMARY KEY, institution_id INTEGER NOT NULL, title TEXT, document_url TEXT,
    published_at TEXT, source_url TEXT,
    FOREIGN KEY(institution_id) REFERENCES educational_institutions(id) ON DELETE CASCADE
  );
  CREATE TABLE IF NOT EXISTS administrative_documents (
    id INTEGER PRIMARY KEY, institution_id INTEGER NOT NULL, title TEXT, description TEXT,
    document_url TEXT, published_at TEXT, source_url TEXT,
    FOREIGN KEY(institution_id) REFERENCES educational_institutions(id) ON DELETE CASCADE
  );
  CREATE TABLE IF NOT EXISTS study_plans (
    id INTEGER PRIMARY KEY, institution_id INTEGER NOT NULL, title TEXT, document_url TEXT,
    academic_year TEXT, source_url TEXT,
    FOREIGN KEY(institution_id) REFERENCES educational_institutions(id) ON DELETE CASCADE
  );
  CREATE TABLE IF NOT EXISTS galleries (
    id INTEGER PRIMARY KEY, institution_id INTEGER NOT NULL, image_url TEXT, caption TEXT,
    source_url TEXT,
    FOREIGN KEY(institution_id) REFERENCES educational_institutions(id) ON DELETE CASCADE
  );
  CREATE TABLE IF NOT EXISTS consultations (
    id INTEGER PRIMARY KEY, institution_id INTEGER NOT NULL, teacher_name TEXT, subject TEXT,
    weekday TEXT, time TEXT, classroom TEXT, source_url TEXT, official_url TEXT,
    FOREIGN KEY(institution_id) REFERENCES educational_institutions(id) ON DELETE CASCADE
  );
  CREATE TABLE IF NOT EXISTS specialties (
    id INTEGER PRIMARY KEY, institution_id INTEGER NOT NULL, name TEXT, degree TEXT,
    mode TEXT, duration TEXT, admission_details TEXT, source_url TEXT, official_url TEXT,
    FOREIGN KEY(institution_id) REFERENCES educational_institutions(id) ON DELETE CASCADE
  );
  CREATE TABLE IF NOT EXISTS profiles (
    id INTEGER PRIMARY KEY, institution_id INTEGER NOT NULL, name TEXT, admission_details TEXT,
    places INTEGER, source_url TEXT, official_url TEXT,
    FOREIGN KEY(institution_id) REFERENCES educational_institutions(id) ON DELETE CASCADE
  );
  CREATE TABLE IF NOT EXISTS faculties (
    id INTEGER PRIMARY KEY, institution_id INTEGER NOT NULL, name TEXT, source_url TEXT,
    official_url TEXT,
    FOREIGN KEY(institution_id) REFERENCES educational_institutions(id) ON DELETE CASCADE
  );
  CREATE TABLE IF NOT EXISTS institution_pages (
    id INTEGER PRIMARY KEY,
    institution_id INTEGER NOT NULL,
    url TEXT NOT NULL,
    title TEXT,
    category TEXT,
    content_hash TEXT,
    published_content_hash TEXT,
    original_text TEXT NOT NULL DEFAULT '',
    cleaned_text TEXT NOT NULL DEFAULT '',
    academic_period TEXT,
    temporal_status TEXT NOT NULL DEFAULT 'undated',
    quality_status TEXT NOT NULL DEFAULT 'needs_review',
    quality_reason TEXT,
    extraction_method TEXT,
    extraction_errors TEXT NOT NULL DEFAULT '[]',
    extracted_at TEXT,
    http_etag TEXT,
    last_modified TEXT,
    verification_status TEXT NOT NULL DEFAULT 'pending',
    UNIQUE(institution_id, url),
    FOREIGN KEY(institution_id) REFERENCES educational_institutions(id) ON DELETE CASCADE
  );
  CREATE TABLE IF NOT EXISTS institution_content (
    id INTEGER PRIMARY KEY,
    institution_id INTEGER NOT NULL,
    category TEXT NOT NULL,
    source_url TEXT,
    source_page_id INTEGER,
    extracted_content TEXT NOT NULL,
    original_content TEXT NOT NULL DEFAULT '',
    cleaned_content TEXT NOT NULL DEFAULT '',
    academic_period TEXT,
    temporal_status TEXT NOT NULL DEFAULT 'undated',
    extraction_timestamp TEXT NOT NULL,
    publication_date TEXT,
    content_hash TEXT NOT NULL,
    quality_status TEXT NOT NULL DEFAULT 'needs_review',
    quality_reason TEXT,
    extraction_method TEXT,
    error_details TEXT,
    verification_status TEXT NOT NULL DEFAULT 'automatic_pending',
    FOREIGN KEY(institution_id) REFERENCES educational_institutions(id) ON DELETE CASCADE,
    FOREIGN KEY(source_page_id) REFERENCES institution_pages(id) ON DELETE SET NULL,
    UNIQUE(institution_id, category, content_hash)
  );
  CREATE TABLE IF NOT EXISTS documents (
    id INTEGER PRIMARY KEY,
    institution_id INTEGER NOT NULL,
    title TEXT,
    document_url TEXT NOT NULL,
    source_url TEXT,
    file_type TEXT,
    category TEXT,
    original_text TEXT NOT NULL DEFAULT '',
    extracted_text TEXT,
    publication_date TEXT,
    academic_period TEXT,
    temporal_status TEXT NOT NULL DEFAULT 'undated',
    extraction_timestamp TEXT NOT NULL,
    content_hash TEXT,
    quality_status TEXT NOT NULL DEFAULT 'needs_review',
    quality_reason TEXT,
    extraction_method TEXT,
    error_details TEXT,
    verification_status TEXT NOT NULL DEFAULT 'automatic_pending',
    FOREIGN KEY(institution_id) REFERENCES educational_institutions(id) ON DELETE CASCADE,
    UNIQUE(institution_id, document_url)
  );
  CREATE TABLE IF NOT EXISTS scraping_jobs (
    id INTEGER PRIMARY KEY,
    institution_id INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    job_type TEXT NOT NULL DEFAULT 'full',
    scheduled_at TEXT,
    started_at TEXT,
    finished_at TEXT,
    attempt_count INTEGER NOT NULL DEFAULT 0,
    last_error TEXT,
    FOREIGN KEY(institution_id) REFERENCES educational_institutions(id) ON DELETE CASCADE
  );
`);

const newsColumns = db.prepare("PRAGMA table_info(news)").all() as { name: string }[];
if (!newsColumns.some((column) => column.name === "source_url")) {
  db.exec("ALTER TABLE news ADD COLUMN source_url TEXT");
}

const linkColumns = [
  ["extracurricular_activities", "official_url"],
  ["available_places", "official_url"],
  ["textbooks", "official_url"],
  ["consultations", "official_url"],
  ["specialties", "official_url"],
  ["profiles", "official_url"],
  ["faculties", "official_url"],
] as const;
for (const [table, column] of linkColumns) {
  const columns = db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
  if (!columns.some((entry) => entry.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} TEXT`);
  }
}

const institutionColumns = db.prepare("PRAGMA table_info(educational_institutions)").all() as { name: string }[];
if (!institutionColumns.some((column) => column.name === "official_registry_id")) {
  db.exec("ALTER TABLE educational_institutions ADD COLUMN official_registry_id TEXT");
  db.exec("CREATE UNIQUE INDEX IF NOT EXISTS educational_institutions_official_registry_id ON educational_institutions(official_registry_id)");
}

for (const [table, column, definition] of [
  ["news", "content_hash", "TEXT"],
  ["news", "verification_status", "TEXT NOT NULL DEFAULT 'automatic_pending'"],
  ["news", "quality_status", "TEXT NOT NULL DEFAULT 'needs_review'"],
  ["sources", "verification_status", "TEXT NOT NULL DEFAULT 'pending'"],
  ["sources", "last_checked_at", "TEXT"],
  ["scraping_logs", "job_type", "TEXT NOT NULL DEFAULT 'full'"],
  ["institution_pages", "published_content_hash", "TEXT"],
  ["institution_pages", "original_text", "TEXT NOT NULL DEFAULT ''"],
  ["institution_pages", "cleaned_text", "TEXT NOT NULL DEFAULT ''"],
  ["institution_pages", "academic_period", "TEXT"],
  ["institution_pages", "temporal_status", "TEXT NOT NULL DEFAULT 'undated'"],
  ["institution_pages", "quality_status", "TEXT NOT NULL DEFAULT 'needs_review'"],
  ["institution_pages", "quality_reason", "TEXT"],
  ["institution_pages", "extraction_method", "TEXT"],
  ["institution_pages", "extraction_errors", "TEXT NOT NULL DEFAULT '[]'"],
  ["institution_content", "original_content", "TEXT NOT NULL DEFAULT ''"],
  ["institution_content", "cleaned_content", "TEXT NOT NULL DEFAULT ''"],
  ["institution_content", "academic_period", "TEXT"],
  ["institution_content", "temporal_status", "TEXT NOT NULL DEFAULT 'undated'"],
  ["institution_content", "quality_status", "TEXT NOT NULL DEFAULT 'needs_review'"],
  ["institution_content", "quality_reason", "TEXT"],
  ["institution_content", "extraction_method", "TEXT"],
  ["institution_content", "error_details", "TEXT"],
  ["documents", "category", "TEXT"],
  ["documents", "original_text", "TEXT NOT NULL DEFAULT ''"],
  ["documents", "academic_period", "TEXT"],
  ["documents", "temporal_status", "TEXT NOT NULL DEFAULT 'undated'"],
  ["documents", "quality_status", "TEXT NOT NULL DEFAULT 'needs_review'"],
  ["documents", "quality_reason", "TEXT"],
  ["documents", "extraction_method", "TEXT"],
  ["documents", "error_details", "TEXT"],
  ["galleries", "content_hash", "TEXT"],
  ["galleries", "quality_status", "TEXT NOT NULL DEFAULT 'needs_review'"],
  ["galleries", "quality_reason", "TEXT"],
  ["galleries", "extraction_method", "TEXT"],
  ["galleries", "extracted_at", "TEXT"],
] as const) {
  const columns = db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
  if (!columns.some((entry) => entry.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

db.exec(`
  CREATE INDEX IF NOT EXISTS institution_pages_institution_idx ON institution_pages(institution_id);
  CREATE INDEX IF NOT EXISTS institution_pages_category_idx ON institution_pages(category);
  CREATE INDEX IF NOT EXISTS institution_pages_quality_idx ON institution_pages(quality_status);
  CREATE INDEX IF NOT EXISTS institution_content_institution_idx ON institution_content(institution_id);
  CREATE INDEX IF NOT EXISTS institution_content_category_idx ON institution_content(category);
  CREATE INDEX IF NOT EXISTS institution_content_quality_idx ON institution_content(quality_status);
  CREATE INDEX IF NOT EXISTS documents_institution_idx ON documents(institution_id);
  CREATE INDEX IF NOT EXISTS documents_document_url_idx ON documents(document_url);
  CREATE INDEX IF NOT EXISTS documents_quality_idx ON documents(quality_status);
  CREATE INDEX IF NOT EXISTS scraping_jobs_institution_idx ON scraping_jobs(institution_id);
  CREATE INDEX IF NOT EXISTS scraping_jobs_status_idx ON scraping_jobs(status);
  CREATE INDEX IF NOT EXISTS scraping_logs_institution_idx ON scraping_logs(institution_id);
  CREATE INDEX IF NOT EXISTS news_institution_idx ON news(institution_id);
  CREATE INDEX IF NOT EXISTS sources_institution_idx ON sources(institution_id);
`);

export type Institution = {
  id: number;
  region_id: number;
  category_id: number;
  municipality: string;
  name: string;
  slug: string;
  description: string | null;
  institution_type: string | null;
  address: string | null;
  phone: string | null;
  email: string | null;
  website: string | null;
  logo_url: string | null;
  official_registry_id: string | null;
  last_scraped_at: string | null;
  updated_at: string | null;
  region?: string;
  region_slug?: string;
  category?: string;
  category_slug?: string;
};

const regions = [
  ["Благоевград","blagoevgrad"],["Бургас","burgas"],["Варна","varna"],["Велико Търново","veliko-tarnovo"],
  ["Видин","vidin"],["Враца","vratsa"],["Габрово","gabrovo"],["Добрич","dobrich"],["Кърджали","kardzhali"],
  ["Кюстендил","kyustendil"],["Ловеч","lovech"],["Монтана","montana"],["Пазарджик","pazardzhik"],
  ["Перник","pernik"],["Плевен","pleven"],["Пловдив","plovdiv"],["Разград","razgrad"],
  ["Русе","ruse"],["Силистра","silistra"],["Сливен","sliven"],["Смолян","smolyan"],
  ["София","sofia-oblast"],["София (столица)","sofia"],["Стара Загора","stara-zagora"],
  ["Търговище","targovishte"],  ["Хасково","haskovo"],["Шумен","shumen"],["Ямбол","yambol"],
  ["Област неуточнена","unknown-region"]
];

const insertRegionSafe = db.prepare("INSERT OR IGNORE INTO regions (name, slug) VALUES (?, ?)");
const insertCategory = db.prepare("INSERT OR IGNORE INTO institution_categories (name, slug) VALUES (?, ?)");

for (const [name, slug] of regions) insertRegionSafe.run(name, slug);
insertCategory.run("Училища", "uchilishta");
insertCategory.run("Университети", "universiteti");

db.prepare(`
  UPDATE educational_institutions
  SET website = 'https://mg-babatonka.bg/'
  WHERE slug = 'mg-baba-tonka' AND website = 'https://baba-tonka.net/'
`).run();

export function getDb() {
  return db;
}

export function getRegions() {
  return db.prepare("SELECT name, slug FROM regions ORDER BY name COLLATE NOCASE").all() as { name: string; slug: string }[];
}

export function institutionSelect(
  where = "",
  params: (null | number | bigint | string | NodeJS.ArrayBufferView)[] = []
) {
  const sql = `
    SELECT i.*, r.name AS region, r.slug AS region_slug,
           c.name AS category, c.slug AS category_slug
    FROM educational_institutions i
    JOIN regions r ON r.id = i.region_id
    JOIN institution_categories c ON c.id = i.category_id
    ${where}
  `;
  return db.prepare(sql).all(...params) as unknown as Institution[];
}
