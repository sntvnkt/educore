import { getDb, institutionSelect } from "../lib/db.ts";
import { recordScrapeFailure, saveScrapeResult } from "../lib/scrape-persistence.ts";
import { scrapeInstitutionWebsite } from "../lib/scraper.ts";

const retryFailed = process.argv.includes("--retry-failed");
const condition = retryFailed
  ? `WHERE i.website IS NOT NULL AND (
      SELECT log.status FROM scraping_logs log
      WHERE log.institution_id = i.id ORDER BY log.id DESC LIMIT 1
    ) = 'failed'`
  : "WHERE i.website IS NOT NULL";
const institutions = institutionSelect(condition);
let nextIndex = 0;
let successes = 0;
let failures = 0;
const db = getDb();

async function worker() {
  while (nextIndex < institutions.length) {
    const institution = institutions[nextIndex++];
    const startedAt = new Date().toISOString();
    try {
      const result = await scrapeInstitutionWebsite(institution.website);
      const saved = saveScrapeResult(institution.id, result, startedAt);
      successes++;
      console.log(
        `OK ${institution.name}: ${saved.newsCount} новини, ${saved.contentCount} качествени страници, ${saved.documentCount} извлечени документа, ${saved.pagesCount} сканирани страници, ${saved.warningsCount} предупреждения`,
      );
      for (const warning of result.errors) console.warn(`WARN ${institution.name}: ${warning}`);
    } catch (error) {
      failures++;
      recordScrapeFailure(institution.id, startedAt, error);
      console.error(
        `FAIL ${institution.name}: ${error instanceof Error ? error.message : "Unknown error"}`,
      );
    }
  }
}

await Promise.all(Array.from({ length: Math.min(4, institutions.length) }, () => worker()));
console.log(`Завършено: ${successes} успешни, ${failures} неуспешни от ${institutions.length}.`);
if (failures > 0) process.exitCode = 1;
