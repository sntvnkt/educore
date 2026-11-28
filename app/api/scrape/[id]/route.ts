import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { scrapeInstitutionWebsite } from "@/lib/scraper";
import { recordScrapeFailure, saveScrapeResult } from "@/lib/scrape-persistence";

export async function POST(_: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const db = getDb();
  const institution = db.prepare("SELECT * FROM educational_institutions WHERE id = ?").get(Number(id)) as { website: string | null } | undefined;
  if (!institution?.website) return NextResponse.json({ error: "Няма официален уебсайт." }, { status: 404 });
  const started = new Date().toISOString();
  try {
    const result = await scrapeInstitutionWebsite(institution.website);
    const saved = saveScrapeResult(Number(id), result, started);
    return NextResponse.json({ ...result, saved });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";
    recordScrapeFailure(Number(id), started, error);
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
