import ExcelJS from "exceljs";
import mammoth from "mammoth";
import { load } from "cheerio";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import WordExtractor from "word-extractor";
import { stripRtf } from "rtf-to-text";

export interface PdfExtraction {
  text: string;
  pageCount: number;
  method: "pdfjs-text";
  error: string | null;
}

export interface DocumentExtraction {
  text: string;
  method:
    | "pdfjs-text"
    | "mammoth-docx"
    | "word-extractor-doc"
    | "rtf-to-text"
    | "exceljs-xlsx"
    | "unsupported-format";
  error: string | null;
}

function normalizedText(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

export async function extractPdfText(data: Uint8Array): Promise<PdfExtraction> {
  if (data.length < 5 || new TextDecoder().decode(data.subarray(0, 5)) !== "%PDF-") {
    return {
      text: "",
      pageCount: 0,
      method: "pdfjs-text",
      error: "The downloaded file does not have a PDF signature.",
    };
  }

  let document: Awaited<ReturnType<typeof getDocument>["promise"]> | undefined;
  const task = getDocument({
    data,
    useSystemFonts: true,
    verbosity: 0,
  });
  try {
    document = await task.promise;
    const pages: string[] = [];

    for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber++) {
      const page = await document.getPage(pageNumber);
      const content = await page.getTextContent();
      const lines = new Map<number, string[]>();
      for (const item of content.items) {
        if (!("str" in item) || !("transform" in item) || !item.str.trim()) continue;
        const y = Math.round(item.transform[5]);
        const line = lines.get(y) ?? [];
        line.push(item.str.trim());
        lines.set(y, line);
      }
      pages.push(
        [...lines.entries()]
          .sort(([a], [b]) => b - a)
          .map(([, words]) => words.join(" "))
          .join("\n"),
      );
      page.cleanup();
    }

    const text = pages.join("\n\n").trim();
    return {
      text,
      pageCount: document.numPages,
      method: "pdfjs-text",
      error: text ? null : "No selectable text found; OCR is not installed.",
    };
  } catch (error) {
    return {
      text: "",
      pageCount: document?.numPages ?? 0,
      method: "pdfjs-text",
      error: error instanceof Error ? error.message : "PDF extraction failed.",
    };
  } finally {
    await task.destroy();
  }
}

async function extractDocxText(data: Uint8Array): Promise<DocumentExtraction> {
  const { value: html } = await mammoth.convertToHtml({ buffer: Buffer.from(data) });
  const $ = load(html);
  const lines: string[] = [];
  $("h1, h2, h3, h4, h5, h6, p, li, tr").each((_, element) => {
    const item = $(element);
    const tag = element.tagName.toLowerCase();
    if (item.closest("tr").length && tag !== "tr") return;
    if (tag === "li" && item.find("li, p").length) return;
    const text = tag === "tr"
      ? item.find("th, td").toArray().map((cell) => normalizedText($(cell).text())).filter(Boolean).join(" | ")
      : normalizedText(item.text());
    if (text) lines.push(["h1", "h2", "h3", "h4", "h5", "h6"].includes(tag) ? `## ${text}` : text);
  });
  const text = lines.join("\n").slice(0, 500_000);
  return {
    text,
    method: "mammoth-docx",
    error: text ? null : "DOCX contains no readable text.",
  };
}

async function extractDocText(data: Uint8Array): Promise<DocumentExtraction> {
  const document = await new WordExtractor().extract(Buffer.from(data));
  const text = document.getBody().trim().slice(0, 500_000);
  return {
    text,
    method: "word-extractor-doc",
    error: text ? null : "DOC contains no readable text.",
  };
}

function extractRtfText(data: Uint8Array): DocumentExtraction {
  let rtf = Buffer.from(data).toString("latin1");
  if (!/^\s*\{\\rtf/i.test(rtf)) {
    return {
      text: "",
      method: "rtf-to-text",
      error: "The downloaded file does not have an RTF signature.",
    };
  }
  const fontCharset = Number(rtf.match(/\\fcharset(\d+)/i)?.[1]);
  const charsetCodePages: Record<number, number> = {
    161: 1253,
    162: 1254,
    163: 1258,
    177: 1255,
    178: 1256,
    186: 1257,
    204: 1251,
    238: 1250,
  };
  const codePage = charsetCodePages[fontCharset] ??
    Number(rtf.match(/\\ansicpg(\d+)/i)?.[1] ?? 1252);
  let decoder: TextDecoder;
  try {
    decoder = new TextDecoder(`windows-${codePage}`);
  } catch {
    return {
      text: "",
      method: "rtf-to-text",
      error: `RTF code page ${codePage} is not supported.`,
    };
  }
  rtf = rtf.replace(/\\'([0-9a-f]{2})/gi, (_, hex: string) =>
    decoder.decode(Uint8Array.of(Number.parseInt(hex, 16))),
  );
  const text = stripRtf(rtf).trim().slice(0, 500_000);
  return {
    text,
    method: "rtf-to-text",
    error: text ? null : "RTF contains no readable text.",
  };
}

function cellText(value: ExcelJS.CellValue): string {
  if (value === null || value === undefined) return "";
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  if (typeof value !== "object") return String(value);
  if ("text" in value && typeof value.text === "string") return value.text;
  if ("richText" in value && Array.isArray(value.richText)) {
    return value.richText.map((item) => item.text).join("");
  }
  if ("result" in value) return cellText(value.result);
  return "";
}

async function extractXlsxText(data: Uint8Array): Promise<DocumentExtraction> {
  const workbook = new ExcelJS.Workbook();
  const arrayBuffer = new ArrayBuffer(data.byteLength);
  new Uint8Array(arrayBuffer).set(data);
  await workbook.xlsx.load(arrayBuffer);
  const lines: string[] = [];
  for (const sheet of workbook.worksheets) {
    lines.push(`## ${sheet.name}`);
    sheet.eachRow({ includeEmpty: false }, (row, rowNumber) => {
      if (rowNumber > 5000) return;
      const cells: string[] = [];
      row.eachCell({ includeEmpty: true }, (cell) => cells.push(cellText(cell.value)));
      if (cells.some(Boolean)) lines.push(cells.join(" | "));
    });
  }
  const text = lines.join("\n").slice(0, 500_000);
  return {
    text,
    method: "exceljs-xlsx",
    error: text ? null : "XLSX contains no readable cell values.",
  };
}

export async function extractDocumentText(
  data: Uint8Array,
  extension: string,
): Promise<DocumentExtraction> {
  switch (extension.toLowerCase()) {
    case "pdf": {
      const extraction = await extractPdfText(data);
      return { text: extraction.text, method: extraction.method, error: extraction.error };
    }
    case "docx":
      return extractDocxText(data);
    case "doc":
      return extractDocText(data);
    case "rtf":
      return extractRtfText(data);
    case "xlsx":
      return extractXlsxText(data);
    default:
      return {
        text: "",
        method: "unsupported-format",
        error: `Extraction for .${extension || "unknown"} documents is not supported.`,
      };
  }
}
