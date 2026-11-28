import { NextResponse } from "next/server";
import { institutionSelect } from "@/lib/db";
import { scrapeInstitutionWebsite } from "@/lib/scraper";
import { recordScrapeFailure, saveScrapeResult } from "@/lib/scrape-persistence";

export async function GET(request: Request) {
  if (process.env.CRON_SECRET && request.headers.get("authorization") !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  let successes = 0;
  let failures = 0;
  for (const institution of institutionSelect("WHERE i.website IS NOT NULL")) {
    const started = new Date().toISOString();
    try {
      const result = await scrapeInstitutionWebsite(institution.website!);
      saveScrapeResult(institution.id, result, started);
      successes++;
    } catch (error) {
      failures++;
      recordScrapeFailure(institution.id, started, error);
    }
  }
  return NextResponse.json({ successes, failures });
}
