import { createHash } from "node:crypto";

import { AppError } from "./AppError.js";

export type SupportedDocFormat = "pdf" | "docx" | "txt";

export type ParsedUpload = {
  buffer: Buffer;
  format: SupportedDocFormat;
  mimeType: string;
  sha256: string;
};

const MIME_BY_FORMAT: Record<SupportedDocFormat, string> = {
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  txt: "text/plain",
};

/** Minimum readable characters for a submission to be gradable. */
export const MIN_READABLE_CHARS = 40;
/** Text sent to the model is bounded to control cost. */
export const MAX_EXTRACTED_CHARS = 60_000;

export function sha256Hex(buf: Buffer | string): string {
  return createHash("sha256").update(buf).digest("hex");
}

/**
 * Decode a base64 data URL and verify the real file type by magic bytes,
 * never trusting the declared MIME or extension alone.
 */
export function parseDocumentDataUrl(
  dataUrl: string,
  fileName: string,
  allowed: readonly string[],
  maxBytes: number,
): ParsedUpload {
  const m = /^data:([^;,]*)(;base64)?,(.*)$/s.exec(dataUrl);
  if (!m || !m[2]) throw new AppError("INVALID_FILE", "صيغة الملف المرفوع غير صالحة.", 400);
  const buffer = Buffer.from(m[3], "base64");
  if (buffer.length === 0) throw new AppError("EMPTY_FILE", "الملف فارغ.", 400);
  if (buffer.length > maxBytes) {
    throw new AppError("FILE_TOO_LARGE", `حجم الملف يتجاوز الحد المسموح (${Math.round(maxBytes / 1024 / 1024)} ميغابايت).`, 400);
  }
  const ext = fileName.toLowerCase().split(".").pop() ?? "";
  const format = detectFormat(buffer, ext);
  if (!format) throw new AppError("UNSUPPORTED_FILE", "نوع الملف غير مدعوم. الصيغ المسموحة: PDF أو DOCX أو TXT.", 400);
  if (!allowed.includes(format)) {
    throw new AppError("UNSUPPORTED_FILE", `هذه المهمة تقبل الصيغ التالية فقط: ${allowed.join(", ").toUpperCase()}.`, 400);
  }
  return { buffer, format, mimeType: MIME_BY_FORMAT[format], sha256: sha256Hex(buffer) };
}

function detectFormat(buf: Buffer, ext: string): SupportedDocFormat | null {
  if (buf.subarray(0, 5).toString("latin1") === "%PDF-") return "pdf";
  // DOCX is a ZIP (PK\x03\x04) containing word/document.xml; reject macro-enabled (.docm) and other zips.
  if (buf[0] === 0x50 && buf[1] === 0x4b && buf[2] === 0x03 && buf[3] === 0x04) {
    const head = buf.subarray(0, Math.min(buf.length, 64 * 1024)).toString("latin1");
    if (ext !== "docx") return null;
    if (head.includes("vbaProject.bin")) return null;
    const zip = inspectZip(buf);
    if (!zip || !zip.names.has("word/document.xml") || [...zip.names].some((n) => /vbaProject\.bin$|\.bin$/i.test(n) && /vba/i.test(n))) return null;
    if (zip.entries > MAX_ZIP_ENTRIES || zip.uncompressed > MAX_ZIP_UNCOMPRESSED || zip.uncompressed > buf.length * MAX_ZIP_RATIO) {
      throw new AppError("FILE_TOO_COMPLEX", "الملف معقّد أو مضغوط بشكل غير طبيعي ولا يمكن معالجته. احفظه من جديد كملف DOCX عادي.", 400);
    }
    return "docx";
  }
  if (ext === "txt" && looksLikeUtf8Text(buf)) return "txt";
  return null;
}

export const MAX_ZIP_ENTRIES = 2_000;
export const MAX_ZIP_UNCOMPRESSED = 60 * 1024 * 1024;
export const MAX_ZIP_RATIO = 120;
export const MAX_PDF_PAGES = 150;
export const EXTRACTION_TIMEOUT_MS = 20_000;

/**
 * Reads the ZIP central directory (without decompressing anything) to bound the work a
 * DOCX parser would do: entry count and declared uncompressed size (zip-bomb guard).
 */
