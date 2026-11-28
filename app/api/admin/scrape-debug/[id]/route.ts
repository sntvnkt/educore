import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const secret = process.env.CRON_SECRET;
  if (!secret) {
    return NextResponse.json({ error: "Scrape diagnostics are disabled until CRON_SECRET is configured." }, { status: 503 });
  }
  if (request.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await context.params;
  const institutionId = Number(id);
  if (!Number.isInteger(institutionId) || institutionId <= 0) {
    return NextResponse.json({ error: "Invalid institution ID." }, { status: 400 });
  }

  const db = getDb();
  const institution = db.prepare(
    "SELECT id, name, website FROM educational_institutions WHERE id = ?",
  ).get(institutionId);
  if (!institution) return NextResponse.json({ error: "Institution not found." }, { status: 404 });

  const pages = db.prepare(`
    SELECT url, title, original_text AS originalText, cleaned_text AS cleanedText,
      category, quality_status AS qualityStatus, quality_reason AS rejectionReason,
      extraction_method AS extractionMethod, extraction_errors AS extractionErrors,
      academic_period AS academicPeriod, temporal_status AS temporalStatus,
      extracted_at AS extractedAt, verification_status AS verificationStatus
    FROM institution_pages
    WHERE institution_id = ?
    ORDER BY extracted_at DESC, id DESC
  `).all(institutionId);
  const documents = db.prepare(`
    SELECT document_url AS url, title, file_type AS fileType,
      original_text AS originalText, extracted_text AS cleanedText, category,
      publication_date AS publicationDate,
      academic_period AS academicPeriod, temporal_status AS temporalStatus,
      quality_status AS qualityStatus, quality_reason AS rejectionReason,
      extraction_method AS extractionMethod, error_details AS extractionErrors,
      extraction_timestamp AS extractedAt, verification_status AS verificationStatus
    FROM documents
    WHERE institution_id = ?
    ORDER BY extraction_timestamp DESC, id DESC
  `).all(institutionId);

  return NextResponse.json({ institution, pages, documents });
}
