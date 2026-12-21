import crypto from "node:crypto";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { S3Client, PutObjectCommand, GetObjectCommand, DeleteObjectCommand } from "@aws-sdk/client-s3";
import { getStorageDriver, getUploadsRoot } from "./storageService.js";

export const MAX_REVIEW_PHOTO_BYTES = 5 * 1024 * 1024; // 5 MB
export const MAX_REVIEW_PHOTOS_PER_REVIEW = 5;

const MIME_TO_EXT = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

/**
 * Inspect actual file magic bytes to prevent spoofed Content-Type or extensions.
 */
export function detectImageMimeFromBuffer(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) return null;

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
    buffer.subarray(0, 4).toString("ascii") === "RIFF" &&
    buffer.subarray(8, 12).toString("ascii") === "WEBP"
  ) {
    return "image/webp";
  }

  return null;
}

const getS3Client = () => {
  const region = process.env.AWS_REGION || "ap-south-1";
  return new S3Client({ region });
};

const getS3Bucket = () => String(process.env.AWS_S3_BUCKET || "").trim();

const safeReviewStorageKey = (key) => {
  const normalized = String(key || "").replace(/^\/+/, "");
  if (!normalized || normalized.includes("..") || !normalized.startsWith("reviews-private/")) {
    return "";
  }
  return normalized;
};

export function validateReviewImageBuffer(buffer, declaredMimeType = "") {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    const err = new Error("Empty image file");
    err.statusCode = 400;
    throw err;
  }

  if (buffer.length > MAX_REVIEW_PHOTO_BYTES) {
    const err = new Error(`Image exceeds maximum allowed size of ${MAX_REVIEW_PHOTO_BYTES / (1024 * 1024)} MB`);
    err.statusCode = 413;
    throw err;
  }

  const detectedMime = detectImageMimeFromBuffer(buffer);
  if (!detectedMime || !MIME_TO_EXT[detectedMime]) {
    const err = new Error("Invalid image format. Only JPEG, PNG, and WebP images are allowed.");
    err.statusCode = 400;
    throw err;
  }

  const normalizedDeclared = String(declaredMimeType || "").toLowerCase().trim();
  if (
    normalizedDeclared &&
    normalizedDeclared !== "application/octet-stream" &&
    normalizedDeclared !== detectedMime &&
    !(normalizedDeclared === "image/jpg" && detectedMime === "image/jpeg")
  ) {
    const err = new Error("Image file content does not match declared Content-Type");
    err.statusCode = 400;
    throw err;
  }

  return {
    mimeType: detectedMime,
    ext: MIME_TO_EXT[detectedMime],
    fileSize: buffer.length,
  };
}

export async function saveReviewPhotoBuffer({ restaurantId, orderId, buffer, declaredMimeType }) {
  const { mimeType, ext, fileSize } = validateReviewImageBuffer(buffer, declaredMimeType);
  const token = crypto.randomUUID();
  const storageKey = `reviews-private/${Number(restaurantId)}/${Number(orderId)}/${token}.${ext}`;

  const driver = getStorageDriver();
  if (driver === "s3") {
    const bucket = getS3Bucket();
    if (!bucket) throw new Error("AWS_S3_BUCKET is not configured");
    const s3 = getS3Client();
    await s3.send(
      new PutObjectCommand({
        Bucket: bucket,
        Key: storageKey,
        Body: buffer,
        ContentType: mimeType,
      })
    );
  } else {
    const targetPath = path.join(getUploadsRoot(), storageKey);
    await fsp.mkdir(path.dirname(targetPath), { recursive: true });
    await fsp.writeFile(targetPath, buffer);
  }

  return {
    storageKey,
    mimeType,
    fileSize,
  };
}

export async function readReviewPhotoStream(storageKey) {
  const safeKey = safeReviewStorageKey(storageKey);
  if (!safeKey) return null;

  const driver = getStorageDriver();
  if (driver === "s3") {
    const bucket = getS3Bucket();
    if (!bucket) return null;
    const s3 = getS3Client();
    const res = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: safeKey }));
    return res.Body;
  }

  const targetPath = path.join(getUploadsRoot(), safeKey);
  if (!fs.existsSync(targetPath)) return null;
  return fs.createReadStream(targetPath);
}

export async function deleteReviewPhotoByKey(storageKey) {
  const safeKey = safeReviewStorageKey(storageKey);
  if (!safeKey) return;

  const driver = getStorageDriver();
  if (driver === "s3") {
    const bucket = getS3Bucket();
    if (!bucket) return;
    const s3 = getS3Client();
    await s3.send(new DeleteObjectCommand({ Bucket: bucket, Key: safeKey }));
    return;
  }

  const targetPath = path.join(getUploadsRoot(), safeKey);
  try {
    await fsp.unlink(targetPath);
  } catch (err) {
    if (err?.code !== "ENOENT") throw err;
  }
}
