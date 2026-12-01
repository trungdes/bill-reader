import { randomUUID } from "node:crypto";
import { mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB, same as the OCR service

type FileType = { ext: "jpg" | "png" | "pdf"; mime: string };

// Uploaded files live outside any public folder. Only the bill's owner can download them,
// through GET /api/bills/:id/file. Tests set UPLOAD_DIR to a temporary folder.
function uploadDir() {
  return process.env.UPLOAD_DIR ?? path.resolve(import.meta.dirname, "../../uploads");
}

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

// The file type comes from the first bytes of the content ("magic bytes"). The file name and
// the Content-Type header are chosen by the client, so they are never trusted.
export function detectFileType(data: Buffer): FileType | null {
  if (data.subarray(0, 5).toString("latin1") === "%PDF-") {
    return { ext: "pdf", mime: "application/pdf" };
  }
  if (data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) {
    return { ext: "jpg", mime: "image/jpeg" };
  }
  if (data.subarray(0, 8).equals(PNG_SIGNATURE)) {
    return { ext: "png", mime: "image/png" };
  }
  return null;
}

// The server picks the name (a random UUID), so a client cannot choose a path like "../x".
export async function saveUpload(data: Buffer, ext: FileType["ext"]): Promise<string> {
  const key = `${randomUUID()}.${ext}`;
  await mkdir(uploadDir(), { recursive: true });
  await writeFile(path.join(uploadDir(), key), data, { flag: "wx" });
  return key;
}

const KEY_PATTERN = /^[0-9a-f-]{36}\.(jpg|png|pdf)$/;

// Keys come from our own database, but are checked anyway before they become a path.
export function uploadPath(key: string): string {
  if (!KEY_PATTERN.test(key)) {
    throw new Error(`Invalid upload key: ${key}`);
  }
  return path.join(uploadDir(), key);
}

export function mimeType(key: string): string {
  if (key.endsWith(".pdf")) return "application/pdf";
  return key.endsWith(".png") ? "image/png" : "image/jpeg";
}

export async function removeUpload(key: string): Promise<void> {
  await rm(uploadPath(key), { force: true });
}
