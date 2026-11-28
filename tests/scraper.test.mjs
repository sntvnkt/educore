import test from "node:test";
import assert from "node:assert/strict";
import {
  assessContentQuality,
  classifyContent,
  extractAcademicPeriod,
  extractGalleryImages,
  extractStructuredContent,
  isSharePointUtilityUrl,
  temporalStatusForPeriod,
} from "../lib/scraper.ts";
import { extractDocumentText, extractPdfText } from "../lib/document-extraction.ts";
import ExcelJS from "exceljs";
import { load } from "cheerio";

test("extracts body structure and removes repeated navigation", () => {
  const { originalText, cleanedText } = extractStructuredContent(`
    <header><nav>Начало Новини За нас</nav></header>
    <main>
      <h1>Седмично разписание</h1>
      <nav class="sidebar">Начало Новини За нас</nav>
      <h2>Понеделник</h2>
      <p>8:00 Математика, кабинет 12</p>
      <table><tr><th>Час</th><th>Предмет</th></tr><tr><td>9:00</td><td>Физика</td></tr></table>
      <footer>Контакти Политика за поверителност</footer>
    </main>
  `, "Седмично разписание");

  assert.match(originalText, /Начало Новини За нас/);
  assert.doesNotMatch(cleanedText, /Начало Новини За нас|Политика за поверителност/);
  assert.match(cleanedText, /## Понеделник/);
  assert.match(cleanedText, /8:00 Математика, кабинет 12/);
  assert.match(cleanedText, /9:00 \| Физика/);
});

test("rejects a page that contains only a heading", () => {
  const content = extractStructuredContent(
    "<main><h1>Свободни места</h1><p>Свободни места</p></main>",
    "Свободни места",
  );
  assert.equal(content.cleanedText, "");
  assert.equal(
    assessContentQuality("Свободни места", "Свободни места", "places").status,
    "insufficient_content",
  );
});

test("does not keep the page title as a content heading", () => {
  const { cleanedText } = extractStructuredContent(`
    <main>
      <h1>Педагогически персонал</h1>
      <h2>Педагогически персонал</h2>
      <h2>Ръководство</h2>
      <p>Иван Иванов — директор</p>
    </main>
  `, "Педагогически персонал");
  assert.doesNotMatch(cleanedText, /Педагогически персонал/);
  assert.match(cleanedText, /## Ръководство/);
});

test("does not publish a page made only of document titles and download prompts", () => {
  const { cleanedText } = extractStructuredContent(`
    <main>
      <h2>Учебни планове</h2>
      <p><a href="/plan-5.pdf">Училищен учебен план за V клас</a></p>
      <p>За да го видите натиснете тук.</p>
    </main>
  `);
  assert.equal(assessContentQuality(cleanedText, "Учебни планове", "studyPlans").status, "insufficient_content");
});

test("collects only same-site images embedded in official gallery content", () => {
  const $ = load(`
    <div id="content">
      <img src="/gallery/photo.php?id=4" alt="Училищен концерт">
      <img src="https://other.example/photo.jpg" alt="Чужд сайт">
    </div>
  `);
  const images = extractGalleryImages($, "https://school.example/gallery", "galleries");
  assert.equal(images.length, 1);
  assert.equal(images[0].caption, "Училищен концерт");
  assert.equal(images[0].qualityStatus, "needs_review");
  assert.equal(extractGalleryImages($, "https://school.example/gallery", "news").length, 0);
});

test("does not crawl SharePoint authentication and utility links", () => {
  assert.equal(isSharePointUtilityUrl(new URL(
    "https://www.uni-ruse.bg/events/80/_layouts/15/Authenticate.aspx?Source=%2Fevents%2F80",
  )), true);
  assert.equal(isSharePointUtilityUrl(new URL(
    "https://www.uni-ruse.bg/news/_layouts/15/CopyUtil.aspx?ItemId=4",
  )), true);
  assert.equal(isSharePointUtilityUrl(new URL(
    "https://www.uni-ruse.bg/news/2026/ergotherapy",
  )), false);
});

test("extracts short body text separated by line breaks", () => {
  const content = extractStructuredContent(`
    <main>
      <article>
        <h2>Свободни места и изпити</h2>
        <div class="cpage_body">
          <h2>Информация за свободните места в паралелките</h2>
          <br>Свободни места за учебната 2026-2027 година:
          <br>- 11.A клас, профил МАТЕМАТИЧЕСКИ - 2 места
        </div>
      </article>
    </main>
  `);
  assert.match(content.cleanedText, /11\.A клас, профил МАТЕМАТИЧЕСКИ - 2 места/);
  assert.equal(classifyContent(content.cleanedText, "places"), "admissions");
});

test("flags junk and repeated content but preserves short contact records", () => {
  assert.equal(assessContentQuality("мък", "", null).status, "insufficient_content");
  assert.equal(
    assessContentQuality("текст текст текст текст", "", null).status,
    "insufficient_content",
  );
  assert.equal(assessContentQuality("Телефон: 082 123 456", "", "contact").status, "sufficient_content");
  assert.equal(
    assessContentQuality("Съдържание от друга страница", "", "overview", true).status,
    "duplicate",
  );
});

test("classifies from body evidence rather than a menu heading", () => {
  assert.equal(classifyContent("Свободни места", "places"), null);
  assert.equal(
    classifyContent("Свободни места за учители: обявен е конкурс за една свободна позиция. Кандидатите подават документи до 20.09.2026 г.", "places"),
    "jobVacancies",
  );
  assert.equal(
    classifyContent("Понеделник | 08:00 | Математика\nВторник | 09:00 | Физика", "timetable"),
    "timetable",
  );
  assert.notEqual(classifyContent("Общ преглед на училището и нашата история.", "timetable"), "timetable");
});

test("does not map news listings or page headings to unrelated categories", () => {
  const newsListing = "Новини - Категории. Съобщение. Учениците участваха в инициатива на училището. 27 ноември 2026. " +
    "Публикуван е подробен отчет за събитието и резултатите от проведената среща.";
  assert.equal(classifyContent(newsListing, "places"), "news");
  assert.equal(classifyContent(newsListing, "extracurricular"), "news");
  assert.equal(classifyContent("Свободни места и изпити. Информация за свободните места в паралелките. Брой снимки: 57.", "places"), null);
  assert.notEqual(classifyContent(
    "Прием след четвърти клас. Педагогическият съвет утвърди план-прием за 2026/2027 учебната година.",
    "teachers",
  ), "teachers");
  assert.equal(classifyContent(
    "Педагогически персонал\nИван Иванов — учител\nМария Петрова — учител",
    "teachers",
  ), "teachers");
  assert.equal(classifyContent(
    "Държавен прием за учебната 2026/2027 година. Училище | Профил/професия | Брой паралелки | Записани ученици.",
    "regulations",
  ), "places");
  assert.equal(classifyContent(
    "Прием на бакалаври за 2026/2027 година. Кандидатите подават документите си до 15.07.2026 г.",
    "admissions",
  ), "admissions");
  assert.equal(classifyContent(
    "График за консултации. Приемно време: Иван Иванов, понеделник 12:00.",
    "consultations",
  ), "consultations");
  assert.equal(classifyContent(
    "Обявен конкурс за заемане на свободна длъжност преподавател. Изискванията и срокът за кандидатстване са публикувани през 2026 г.",
    "jobVacancies",
  ), "jobVacancies");
  assert.equal(classifyContent(
    "Записани ученици\n№ Община Училище Профил/професия Брой паралелки\n1 Русе Средно училище Математика профилирана 1 25\n2 Русе Гимназия Софтуерни науки профилирана 2 50\n3 Русе Училище Природни науки профилирана 1 25\n4 Русе Гимназия Математика профилирана 1 25\n5 Русе Училище Химия профилирана 1 24",
    "regulations",
  ), "places");
  assert.equal(classifyContent("Новина за учебници и автори, публикувана през 2026 г. " +
    "Разказ за участието на ученици в конкурс. Публикацията описва получените отличия и подготовката на участниците.", "textbooks"), "news");
});

test("extracts academic year and distinguishes historical, current, and upcoming periods", () => {
  const currentStart = new Date().getFullYear() - (new Date().getMonth() < 8 ? 1 : 0);
  const currentPeriod = `${currentStart}/${currentStart + 1}`;
  assert.equal(extractAcademicPeriod(`Учебна година ${currentStart}-${currentStart + 1}`), currentPeriod);
  assert.equal(temporalStatusForPeriod(currentPeriod), "current");
  assert.equal(temporalStatusForPeriod(`${currentStart - 1}/${currentStart}`), "historical");
  assert.equal(temporalStatusForPeriod(`${currentStart + 1}/${currentStart + 2}`), "upcoming");
  assert.equal(temporalStatusForPeriod(null), "undated");
});

function createPdf(text) {
  const stream = `BT /F1 14 Tf 50 700 Td (${text}) Tj ET`;
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>",
    `<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let pdf = "%PDF-1.4\n";
  const offsets = [0];
  for (let index = 0; index < objects.length; index++) {
    offsets.push(Buffer.byteLength(pdf));
    pdf += `${index + 1} 0 obj\n${objects[index]}\nendobj\n`;
  }
  const xrefOffset = Buffer.byteLength(pdf);
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets.slice(1)) pdf += `${String(offset).padStart(10, "0")} 00000 n \n`;
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`;
  return new Uint8Array(Buffer.from(pdf));
}

test("extracts selectable PDF text and reports image-only PDFs", async () => {
  const result = await extractPdfText(createPdf("Official timetable Monday 08:00 Tuesday 09:00"));
  assert.match(result.text, /Official timetable/);
  assert.equal(result.pageCount, 1);
  assert.equal(result.error, null);

  const imageOnly = await extractPdfText(createPdf(""));
  assert.equal(imageOnly.text, "");
  assert.match(imageOnly.error, /OCR is not installed/);
});

test("extracts XLSX worksheets as structured rows", async () => {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("Учебен план");
  sheet.addRow(["Клас", "Предмет", "Часове"]);
  sheet.addRow(["VIII", "Математика", 5]);
  const bytes = await workbook.xlsx.writeBuffer();
  const extraction = await extractDocumentText(new Uint8Array(bytes), "xlsx");
  assert.equal(extraction.error, null);
  assert.match(extraction.text, /## Учебен план/);
  assert.match(extraction.text, /VIII \| Математика \| 5/);
});

test("extracts Bulgarian RTF text using the document font charset", async () => {
  const rtf = String.raw`{\rtf1\ansi\ansicpg1252{\fonttbl{\f0\fcharset204 Arial;}}\f0 \'cf\'f0\'e8\'ec\'e5\'f0\par \'e4\'ee\'ea\'f3\'ec\'e5\'ed\'f2}`;
  const extraction = await extractDocumentText(new Uint8Array(Buffer.from(rtf, "latin1")), "rtf");
  assert.equal(extraction.error, null);
  assert.match(extraction.text, /Пример/);
  assert.match(extraction.text, /документ/);
});
