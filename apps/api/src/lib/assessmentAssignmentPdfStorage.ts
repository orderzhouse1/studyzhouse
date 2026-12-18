/**
 * Assessment assignment PDF storage (provider-agnostic).
 *
 * Providers:
 * - cloudinary: private raw asset; downloads are proxied through the API using a
 *   short-lived signed URL, so students never see storage URLs.
 * - local: private disk folder (dev / UPLOAD_PROVIDER=local). In Docker this
 *   folder is ephemeral unless mounted as a volume.
 *
 * Future Cloudflare R2: add an "r2" branch to storeAssessmentAssignmentPdf,
 * describeAssessmentAssignmentPdf, openAssessmentAssignmentPdf and
 * deleteAssessmentAssignmentPdfObject using assignmentPdfKey as the object key.
 */

import { randomUUID } from "node:crypto";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import type { ReadableStream as WebReadableStream } from "node:stream/web";
import { fileURLToPath } from "node:url";

import { v2 as cloudinary } from "cloudinary";

import { AppError } from "./AppError.js";
import { ensureCloudinaryConfig } from "./fileObjectStorage.js";
import { isCloudinaryEnabled } from "./uploadConfig.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/** Max assignment PDF size: 15 MB */
export const MAX_ASSIGNMENT_PDF_BYTES = 15 * 1024 * 1024;

export const ASSESSMENT_ASSIGNMENT_FILE_MISSING = "ASSESSMENT_ASSIGNMENT_FILE_MISSING";
export const ASSESSMENT_ASSIGNMENT_FILE_MISSING_MESSAGE = "ملف الاختبار غير متوفر حالياً";

const CLOUDINARY_FOLDER = "studyhouse/assessment-assignments";
const SIGNED_URL_TTL_SECONDS = 300;
const REMOTE_FETCH_TIMEOUT_MS = 30_000;

export type AssessmentAssignmentPdfProvider = "cloudinary" | "local";

export type AssessmentAssignmentPdfMeta = {
  assignmentPdfPath: string | null;
  assignmentPdfOriginalName: string | null;
  assignmentPdfProvider?: string | null;
  assignmentPdfKey?: string | null;
  assignmentPdfUrl?: string | null;
  assignmentPdfMimeType?: string | null;
};

/** none = never uploaded; available = resolvable; missing = metadata exists but object cannot be resolved. */
export type AssessmentAssignmentPdfStatus = "none" | "available" | "missing";

export type StoredAssessmentAssignmentPdf = {
  provider: AssessmentAssignmentPdfProvider;
  key: string;
  url: string | null;
  relativePath: string | null;
  originalName: string;
  mimeType: string;
  size: number;
};

export function assignmentFileMissingError(): AppError {
  return new AppError(
    ASSESSMENT_ASSIGNMENT_FILE_MISSING,
    ASSESSMENT_ASSIGNMENT_FILE_MISSING_MESSAGE,
    404,
  );
}

export function getPrivateAssessmentAssignmentsDir(): string {
  return path.resolve(__dirname, "../../private/assessment-assignments");
}

export function resolveAssessmentPdfAbsolutePath(relativePath: string): string {
  const root = getPrivateAssessmentAssignmentsDir();
  const absolute = path.resolve(root, relativePath);
  const normalizedRoot = path.normalize(root + path.sep);
  const normalizedAbs = path.normalize(absolute);
  if (!normalizedAbs.startsWith(normalizedRoot)) {
    throw assignmentFileMissingError();
  }
  return absolute;
}

function sanitizeOriginalName(name: string | undefined): string {
  const base = (name ?? "assignment.pdf").trim() || "assignment.pdf";
  const cleaned = base.replace(/[^\w.\u0600-\u06FF\- ()]+/g, "_").slice(0, 180);
  return cleaned.toLowerCase().endsWith(".pdf") ? cleaned : `${cleaned}.pdf`;
}

