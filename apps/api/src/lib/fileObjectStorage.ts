/**
 * Provider-agnostic file object storage for assessment submissions.
 *
 * Current providers:
 * - cloudinary (preferred when CLOUDINARY_* env is set and UPLOAD_PROVIDER !== local)
 * - local disk under uploads/assessment-submissions
 *
 * Future Cloudflare R2 migration notes:
 * 1. Add provider "r2" implementing the same StoredFileObject shape.
 * 2. Keep fileKey as the object key (publicId / R2 key) and fileUrl as the
 *    CDN/public URL or authenticated download path.
 * 3. Do not hardcode Cloudinary URLs in business services — always go through
 *    storeAssessmentSubmissionFile / resolveStoredFileAbsolutePath.
 * 4. Existing rows store submissionFileProvider / aiEvaluationFileProvider so
 *    readers can branch per object without a big-bang rewrite.
 */

import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";

import { v2 as cloudinary } from "cloudinary";

import { loadEnv } from "../config/env.js";
import { AppError } from "./AppError.js";
import { isCloudinaryEnabled } from "./uploadConfig.js";

export const ASSESSMENT_SUBMISSION_MAX_BYTES = 20 * 1024 * 1024;

const FOLDER = "studyhouse/assessment-submissions";

const MIME_TO_EXT: Record<string, string> = {
  "application/pdf": "pdf",
  "application/msword": "doc",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document":
    "docx",
  "text/plain": "txt",
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/jpg": "jpg",
};

export type FileObjectProvider = "cloudinary" | "local";

export type StoredFileObject = {
  fileUrl: string;
  fileKey: string;
  provider: FileObjectProvider;
  originalFileName: string;
  mimeType: string;
  fileSize: number;
};

let cloudinaryConfigured = false;

export function ensureCloudinaryConfig(): void {
  if (cloudinaryConfigured) return;
  const env = loadEnv();
  cloudinary.config({
    cloud_name: env.CLOUDINARY_CLOUD_NAME!,
    api_key: env.CLOUDINARY_API_KEY!,
    api_secret: env.CLOUDINARY_API_SECRET!,
    secure: true,
  });
  cloudinaryConfigured = true;
}

export function getAssessmentSubmissionsDir(): string {
  return path.join(process.cwd(), "uploads", "assessment-submissions");
}

export function isAllowedAssessmentSubmissionMime(mime: string): boolean {
  return Boolean(MIME_TO_EXT[mime.toLowerCase()]);
}

function sanitizeFileName(name: string | undefined, ext: string): string {
  const base = (name ?? `file.${ext}`).trim().slice(0, 180);
  const cleaned = base.replace(/[^\w.\-\u0600-\u06FF ]+/g, "_") || `file.${ext}`;
  if (cleaned.toLowerCase().endsWith(`.${ext}`)) return cleaned;
  return `${cleaned}.${ext}`;
}

function parseDataUrl(dataUrl: string): { mime: string; buf: Buffer } {
  const match = /^data:([^;]+);base64,([A-Za-z0-9+/=]+)$/i.exec(dataUrl.trim());
  if (!match) {
    throw new AppError("INVALID_FILE", "الملف غير صالح.", 400);
  }
  const mime = match[1]!.toLowerCase();
  if (!isAllowedAssessmentSubmissionMime(mime)) {
    throw new AppError(
      "INVALID_FILE_TYPE",
      "نوع الملف غير مدعوم. استخدم PDF أو DOC أو DOCX أو TXT أو PNG أو JPG.",
      400,
    );
  }
  const buf = Buffer.from(match[2]!, "base64");
  if (buf.length > ASSESSMENT_SUBMISSION_MAX_BYTES) {
    throw new AppError(
      "FILE_TOO_LARGE",
      "حجم الملف كبير جداً (الحد 20 ميجابايت).",
      400,
    );
  }
  if (buf.length === 0) {
    throw new AppError("INVALID_FILE", "الملف فارغ.", 400);
  }
  return { mime, buf };
}

