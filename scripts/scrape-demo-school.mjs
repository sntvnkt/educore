import { institutionSelect } from "../lib/db.ts";
import { saveScrapeResult } from "../lib/scrape-persistence.ts";
import { scrapeInstitutionWebsite } from "../lib/scraper.ts";

const institution = institutionSelect("WHERE i.id = ?", [1])[0];
if (!institution?.website) throw new Error("МГ „Баба Тонка“ has no official website in the database.");

const startedAt = new Date().toISOString();
const result = await scrapeInstitutionWebsite(institution.website, {
  maxPages: 120,
  maxSectionPages: 100,
  maxNewsArticles: 12,
  maxDocuments: 300,
  maxGalleryImages: 40,
  trustedHosts: ["mg-babatonka.edupage.org"],
  seedUrls: [
    { url: "https://mg-babatonka.bg/page.php?18", category: "contact" },
    { url: "https://mg-babatonka.bg/e107_plugins/content/content.php?content.30", category: "teachers" },
    { url: "https://mg-babatonka.bg/e107_plugins/content/content.php?content.29", category: "teachers" },
    { url: "https://mg-babatonka.bg/e107_plugins/content/content.php?content.18", category: "extracurricular" },
    { url: "https://mg-babatonka.bg/e107_plugins/content/content.php?content.19", category: "extracurricular" },
    { url: "https://mg-babatonka.bg/page.php?15", category: "admissions" },
    { url: "https://mg-babatonka.bg/e107_plugins/content/content.php?content.16", category: "admissions" },
    { url: "https://mg-babatonka.bg/e107_plugins/content/content.php?content.17", category: "admissions" },
    { url: "https://mg-babatonka.bg/e107_plugins/content/content.php?content.13", category: "textbooks" },
    { url: "https://mg-babatonka.bg/e107_plugins/content/content.php?content.12", category: "timetable" },
    { url: "https://mg-babatonka.bg/e107_plugins/content/content.php?content.60", category: "classTeachers" },
    { url: "https://mg-babatonka.bg/page.php?5", category: "documents" },
    { url: "https://mg-babatonka.bg/e107_plugins/content/content.php?content.11", category: "studyPlans" },
    { url: "https://mg-babatonka.bg/e107_plugins/content/content.php?content.49", category: "regulations" },
    { url: "https://mg-babatonka.bg/e107_plugins/sgallery/gallery.php", category: "galleries" },
    { url: "https://mg-babatonka.edupage.org/timetable/", category: "timetable" },
  ],
});

const categoryCounts = Object.fromEntries(
  [...new Set(result.pages.map((page) => page.category).filter(Boolean))]
    .map((category) => [
      category,
      result.pages.filter((page) => page.category === category).length,
    ]),
);
const documents = result.pages.flatMap((page) => page.documents);
const galleryImages = result.pages.flatMap((page) => page.images);
const newsItems = result.pages.flatMap((page) => page.news)
  .filter((item) => item.summary);
const summary = {
  institution: institution.name,
  homepage: result.homepageUrl,
  pages: result.pages.length,
  qualityCounts: Object.fromEntries(
    [...new Set(result.pages.map((page) => page.qualityStatus))]
      .map((status) => [status, result.pages.filter((page) => page.qualityStatus === status).length]),
  ),
  categoryCounts,
  documents: documents.length,
  documentsByCategory: Object.fromEntries(
    [...new Set(documents.map((document) => document.category))]
      .map((category) => [
        category,
        documents.filter((document) => document.category === category).length,
      ]),
  ),
  documentQualityCounts: Object.fromEntries(
    [...new Set(documents.map((document) => document.qualityStatus))]
      .map((status) => [status, documents.filter((document) => document.qualityStatus === status).length]),
  ),
  checkedGalleryImages: galleryImages
    .filter((image) => image.qualityStatus === "sufficient_content").length,
  uniqueGalleryImages: new Set(galleryImages.map((image) => image.imageUrl)).size,
  newsWithSummaries: newsItems.length,
  coverage: result.coverage,
  institutionContacts: {
    address: result.address,
    phone: result.phone,
    email: result.email,
  },
  pagesDetail: result.pages.map((page) => ({
    url: page.url,
    title: page.title,
    category: page.category,
    status: page.qualityStatus,
    reason: page.qualityReason,
    textLength: page.text.length,
    textSample: page.text.slice(0, 180),
  })),
  documentIssues: documents
    .filter((document) => document.qualityStatus !== "sufficient_content")
    .slice(0, 40)
    .map((document) => ({
      url: document.url,
      title: document.title,
      category: document.category,
      status: document.qualityStatus,
      period: document.academicPeriod,
      reason: document.qualityReason,
    })),
  errors: result.errors,
};

if (process.argv.includes("--publish")) {
  if (!result.coverage.complete) {
    throw new Error(`Refusing to publish an incomplete crawl: ${JSON.stringify(result.coverage)}`);
  }
  const saved = saveScrapeResult(institution.id, result, startedAt, { retireUnseen: true });
  summary.saved = saved;
}

console.log(JSON.stringify(summary, null, 2));
if (!result.coverage.complete) process.exitCode = 2;