function decodePdfPayload(dataUrlOrBase64: string): Buffer {
  const raw = dataUrlOrBase64.trim();
  const match = /^data:([^;]+);base64,([A-Za-z0-9+/=]+)$/i.exec(raw);
  const mime = match?.[1]?.toLowerCase();
  const b64 = match?.[2] ?? (raw.startsWith("data:") ? null : raw);
  if (!b64) {
    throw new AppError("INVALID_RESOURCE", "ملف PDF غير صالح.", 400);
  }
  if (mime && mime !== "application/pdf") {
    throw new AppError(
      "INVALID_RESOURCE",
      "يُسمح بملفات PDF فقط لاختبارات الملفات.",
      400,
    );
  }

  const buf = Buffer.from(b64, "base64");
  if (buf.length < 5 || buf.subarray(0, 5).toString("utf8") !== "%PDF-") {
    throw new AppError(
      "INVALID_RESOURCE",
      "المحتوى ليس ملف PDF صالحاً.",
      400,
    );
  }
  if (buf.length > MAX_ASSIGNMENT_PDF_BYTES) {
    throw new AppError(
      "RESOURCE_TOO_LARGE",
      "حجم ملف PDF كبير جداً (الحد 15 ميجابايت).",
      400,
    );
  }
  return buf;
}

async function saveLocal(
  assessmentId: string,
  buf: Buffer,
  originalName: string,
): Promise<StoredAssessmentAssignmentPdf> {
  const dir = path.join(getPrivateAssessmentAssignmentsDir(), assessmentId);
  await fsp.mkdir(dir, { recursive: true });
  const filename = `${randomUUID()}.pdf`;
  await fsp.writeFile(path.join(dir, filename), buf);
  const relativePath = path.posix.join(assessmentId, filename);
  return {
    provider: "local",
    key: relativePath,
    url: null,
    relativePath,
    originalName,
    mimeType: "application/pdf",
    size: buf.length,
  };
}

async function uploadCloudinary(
  assessmentId: string,
  buf: Buffer,
  originalName: string,
): Promise<StoredAssessmentAssignmentPdf> {
  ensureCloudinaryConfig();
  try {
    const result = await cloudinary.uploader.upload(
      `data:application/pdf;base64,${buf.toString("base64")}`,
      {
        resource_type: "raw",
        type: "private",
        public_id: `${CLOUDINARY_FOLDER}/${assessmentId}/${randomUUID()}.pdf`,
        overwrite: false,
      },
    );
    if (!result.public_id) {
      throw new AppError(
        "UPLOAD_FAILED",
        "تعذّر رفع ملف الاختبار إلى التخزين السحابي.",
        502,
      );
    }
    return {
      provider: "cloudinary",
      key: result.public_id,
      url: result.secure_url ?? null,
      relativePath: null,
      originalName,
      mimeType: "application/pdf",
      size: result.bytes ?? buf.length,
    };
  } catch (err) {
    if (err instanceof AppError) throw err;
    throw new AppError(
      "UPLOAD_FAILED",
      "تعذّر رفع ملف الاختبار. تحقق من إعدادات التخزين.",
      502,
      err,
    );
  }
}

/** Validates and stores a PDF with the configured provider. */
export async function storeAssessmentAssignmentPdf(input: {
  assessmentId: string;
  dataUrlOrBase64: string;
  originalFileName?: string;
}): Promise<StoredAssessmentAssignmentPdf> {
  const buf = decodePdfPayload(input.dataUrlOrBase64);
  const originalName = sanitizeOriginalName(input.originalFileName);
  if (isCloudinaryEnabled()) {
    return uploadCloudinary(input.assessmentId, buf, originalName);
  }
  return saveLocal(input.assessmentId, buf, originalName);
}

function resolvedProvider(
  meta: AssessmentAssignmentPdfMeta,
): AssessmentAssignmentPdfProvider | "legacy-url" | null {
  const provider = meta.assignmentPdfProvider?.trim().toLowerCase();
  if (provider === "cloudinary" && meta.assignmentPdfKey) return "cloudinary";
  if (provider === "local" && (meta.assignmentPdfKey || meta.assignmentPdfPath)) {
    return "local";
  }
  if (!provider && meta.assignmentPdfPath) return "local";
  if (meta.assignmentPdfUrl && isAllowedLegacyUrl(meta.assignmentPdfUrl)) {
    return "legacy-url";
  }
  return null;
}

function localRelativePath(meta: AssessmentAssignmentPdfMeta): string | null {
  return meta.assignmentPdfPath ?? meta.assignmentPdfKey ?? null;
}

function isAllowedLegacyUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return (
      parsed.protocol === "https:" &&
      (parsed.hostname === "res.cloudinary.com" ||
        parsed.hostname.endsWith(".cloudinary.com"))
    );
  } catch {
    return false;
  }
}

function hasAnyMetadata(meta: AssessmentAssignmentPdfMeta): boolean {
  return Boolean(
    meta.assignmentPdfPath ||
      meta.assignmentPdfKey ||
      meta.assignmentPdfUrl ||
      meta.assignmentPdfOriginalName,
  );
}

/**
 * Cheap availability check used by list/detail endpoints.
 * Cloudinary objects are trusted from metadata (no network call); local files are checked on disk.
 */
export function describeAssessmentAssignmentPdf(
  meta: AssessmentAssignmentPdfMeta,
): AssessmentAssignmentPdfStatus {
  const provider = resolvedProvider(meta);
  if (provider === "cloudinary" || provider === "legacy-url") return "available";
  if (provider === "local") {
    const rel = localRelativePath(meta);
    if (!rel) return "missing";
    try {
      return fs.existsSync(resolveAssessmentPdfAbsolutePath(rel))
        ? "available"
        : "missing";
    } catch {
      return "missing";
    }
  }
  return hasAnyMetadata(meta) ? "missing" : "none";
}

export type OpenedAssessmentAssignmentPdf = {
  stream: Readable;
  size: number | null;
};

async function fetchRemote(url: string): Promise<OpenedAssessmentAssignmentPdf> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REMOTE_FETCH_TIMEOUT_MS);
  let response: Response;
  try {
    response = await fetch(url, { signal: controller.signal });
  } catch {
    throw assignmentFileMissingError();
  } finally {
    clearTimeout(timer);
  }
  if (!response.ok || !response.body) {
    throw assignmentFileMissingError();
  }
  const length = Number(response.headers.get("content-length"));
  return {
    stream: Readable.fromWeb(response.body as unknown as WebReadableStream),
    size: Number.isFinite(length) && length > 0 ? length : null,
  };
}

export function cloudinaryPrivateDownloadUrl(publicId: string): string {
  ensureCloudinaryConfig();
  return cloudinary.utils.private_download_url(publicId, "", {
    resource_type: "raw",
    type: "private",
    expires_at: Math.floor(Date.now() / 1000) + SIGNED_URL_TTL_SECONDS,
  });
}

/**
 * Opens the PDF for streaming. Throws ASSESSMENT_ASSIGNMENT_FILE_MISSING (404)
 * when metadata is incomplete or the object cannot be resolved.
 */
export async function openAssessmentAssignmentPdf(
  meta: AssessmentAssignmentPdfMeta,
): Promise<OpenedAssessmentAssignmentPdf> {
  const provider = resolvedProvider(meta);
  if (provider === "cloudinary") {
    return fetchRemote(cloudinaryPrivateDownloadUrl(meta.assignmentPdfKey!));
  }
  if (provider === "legacy-url") {
    return fetchRemote(meta.assignmentPdfUrl!);
  }
  if (provider === "local") {
    const rel = localRelativePath(meta);
    if (!rel) throw assignmentFileMissingError();
    const absolutePath = resolveAssessmentPdfAbsolutePath(rel);
    let size: number;
    try {
      const stat = await fsp.stat(absolutePath);
      if (!stat.isFile()) throw new Error("not a file");
      size = stat.size;
    } catch {
      throw assignmentFileMissingError();
    }
    return { stream: fs.createReadStream(absolutePath), size };
  }
  throw assignmentFileMissingError();
}

/** Best-effort removal of a replaced object. Never throws. */
export async function deleteAssessmentAssignmentPdfObject(
  meta: AssessmentAssignmentPdfMeta,
): Promise<void> {
  try {
    const provider = resolvedProvider(meta);
    if (provider === "cloudinary") {
      ensureCloudinaryConfig();
      await cloudinary.uploader.destroy(meta.assignmentPdfKey!, {
        resource_type: "raw",
        type: "private",
        invalidate: true,
      });
      return;
    }
    if (provider === "local") {
      const rel = localRelativePath(meta);
      if (!rel) return;
      const abs = resolveAssessmentPdfAbsolutePath(rel);
      if (fs.existsSync(abs)) await fsp.unlink(abs);
    }
  } catch {
    // best-effort cleanup
  }
}
