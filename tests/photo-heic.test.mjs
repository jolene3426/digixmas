import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

// Fixtures: iphone-photo.heic / iphone-photo-orient6.heic were produced with
// macOS `sips -s format heic` (the same HEIC container iPhone writes, ftyp
// 'heic'); the orient6 file carries an irot rotation box (portrait output).
import {
  isHeicBytes, isHeicFile, looksLikePhoto, needsHeicDecode, rejectPhoto,
  PHOTO_MAX_BYTES,
} from "../src/app/studio/photo-intake.ts";

const fixture = name => readFileSync(fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url)));

// Minimal ISO-BMFF header: box size, 'ftyp', major brand, minor version, compatible brands.
function ftyp(brand, extra = "") {
  const bytes = new Uint8Array(16);
  bytes.set([0, 0, 0, 16], 0);
  bytes.set(Buffer.from("ftyp"), 4);
  bytes.set(Buffer.from(brand), 8);
  if (extra) bytes.set(Buffer.from(extra).subarray(0, 4), 12);
  return bytes;
}

test("HEIC magic bytes: real iPhone HEIC fixture is recognised", () => {
  const bytes = fixture("iphone-photo.heic");
  assert.equal(isHeicBytes(bytes), true);
  assert.equal(isHeicBytes(bytes.subarray(0, 12)), true);
});

test("HEIC/HEIF ftyp brands (heic/heix/mif1/msf1) are recognised", () => {
  for (const brand of ["heic", "heix", "hevc", "mif1", "msf1"]) {
    assert.equal(isHeicBytes(ftyp(brand)), true, brand);
  }
  // Other ISO-BMFF containers are not HEIF.
  for (const brand of ["isom", "mp41", "avif", "qt  "]) {
    assert.equal(isHeicBytes(ftyp(brand)), false, brand);
  }
});

test("JPEG / PNG / WebP magic bytes are not mistaken for HEIC", () => {
  assert.equal(isHeicBytes(fixture("plain.jpg")), false);
  assert.equal(isHeicBytes(fixture("plain.png")), false);
  assert.equal(isHeicBytes(fixture("plain.webp")), false);
});

test("looksLikePhoto accepts image/*, HEIC MIME, and empty/generic MIME with .heic name", () => {
  assert.equal(looksLikePhoto({ type: "image/jpeg", name: "a.jpg" }), true);
  assert.equal(looksLikePhoto({ type: "image/png", name: "a.png" }), true);
  assert.equal(looksLikePhoto({ type: "image/heic", name: "IMG_0001.HEIC" }), true);
  assert.equal(looksLikePhoto({ type: "image/heif", name: "IMG_0001.heif" }), true);
  // iOS Files app can hand over HEIC with no usable MIME type.
  assert.equal(looksLikePhoto({ type: "", name: "IMG_0001.HEIC" }), true);
  assert.equal(looksLikePhoto({ type: undefined, name: "IMG_0001.heic" }), true);
  assert.equal(looksLikePhoto({ type: "application/octet-stream", name: "IMG_0001.HEIC" }), true);
  // ...but an empty MIME with no .heic name is still rejected.
  assert.equal(looksLikePhoto({ type: "", name: "notes.txt" }), false);
  assert.equal(looksLikePhoto({ type: "application/octet-stream", name: "archive.zip" }), false);
  assert.equal(looksLikePhoto({ type: "application/pdf", name: "a.pdf" }), false);
  assert.equal(looksLikePhoto({ type: "text/plain", name: "a.heic" }), false);
});

test("rejectPhoto keeps the 10 MB limit and rejects empty files", () => {
  assert.equal(rejectPhoto({ type: "image/heic", name: "a.heic", size: 1024 }), null);
  assert.equal(rejectPhoto({ type: "image/heic", name: "a.heic", size: PHOTO_MAX_BYTES }), null);
  assert.equal(rejectPhoto({ type: "image/heic", name: "a.heic", size: PHOTO_MAX_BYTES + 1 }), "size");
  assert.equal(rejectPhoto({ type: "image/jpeg", name: "a.jpg", size: 0 }), "type");
  assert.equal(rejectPhoto({ type: "application/pdf", name: "a.pdf", size: 100 }), "type");
});

test("needsHeicDecode keys off magic bytes first, then MIME/extension", () => {
  const heic = fixture("iphone-photo.heic");
  const jpeg = fixture("plain.jpg");
  // HEIC bytes win regardless of the declared MIME (iOS may send image/jpeg or empty).
  assert.equal(needsHeicDecode({ type: "image/jpeg", name: "IMG_0001.HEIC" }, heic), true);
  assert.equal(needsHeicDecode({ type: "", name: "IMG_0001.HEIC" }, heic), true);
  // Real JPEG bytes are never sent to the HEIC decoder.
  assert.equal(needsHeicDecode({ type: "image/jpeg", name: "a.jpg" }, jpeg), false);
  // Name/MIME hint with unknown bytes (e.g. truncated read) still requests decode.
  assert.equal(needsHeicDecode({ type: "image/heic", name: "a.heic" }, new Uint8Array()), true);
  assert.equal(needsHeicDecode({ type: "", name: "a.HEIC" }, new Uint8Array()), true);
  assert.equal(needsHeicDecode({ type: "image/png", name: "a.png" }, new Uint8Array()), false);
});

test("isHeicFile only trusts HEIC MIME or empty/generic MIME with a HEIC extension", () => {
  assert.equal(isHeicFile({ type: "image/heic", name: "x" }), true);
  assert.equal(isHeicFile({ type: "image/heif", name: "x" }), true);
  assert.equal(isHeicFile({ type: "", name: "IMG_1.HEIC" }), true);
  assert.equal(isHeicFile({ type: "application/octet-stream", name: "IMG_1.heif" }), true);
  assert.equal(isHeicFile({ type: "image/jpeg", name: "IMG_1.HEIC" }), false);
  assert.equal(isHeicFile({ type: "image/heic", name: "x.jpg" }), true);
});