async function uploadToCloudinary(
  dataUrl: string,
  originalFileName: string,
  mime: string,
): Promise<StoredFileObject> {
  ensureCloudinaryConfig();
  const ext = MIME_TO_EXT[mime]!;
  const safeName = sanitizeFileName(originalFileName, ext);

  try {
    const result = await cloudinary.uploader.upload(dataUrl.trim(), {
      folder: FOLDER,
      resource_type: "auto",
      overwrite: false,
      unique_filename: true,
      use_filename: true,
      filename_override: safeName.replace(/\.[^.]+$/, ""),
    });

    if (!result.secure_url || !result.public_id) {
      throw new AppError(
        "UPLOAD_FAILED",
        "تعذّر رفع الملف إلى التخزين السحابي.",
        502,
      );
    }

    return {
      fileUrl: result.secure_url,
      fileKey: result.public_id,
      provider: "cloudinary",
      originalFileName: safeName,
      mimeType: mime,
      fileSize: result.bytes ?? Buffer.byteLength(dataUrl),
    };
  } catch (err) {
    if (err instanceof AppError) throw err;
    throw new AppError(
      "UPLOAD_FAILED",
      "تعذّر رفع الملف. تحقق من إعدادات التخزين.",
      502,
      err,
    );
  }
}

async function saveLocal(
  buf: Buffer,
  originalFileName: string,
  mime: string,
): Promise<StoredFileObject> {
  const ext = MIME_TO_EXT[mime]!;
  const safeName = sanitizeFileName(originalFileName, ext);
  const dir = getAssessmentSubmissionsDir();
  await fs.mkdir(dir, { recursive: true });
  const key = `${randomUUID()}.${ext}`;
  await fs.writeFile(path.join(dir, key), buf);
  return {
    fileUrl: `/api/v1/uploads/assessment-submissions/${key}`,
    fileKey: key,
    provider: "local",
    originalFileName: safeName,
    mimeType: mime,
    fileSize: buf.length,
  };
}

/**
 * Store one assessment submission attachment (answer or AI evaluation file).
 */
export async function storeAssessmentSubmissionFile(input: {
  dataUrl: string;
  originalFileName?: string;
}): Promise<StoredFileObject> {
  const { mime, buf } = parseDataUrl(input.dataUrl);
  const name = input.originalFileName ?? `file.${MIME_TO_EXT[mime]}`;

  if (isCloudinaryEnabled()) {
    return uploadToCloudinary(input.dataUrl, name, mime);
  }
  return saveLocal(buf, name, mime);
}

const REMOTE_FETCH_TIMEOUT_MS = 30_000;

/**
 * Reads a stored Cloudinary object through a short-lived signed URL. The plain
 * delivery URL must not reach clients: it is public, and Cloudinary blocks it
 * for PDFs.
 */
export async function fetchCloudinarySubmissionFile(
  fileUrl: string,
  fileKey: string,
): Promise<Buffer> {
  ensureCloudinaryConfig();
  const pathname = new URL(fileUrl).pathname;
  const resourceType = pathname.split("/")[2] ?? "raw";
  const format =
    resourceType === "raw" ? "" : path.extname(pathname).slice(1);
  const signed = cloudinary.utils.private_download_url(fileKey, format, {
    resource_type: resourceType,
    type: "upload",
    expires_at: Math.floor(Date.now() / 1000) + 60,
  });
  const response = await fetch(signed, {
    signal: AbortSignal.timeout(REMOTE_FETCH_TIMEOUT_MS),
  }).catch(() => null);
  if (!response?.ok) {
    throw new AppError("NOT_FOUND", "الملف غير متوفر حالياً.", 404);
  }
  return Buffer.from(await response.arrayBuffer());
}

export function resolveLocalAssessmentSubmissionPath(
  fileKey: string,
): string {
  const safe = path.basename(fileKey);
  return path.join(getAssessmentSubmissionsDir(), safe);
}
