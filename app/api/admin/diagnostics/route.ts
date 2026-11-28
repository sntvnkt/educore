import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";

export async function GET(request: Request) {
  if (
    process.env.CRON_SECRET &&
    request.headers.get("authorization") !== `Bearer ${process.env.CRON_SECRET}`
  ) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const db = getDb();
  const count = (sql: string) =>
    (db.prepare(sql).get() as { count: number }).count;

  const institutions = db.prepare(`
    SELECT i.id, i.name, i.slug, i.website,
      i.last_scraped_at,
      (SELECT status FROM scraping_logs
       WHERE institution_id = i.id ORDER BY id DESC LIMIT 1) AS last_status,
      (SELECT finished_at FROM scraping_logs
       WHERE institution_id = i.id ORDER BY id DESC LIMIT 1) AS last_attempt_at
    FROM educational_institutions i
    ORDER BY i.name COLLATE NOCASE
  `).all();

  return NextResponse.json({
    institutions: institutions.length,
    institutionsWithOfficialSite: count(`
      SELECT COUNT(*) AS count FROM educational_institutions
      WHERE website IS NOT NULL AND TRIM(website) != ''
    `),
    institutionsWithoutOfficialSite: count(`
      SELECT COUNT(*) AS count FROM educational_institutions
      WHERE website IS NULL OR TRIM(website) = ''
    `),
    successfullyScannedSites: count(`
      SELECT COUNT(DISTINCT institution_id) AS count FROM scraping_logs
      WHERE status = 'success'
    `),
    failedTasks: count(`
      SELECT COUNT(*) AS count FROM scraping_logs WHERE status = 'failed'
    `),
    extractedPages: count("SELECT COUNT(*) AS count FROM institution_pages"),
    extractedDocuments: count("SELECT COUNT(*) AS count FROM documents"),
    categoryRecords: count("SELECT COUNT(*) AS count FROM institution_content"),
    scrapingLogs: count("SELECT COUNT(*) AS count FROM scraping_logs"),
    institutionDetails: institutions,
  });
}
