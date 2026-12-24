import crypto from "node:crypto";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { S3Client, PutObjectCommand, GetObjectCommand } from "@aws-sdk/client-s3";
import { getStorageDriver, getUploadsRoot } from "./storageService.js";

export const MAX_SHOP_DOC_BYTES = 10 * 1024 * 1024; // 10 MB

export const ALLOWED_SHOP_DOC_TYPES = new Set([
  "OWNER_ID",
  "BUSINESS_REG",
  "GST_CERT",
  "FSSAI",
  "DRUG_LICENSE",
  "BANK_PROOF",
  "OTHER",
]);

const MIME_TO_EXT = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "application/pdf": "pdf",
};

/**
 * Inspect actual file magic bytes (JPEG, PNG, WebP, PDF) to prevent spoofed uploads & XSS (no SVG/HTML).
 */
export function detectShopDocumentMime(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 8) return null;

  // PDF: %PDF-
  if (buffer.subarray(0, 5).toString("ascii") === "%PDF-") {
    return "application/pdf";
  }

  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return "image/jpeg";
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return "image/png";
  }

  // WebP: RIFF....WEBP
  if (
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString("ascii") === "RIFF" &&
    buffer.subarray(8, 12).toString("ascii") === "WEBP"
  ) {
    return "image/webp";
  }

  return null;
}

const safeShopDocKey = (key) => {
  const normalized = String(key || "").replace(/^\/+/, "");
  if (!normalized || normalized.includes("..") || !normalized.startsWith("shop-kyc-private/")) {
    return "";
  }
  return normalized;
};

export function validateShopDocumentBuffer(buffer, declaredMimeType = "", docType = "OTHER") {
  const cleanDocType = String(docType || "OTHER").trim().toUpperCase();
  if (!ALLOWED_SHOP_DOC_TYPES.has(cleanDocType)) {
    const err = new Error("Unsupported document type");
    err.statusCode = 400;
    throw err;
  }

  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    const err = new Error("Document file is empty");
    err.statusCode = 400;
    throw err;
  }

  if (buffer.length > MAX_SHOP_DOC_BYTES) {
    const err = new Error(`Document exceeds maximum size of ${MAX_SHOP_DOC_BYTES / (1024 * 1024)} MB`);
    err.statusCode = 413;
    throw err;
  }

  const detectedMime = detectShopDocumentMime(buffer);
  if (!detectedMime || !MIME_TO_EXT[detectedMime]) {
    const err = new Error("Invalid document format. Only PDF, JPEG, PNG, and WebP files are allowed.");
    err.statusCode = 400;
    throw err;
  }

  const declared = String(declaredMimeType || "").toLowerCase().trim();
  if (
    declared &&
    declared !== "application/octet-stream" &&
    declared !== detectedMime &&
    !(declared === "image/jpg" && detectedMime === "image/jpeg")
  ) {
    const err = new Error("File content does not match declared Content-Type");
    err.statusCode = 400;
    throw err;
  }

  return {
    docType: cleanDocType,
    mimeType: detectedMime,
    ext: MIME_TO_EXT[detectedMime],
    fileSize: buffer.length,
  };
}

export async function saveShopDocumentBuffer({ ownerKey, docType, fileName, buffer, declaredMimeType }) {
  const validated = validateShopDocumentBuffer(buffer, declaredMimeType, docType);
  const safeOwner = String(ownerKey || "anon").replace(/[^a-zA-Z0-9_-]/g, "_");
  const token = crypto.randomUUID();
  const storageKey = `shop-kyc-private/${safeOwner}/${token}.${validated.ext}`;

  const driver = getStorageDriver();
  if (driver === "s3") {
    const bucket = String(process.env.AWS_S3_BUCKET || "").trim();
    if (!bucket) throw new Error("AWS_S3_BUCKET is not configured");
    const s3 = new S3Client({ region: process.env.AWS_REGION || "ap-south-1" });
    await s3.send(
      new PutObjectCommand({
        Bucket: bucket,
        Key: storageKey,
        Body: buffer,
        ContentType: validated.mimeType,
      })
    );
  } else {
    const targetPath = path.join(getUploadsRoot(), storageKey);
    await fsp.mkdir(path.dirname(targetPath), { recursive: true });
    await fsp.writeFile(targetPath, buffer);
  }

  const cleanFileName = String(fileName || `${validated.docType}.${validated.ext}`)
    .replace(/[^a-zA-Z0-9._-]/g, "_")
    .slice(0, 120);

  return {
    docType: validated.docType,
    fileName: cleanFileName,
    storageKey,
    mimeType: validated.mimeType,
    fileSize: validated.fileSize,
  };
}

export async function readShopDocumentStream(storageKey) {
  const safeKey = safeShopDocKey(storageKey);
  if (!safeKey) return null;

  const driver = getStorageDriver();
  if (driver === "s3") {
    const bucket = String(process.env.AWS_S3_BUCKET || "").trim();
    if (!bucket) return null;
    const s3 = new S3Client({ region: process.env.AWS_REGION || "ap-south-1" });
    const res = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: safeKey }));
    return res.Body;
  }

  const targetPath = path.join(getUploadsRoot(), safeKey);
  if (!fs.existsSync(targetPath)) return null;
  return fs.createReadStream(targetPath);
}
