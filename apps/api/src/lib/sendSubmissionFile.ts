import type { Response } from "express";

import { fetchCloudinarySubmissionFile } from "./fileObjectStorage.js";

type SubmissionFile =
  | {
      mode: "redirect";
      url: string;
      fileKey: string | null;
      fileName: string;
      mimeType: string;
    }
  | { mode: "file"; absolutePath: string; fileName: string };

/** Sends a student submission file after the caller has authorized access. */
export async function sendSubmissionFile(
  res: Response,
  file: SubmissionFile,
): Promise<void> {
  res.setHeader("Cache-Control", "private, no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  if (file.mode === "file") {
    res.download(file.absolutePath, file.fileName);
    return;
  }
  const isCloudinary = new URL(file.url).hostname === "res.cloudinary.com";
  if (!isCloudinary || !file.fileKey) {
    res.redirect(file.url);
    return;
  }
  const body = await fetchCloudinarySubmissionFile(file.url, file.fileKey);
  res.attachment(file.fileName);
  res.setHeader("Content-Type", file.mimeType);
  res.status(200).send(body);
}