export function inspectZip(buf: Buffer): { entries: number; uncompressed: number; names: Set<string> } | null {
  const min = Math.max(0, buf.length - 65_557);
  let eocd = -1;
  for (let i = buf.length - 22; i >= min; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) return null;
  const count = buf.readUInt16LE(eocd + 10);
  let off = buf.readUInt32LE(eocd + 16);
  let uncompressed = 0;
  const names = new Set<string>();
  for (let n = 0; n < count; n++) {
    if (off + 46 > buf.length || buf.readUInt32LE(off) !== 0x02014b50) return null;
    const size = buf.readUInt32LE(off + 24);
    const nameLen = buf.readUInt16LE(off + 28);
    const extraLen = buf.readUInt16LE(off + 30);
    const commentLen = buf.readUInt16LE(off + 32);
    if (size === 0xffffffff) return { entries: count, uncompressed: Number.MAX_SAFE_INTEGER, names }; // zip64: refuse
    uncompressed += size;
    names.add(buf.subarray(off + 46, off + 46 + nameLen).toString("utf8"));
    off += 46 + nameLen + extraLen + commentLen;
  }
  return { entries: count, uncompressed, names };
}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new AppError("EXTRACTION_TIMEOUT", "استغرقت قراءة الملف وقتاً طويلاً. ارفع نسخة أبسط من الملف.", 400)), ms);
    p.then((v) => { clearTimeout(t); resolve(v); }, (e) => { clearTimeout(t); reject(e); });
  });
}

function looksLikeUtf8Text(buf: Buffer): boolean {
  const sample = buf.subarray(0, Math.min(buf.length, 8192));
  if (sample.includes(0)) return false;
  const text = sample.toString("utf8");
  const bad = (text.match(/\uFFFD/g) ?? []).length;
  return bad / Math.max(1, text.length) < 0.02;
}

export type ExtractionResult = {
  text: string;
  /** True when the PDF has pages but almost no extractable text (likely scanned). */
  likelyScanned: boolean;
  truncated: boolean;
};

/** Extract plain text. Never executes macros or embedded scripts (pure parsers only). */
export async function extractDocumentText(doc: { buffer: Buffer; format: SupportedDocFormat }): Promise<ExtractionResult> {
  let text = "";
  let pages = 0;
  try {
    await withTimeout((async () => {
    if (doc.format === "txt") {
      text = doc.buffer.toString("utf8");
    } else if (doc.format === "docx") {
      const mammoth = await import("mammoth");
      const r = await mammoth.extractRawText({ buffer: doc.buffer });
      text = r.value;
    } else {
      const { getDocumentProxy, extractText } = await import("unpdf");
      const pdf = await getDocumentProxy(new Uint8Array(doc.buffer), { isEvalSupported: false, disableFontFace: true } as never);
      pages = pdf.numPages;
      if (pages > MAX_PDF_PAGES) {
        throw new AppError("FILE_TOO_COMPLEX", `عدد صفحات الملف يتجاوز الحد المسموح (${MAX_PDF_PAGES} صفحة).`, 400);
      }
      const r = await extractText(pdf, { mergePages: true });
      text = Array.isArray(r.text) ? r.text.join("\n") : r.text;
    }
    })(), EXTRACTION_TIMEOUT_MS);
  } catch (e) {
    if (e instanceof AppError) throw e;
    const msg = e instanceof Error ? e.message : String(e);
    if (/password/i.test(msg)) {
      throw new AppError("PROTECTED_FILE", "الملف محمي بكلمة مرور ولا يمكن قراءته. ارفع نسخة غير محمية.", 400);
    }
    throw new AppError("CORRUPTED_FILE", "تعذّرت قراءة الملف. تأكد أنه غير تالف ثم أعد رفعه.", 400);
  }
  text = text.replace(/\r\n/g, "\n").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  const readable = text.replace(/\s+/g, "").length;
  const likelyScanned = doc.format === "pdf" && pages > 0 && readable < MIN_READABLE_CHARS * pages * 0.25;
  const truncated = text.length > MAX_EXTRACTED_CHARS;
  return { text: truncated ? text.slice(0, MAX_EXTRACTED_CHARS) : text, likelyScanned, truncated };
}

export function readableCharCount(text: string): number {
  return text.replace(/\s+/g, "").length;
}
