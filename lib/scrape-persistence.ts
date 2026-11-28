import { createHash } from "node:crypto";
import { getDb } from "./db.ts";
import { assessContentQuality, newsIdentity } from "./scraper.ts";
import type { ScrapeResult } from "./scraper";

function hash(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

interface SaveScrapeOptions {
  retireUnseen?: boolean;
}

export function saveScrapeResult(
  institutionId: number,
  result: ScrapeResult,
  startedAt: string,
  options: SaveScrapeOptions = {},
) {
  if (options.retireUnseen && !result.coverage.complete) {
    throw new Error("Cannot retire unseen records while the focused crawl is incomplete.");
  }
  const db = getDb();
  const finishedAt = new Date().toISOString();
  db.exec("BEGIN IMMEDIATE");
  try {
    db.prepare(`
      UPDATE educational_institutions
      SET description = COALESCE(NULLIF(?, ''), description),
          address = COALESCE(NULLIF(?, ''), address),
          phone = COALESCE(NULLIF(?, ''), phone),
          email = COALESCE(NULLIF(?, ''), email),
          last_scraped_at = ?,
          updated_at = ?
      WHERE id = ?
    `).run(
      result.description,
      result.address,
      result.phone,
      result.email,
      finishedAt,
      finishedAt,
      institutionId,
    );

    let contentCount = 0;
    let documentCount = 0;
    let warningsCount = result.errors.length;

    for (const page of result.pages) {
      const contentHash = page.text ? hash(page.text) : null;
      const pageError = [...page.extractionErrors];
      const quality = page.qualityStatus;
      if (quality !== "sufficient_content") warningsCount++;

      db.prepare(`
        INSERT INTO institution_pages
          (institution_id, url, title, category, content_hash, published_content_hash,
           original_text, cleaned_text, academic_period, temporal_status,
           quality_status, quality_reason, extraction_method,
           extraction_errors, extracted_at, verification_status)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'automatic_pending')
        ON CONFLICT(institution_id, url) DO UPDATE SET
          title = excluded.title,
          category = excluded.category,
          content_hash = excluded.content_hash,
          published_content_hash = CASE
            WHEN excluded.quality_status = 'sufficient_content'
              THEN excluded.content_hash
            ELSE institution_pages.published_content_hash
          END,
          original_text = excluded.original_text,
          cleaned_text = excluded.cleaned_text,
          academic_period = excluded.academic_period,
          temporal_status = excluded.temporal_status,
          quality_status = excluded.quality_status,
          quality_reason = excluded.quality_reason,
          extraction_method = excluded.extraction_method,
          extraction_errors = excluded.extraction_errors,
          extracted_at = excluded.extracted_at,
          verification_status = 'automatic_pending'
      `).run(
        institutionId,
        page.url,
        page.title,
        page.category,
        contentHash,
        quality === "sufficient_content" ? contentHash : null,
        page.originalText,
        page.text,
        page.academicPeriod,
        page.temporalStatus,
        quality,
        page.qualityReason,
        page.extractionMethod,
        JSON.stringify(pageError),
        finishedAt,
      );

      const pageRow = db.prepare(
        "SELECT id FROM institution_pages WHERE institution_id = ? AND url = ?",
      ).get(institutionId, page.url) as { id: number };
      if (page.originalText || page.text) {
        db.prepare(`
          INSERT INTO institution_content
            (institution_id, category, source_url, source_page_id, extracted_content,
             original_content, cleaned_content, academic_period, temporal_status,
             extraction_timestamp, content_hash,
             quality_status, quality_reason, extraction_method, error_details,
             verification_status)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'automatic_pending')
          ON CONFLICT(institution_id, category, content_hash) DO UPDATE SET
            source_url = excluded.source_url,
            source_page_id = excluded.source_page_id,
            extracted_content = excluded.extracted_content,
            original_content = excluded.original_content,
            cleaned_content = excluded.cleaned_content,
            academic_period = excluded.academic_period,
            temporal_status = excluded.temporal_status,
            extraction_timestamp = excluded.extraction_timestamp,
            quality_status = excluded.quality_status,
            quality_reason = excluded.quality_reason,
            extraction_method = excluded.extraction_method,
            error_details = excluded.error_details,
            verification_status = 'automatic_pending'
        `).run(
          institutionId,
          page.category ?? "unclassified",
          page.url,
          pageRow.id,
          page.text,
          page.originalText,
          page.text,
          page.academicPeriod,
          page.temporalStatus,
          finishedAt,
          contentHash ?? hash(page.originalText),
          quality,
          page.qualityReason,
          page.extractionMethod,
          pageError.length ? pageError.join("\n") : null,
        );
        if (quality === "sufficient_content") contentCount++;
      }

      const sourceStatus = quality === "sufficient_content" ? "automatic_pending" : "needs_review";
      const source = db.prepare(`
        UPDATE sources
        SET source_type = 'official-website', extracted_at = ?, last_checked_at = ?,
            status = ?, verification_status = ?
        WHERE institution_id = ? AND url = ?
      `).run(finishedAt, finishedAt, sourceStatus, sourceStatus, institutionId, page.url);
      if (source.changes === 0) {
        db.prepare(`
          INSERT INTO sources
            (institution_id, url, source_type, extracted_at, last_checked_at, status, verification_status)
          VALUES (?, ?, 'official-website', ?, ?, ?, ?)
        `).run(institutionId, page.url, finishedAt, finishedAt, sourceStatus, sourceStatus);
      }

      for (const document of page.documents) {
        if (document.qualityStatus !== "sufficient_content") warningsCount++;
        const documentHash = document.extractedText ? hash(document.extractedText) : null;
        const extension = new URL(document.url).pathname.split(".").pop()?.toLowerCase() ?? null;
        db.prepare(`
          INSERT INTO documents
            (institution_id, title, document_url, source_url, file_type, category,
             original_text, extracted_text, publication_date, academic_period,
             temporal_status, extraction_timestamp,
             content_hash, quality_status, quality_reason, extraction_method, error_details,
             verification_status)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'automatic_pending')
          ON CONFLICT(institution_id, document_url) DO UPDATE SET
            title = excluded.title,
            source_url = excluded.source_url,
            file_type = excluded.file_type,
            category = excluded.category,
            original_text = CASE WHEN excluded.quality_status = 'sufficient_content'
              THEN excluded.original_text ELSE documents.original_text END,
            extracted_text = CASE WHEN excluded.quality_status = 'sufficient_content'
              THEN excluded.extracted_text ELSE documents.extracted_text END,
            publication_date = COALESCE(excluded.publication_date, documents.publication_date),
            academic_period = excluded.academic_period,
            temporal_status = excluded.temporal_status,
            extraction_timestamp = excluded.extraction_timestamp,
            content_hash = CASE WHEN excluded.quality_status = 'sufficient_content'
              THEN excluded.content_hash ELSE documents.content_hash END,
            quality_status = excluded.quality_status,
            quality_reason = excluded.quality_reason,
            extraction_method = excluded.extraction_method,
            error_details = excluded.error_details,
            verification_status = 'automatic_pending'
        `).run(
          institutionId,
          document.title,
          document.url,
          document.sourcePage,
          extension,
          document.category,
          document.originalText,
          document.extractedText,
          document.publishedAt,
          document.academicPeriod,
          document.temporalStatus,
          finishedAt,
          documentHash,
          document.qualityStatus,
          document.qualityReason,
          document.extractionMethod,
          document.errorDetails,
        );
        if (document.qualityStatus === "sufficient_content") documentCount++;
      }

      for (const image of page.images) {
        if (image.qualityStatus !== "sufficient_content") warningsCount++;
        const existing = db.prepare(
          "SELECT id FROM galleries WHERE institution_id = ? AND image_url = ? ORDER BY id LIMIT 1",
        ).get(institutionId, image.imageUrl) as { id: number } | undefined;
        if (existing) {
          db.prepare(`
            UPDATE galleries
            SET caption = ?, source_url = ?, content_hash = COALESCE(?, content_hash),
                quality_status = ?, quality_reason = ?, extraction_method = ?, extracted_at = ?
            WHERE id = ?
          `).run(
            image.caption,
            image.sourceUrl,
            image.contentHash,
            image.qualityStatus,
            image.qualityReason,
            "official-gallery-image",
            finishedAt,
            existing.id,
          );
        } else {
          db.prepare(`
            INSERT INTO galleries
              (institution_id, image_url, caption, source_url, content_hash,
               quality_status, quality_reason, extraction_method, extracted_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, 'official-gallery-image', ?)
          `).run(
            institutionId,
            image.imageUrl,
            image.caption,
            image.sourceUrl,
            image.contentHash,
            image.qualityStatus,
            image.qualityReason,
            finishedAt,
          );
        }
      }
    }

    const newsByUrl = new Map<string, (typeof result.pages)[number]["news"][number]>();
    for (const item of result.pages.flatMap((page) => page.news)) {
      if (!item.summary) continue;
      const content = `${item.summary}\n${item.publishedAt ?? ""}\nНовина`;
      if (assessContentQuality(content, item.title, "news").status !== "sufficient_content") continue;
      const identity = newsIdentity(item.url);
      const current = newsByUrl.get(identity);
      const quality = item.summary.length + Number(Boolean(item.publishedAt));
      const currentQuality = current ? current.summary?.length ?? 0 : -1;
      if (quality > currentQuality) newsByUrl.set(identity, item);
    }

    for (const [identity, item] of newsByUrl) {
      const newsHash = hash(`${item.title}\n${item.summary ?? ""}\n${item.publishedAt ?? ""}`);
      const existing = db.prepare(
        "SELECT id FROM news WHERE institution_id = ? AND url = ? ORDER BY id LIMIT 1",
      ).get(institutionId, identity) as { id: number } | undefined;
      if (existing) {
        db.prepare(`
          UPDATE news SET title = ?, summary = ?, published_at = ?, source_url = ?,
            content_hash = ?, quality_status = 'sufficient_content',
            verification_status = 'automatic_pending'
          WHERE id = ?
        `).run(item.title, item.summary, item.publishedAt, item.sourcePage, newsHash, existing.id);
      } else {
        db.prepare(`
          INSERT INTO news
            (institution_id, title, summary, url, published_at, source_url, content_hash,
             quality_status, verification_status)
          VALUES (?, ?, ?, ?, ?, ?, ?, 'sufficient_content', 'automatic_pending')
        `).run(
          institutionId,
          item.title,
          item.summary,
          identity,
          item.publishedAt,
          item.sourcePage,
          newsHash,
        );
      }
    }

    if (options.retireUnseen) {
      const seenPageUrls = new Set(result.pages.map((page) => page.url));
      const oldPages = db.prepare(
        "SELECT id, url FROM institution_pages WHERE institution_id = ?",
      ).all(institutionId) as { id: number; url: string }[];
      for (const page of oldPages) {
        if (seenPageUrls.has(page.url)) continue;
        const reason = "Не е намерена при последното пълно целево обхождане.";
        db.prepare(`
          UPDATE institution_pages
          SET quality_status = 'needs_review', quality_reason = ?,
              published_content_hash = NULL, verification_status = 'automatic_pending'
          WHERE id = ?
        `).run(reason, page.id);
        db.prepare(`
          UPDATE institution_content
          SET quality_status = 'needs_review', quality_reason = ?,
              verification_status = 'automatic_pending'
          WHERE source_page_id = ?
        `).run(reason, page.id);
        db.prepare(`
          UPDATE sources SET status = 'needs_review', verification_status = 'needs_review'
          WHERE institution_id = ? AND url = ?
        `).run(institutionId, page.url);
      }

      const seenDocumentUrls = new Set(
        result.pages.flatMap((page) => page.documents.map((document) => document.url)),
      );
      const oldDocuments = db.prepare(
        "SELECT id, document_url FROM documents WHERE institution_id = ?",
      ).all(institutionId) as { id: number; document_url: string }[];
      for (const document of oldDocuments) {
        if (seenDocumentUrls.has(document.document_url)) continue;
        db.prepare(`
          UPDATE documents
          SET quality_status = 'needs_review',
              quality_reason = 'Документът не е намерен при последното пълно целево обхождане.',
              verification_status = 'automatic_pending'
          WHERE id = ?
        `).run(document.id);
      }

      const seenImageUrls = new Set(
        result.pages.flatMap((page) => page.images.map((image) => image.imageUrl)),
      );
      const oldImages = db.prepare(
        "SELECT id, image_url FROM galleries WHERE institution_id = ?",
      ).all(institutionId) as { id: number; image_url: string }[];
      for (const image of oldImages) {
        if (seenImageUrls.has(image.image_url)) continue;
        db.prepare(`
          UPDATE galleries SET quality_status = 'needs_review',
            quality_reason = 'Изображението не е намерено при последното пълно целево обхождане.'
          WHERE id = ?
        `).run(image.id);
      }

      const seenNewsUrls = new Set(newsByUrl.keys());
      const oldNews = db.prepare(
        "SELECT id, url FROM news WHERE institution_id = ?",
      ).all(institutionId) as { id: number; url: string | null }[];
      for (const item of oldNews) {
        if (item.url && seenNewsUrls.has(item.url)) continue;
        db.prepare(`
          UPDATE news SET quality_status = 'needs_review', verification_status = 'automatic_pending'
          WHERE id = ?
        `).run(item.id);
      }
    }

    const warningDetails = [
      ...result.errors,
      ...result.pages.filter((page) => page.qualityStatus !== "sufficient_content")
        .map((page) => `${page.url}: ${page.qualityReason ?? page.qualityStatus}`),
      ...result.pages.flatMap((page) => page.documents
        .filter((document) => document.qualityStatus !== "sufficient_content")
        .map((document) => `${document.url}: ${document.qualityReason ?? document.qualityStatus}`)),
      ...result.pages.flatMap((page) => page.images
        .filter((image) => image.qualityStatus !== "sufficient_content")
        .map((image) => `${image.imageUrl}: ${image.qualityReason ?? image.qualityStatus}`)),
    ].slice(0, 5).join(" | ");
    db.prepare(`
      INSERT INTO scraping_logs (institution_id, started_at, finished_at, status, message)
      VALUES (?, ?, ?, 'success', ?)
    `).run(
      institutionId,
      startedAt,
      finishedAt,
      `${contentCount} качествени страници; ${documentCount} извлечени документа; ${newsByUrl.size} новини` +
        (warningDetails ? `; проверки: ${warningDetails}` : ""),
    );
    db.exec("COMMIT");
    return {
      newsCount: newsByUrl.size,
      contentCount,
      documentCount,
      pagesCount: result.pages.length,
      warningsCount,
    };
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

export function recordScrapeFailure(institutionId: number, startedAt: string, error: unknown) {
  const message = error instanceof Error ? error.message : "Unknown error";
  getDb().prepare(`
    INSERT INTO scraping_logs (institution_id, started_at, finished_at, status, message)
    VALUES (?, ?, ?, 'failed', ?)
  `).run(institutionId, startedAt, new Date().toISOString(), message);
}
