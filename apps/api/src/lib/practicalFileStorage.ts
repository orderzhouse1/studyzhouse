import { randomUUID } from "node:crypto";
import fsp from "node:fs/promises";
import path from "node:path";

import { v2 as cloudinary } from "cloudinary";

import { AppError } from "./AppError.js";
import { ensureCloudinaryConfig } from "./fileObjectStorage.js";
import { isCloudinaryEnabled } from "./uploadConfig.js";

/**
 * Private storage for practical-assignment files (task files, model answers,
 * student submissions). Never mounted as a static route; every read goes
 * through an authorized controller.
 *
 * Local root is PRIVATE_STORAGE_DIR (mount a persistent volume in production),
 * defaulting to <cwd>/private.
 */
export function privateStorageRoot(): string {
  return path.resolve(process.env.PRIVATE_STORAGE_DIR || path.join(process.cwd(), "private"));
}

export type StoredPrivateObject = { provider: "local" | "cloudinary"; key: string };

const EXT: Record<string, string> = {
  "application/pdf": "pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
  "text/plain": "txt",
};

export async function storePrivateFile(
  namespace: "practical-task" | "practical-model-answer" | "practical-submission",
  ownerId: string,
  buffer: Buffer,
  mimeType: string,
): Promise<StoredPrivateObject> {
  const ext = EXT[mimeType] ?? "bin";
  const name = `${randomUUID()}.${ext}`;
  if (isCloudinaryEnabled()) {
    // The SDK config is process-global; never rely on another module having set it first.
    ensureCloudinaryConfig();
    try {
      const r = await cloudinary.uploader.upload(`data:${mimeType};base64,${buffer.toString("base64")}`, {
        resource_type: "raw",
        type: "private",
        public_id: `studyhouse/${namespace}/${ownerId}/${name}`,
        overwrite: false,
      });
      return { provider: "cloudinary", key: r.public_id };
    } catch (e) {
      throw new AppError("UPLOAD_FAILED", "تعذّر حفظ الملف في التخزين الخاص.", 502, e instanceof Error ? e.message : undefined);
    }
  }
  const rel = path.posix.join(namespace, ownerId, name);
  const abs = resolveLocal(rel);
  await fsp.mkdir(path.dirname(abs), { recursive: true });
  await fsp.writeFile(abs, buffer, { mode: 0o600 });
  return { provider: "local", key: rel };
}

export async function readPrivateFile(obj: StoredPrivateObject): Promise<Buffer> {
  if (obj.provider === "cloudinary") {
    ensureCloudinaryConfig();
    const url = cloudinary.utils.private_download_url(obj.key, "", {
      resource_type: "raw",
      type: "private",
      expires_at: Math.floor(Date.now() / 1000) + 120,
    });
    const res = await fetch(url);
    if (!res.ok) throw new AppError("FILE_MISSING", "الملف غير متوفر حاليًا.", 404);
    return Buffer.from(await res.arrayBuffer());
  }
  try {
    return await fsp.readFile(resolveLocal(obj.key));
  } catch {
    throw new AppError("FILE_MISSING", "الملف غير متوفر حاليًا.", 404);
  }
}

function resolveLocal(rel: string): string {
  const root = privateStorageRoot();
  const abs = path.resolve(root, rel);
  if (!abs.startsWith(root + path.sep)) throw new AppError("FORBIDDEN", "مسار غير صالح.", 403);
  return abs;
}

/** RFC 5987 Content-Disposition for Arabic file names. */
export function contentDisposition(fileName: string): string {
  const ascii = fileName.replace(/[^\x20-\x7E]/g, "_").replace(/"/g, "");
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(fileName)}`;
}
