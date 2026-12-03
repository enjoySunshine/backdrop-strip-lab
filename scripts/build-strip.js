#!/usr/bin/env node
/**
 * build-strip.js — regenerate the backdrop-strip stage assets.
 *
 * The 4 x 3 strip has twelve RGBA pixels (given in the lab brief).
 * Three encodings are produced with the bundled UPNG.js:
 *
 *   1. strip-original-146.png     UPNG.encode([rgba], 4, 3, 0)
 *      ps = 0  -> lossless auto palette, all 12 colours kept
 *      PNG colour type 3, bit depth 4, PLTE = 36 bytes (12 RGB)
 *      plus tRNS = 12 bytes carrying the per-palette alpha.
 *      Exactly 146 bytes, pixel-identical round trip.
 *
 *   2. strip-four-color-111.png    UPNG.encode([rgba], 4, 3, 4)
 *      ps = 4  -> quantise to four colours (no dithering)
 *      colour type 3, bit depth 2, PLTE = 12 bytes (4 RGB)
 *      plus tRNS = 4 bytes (alpha 255, 240, 64, 255).
 *      Exactly 111 bytes. Cell #5 (index 4) settles at
 *      [35, 65, 20, 64] and is never restored to [0, 0, 0, 0].
 *
 *   3. strip-raw-rgba-119.png      UPNG.encodeLL([rgba], 4, 3, 3, 1, 8)
 *      colour type 6 (RGBA), bit depth 8, no palette.
 *      Exactly 119 bytes, pixel-identical round trip.
 *
 * Run:  node scripts/build-strip.js
 * The same module is required by test/strip-artifacts.test.js.
 */

"use strict";

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

global.pako = require("pako"); // UPNG.js reads the free variable `pako`
const UPNG = require(path.join(__dirname, "..", "UPNG.js"));

const ROOT = path.join(__dirname, "..");
const ASSET_DIR = path.join(ROOT, "assets");

/** The twelve original pixels, left-to-right / top-to-bottom. */
const PIXELS_ORIGINAL = [
  [9, 40, 70, 255],     // 1
  [210, 90, 30, 255],   // 2
  [40, 90, 20, 255],    // 3
  [180, 60, 140, 255],  // 4
  [0, 0, 0, 0],         // 5  (fully transparent in the original)
  [70, 130, 40, 128],   // 6
  [220, 30, 40, 255],   // 7
  [20, 200, 80, 180],   // 8
  [25, 25, 30, 255],     // 9
  [160, 50, 20, 255],   // 10
  [40, 50, 170, 255],   // 11
  [250, 245, 230, 255]  // 12  (the only cell untouched by 4-colour work)
];

/** The twelve pixels after the four-colour press (the settled state). */
const PIXELS_FOUR = [
  [27, 81, 74, 240],    // 1  -> teal group
  [193, 58, 58, 255],   // 2  -> red group
  [27, 81, 74, 240],    // 3  -> teal group
  [193, 58, 58, 255],   // 4  -> red group
  [35, 65, 20, 64],     // 5  -> olive group (was 0,0,0,0)
  [35, 65, 20, 64],     // 6  -> olive group (was 70,130,40,128)
  [193, 58, 58, 255],   // 7  -> red group
  [27, 81, 74, 240],    // 8  -> teal group
  [27, 81, 74, 240],    // 9  -> teal group
  [193, 58, 58, 255],   // 10 -> red group
  [27, 81, 74, 240],    // 11 -> teal group
  [250, 245, 230, 255]  // 12 -> cream, unchanged
];

const WIDTH = 4;
const HEIGHT = 3;

const EXPECTED = {
  original: { bytes: 146, colorType: 3, bitDepth: 4, plteBytes: 36, trnsBytes: 12 },
  four:     { bytes: 111, colorType: 3, bitDepth: 2, plteBytes: 12, trnsBytes: 4 },
  raw:      { bytes: 119, colorType: 6, bitDepth: 8, plteBytes: 0, trnsBytes: 0 }
};

function rgbaToArrayBuffer(pixels) {
  const out = new Uint8Array(pixels.length * 4);
  pixels.forEach((p, i) => out.set(p, i * 4));
  return out.buffer;
}

function decodePixels(pngBuffer) {
  const dec = UPNG.decode(pngBuffer);
  const rgba = new Uint8Array(UPNG.toRGBA8(dec)[0]);
  const pixels = [];
  for (let i = 0; i < rgba.length; i += 4) {
    pixels.push([rgba[i], rgba[i + 1], rgba[i + 2], rgba[i + 3]]);
  }
  return { dec, pixels };
}

function parseChunks(buf) {
  const u = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  const chunks = [];
  let o = 8; // skip signature
  while (o + 8 <= u.length) {
    const len = (u[o] << 24 >>> 0) | (u[o + 1] << 16) | (u[o + 2] << 8) | u[o + 3];
    const type = String.fromCharCode(u[o + 4], u[o + 5], u[o + 6], u[o + 7]);
    const data = u.subarray(o + 8, o + 8 + len);
    const chunk = { type, length: len };
    if (type === "IHDR") {
      chunk.width = (data[0] << 24 >>> 0) | (data[1] << 16) | (data[2] << 8) | data[3];
      chunk.height = (data[4] << 24 >>> 0) | (data[5] << 16) | (data[6] << 8) | data[7];
      chunk.bitDepth = data[8];
      chunk.colorType = data[9];
    }
    if (type === "PLTE") {
      chunk.palette = [];
      for (let i = 0; i + 2 < data.length; i += 3) {
        chunk.palette.push([data[i], data[i + 1], data[i + 2]]);
      }
    }
    if (type === "tRNS") {
      chunk.alpha = Array.from(data);
    }
    chunks.push(chunk);
    o += 12 + len;
  }
  return chunks;
}

function assertPixelsEqual(actual, expected, label) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a !== e) {
    throw new Error(`${label}: decoded pixels do not match the brief\n got ${a}\n exp ${e}`);
  }
}

/** Encode all three strips and return their artefact descriptors. */
function encodeStrips() {
  const origBuf = rgbaToArrayBuffer(PIXELS_ORIGINAL);

  const originalPng = Buffer.from(UPNG.encode([origBuf], WIDTH, HEIGHT, 0));
  const fourPng = Buffer.from(UPNG.encode([origBuf], WIDTH, HEIGHT, 4));
  const rawPng = Buffer.from(UPNG.encodeLL([origBuf], WIDTH, HEIGHT, 3, 1, 8));

  const files = {
    original: {
      key: "original",
      file: "assets/strip-original-146.png",
      png: originalPng,
      expectedPixels: PIXELS_ORIGINAL,
      encodeCall: "UPNG.encode([rgba], 4, 3, 0)"
    },
    four: {
      key: "four",
      file: "assets/strip-four-color-111.png",
      png: fourPng,
      expectedPixels: PIXELS_FOUR,
      encodeCall: "UPNG.encode([rgba], 4, 3, 4)"
    },
    raw: {
      key: "raw",
      file: "assets/strip-raw-rgba-119.png",
      png: rawPng,
      expectedPixels: PIXELS_ORIGINAL,
      encodeCall: "UPNG.encodeLL([rgba], 4, 3, 3, 1, 8)"
    }
  };

  const descriptors = {};
  for (const [key, f] of Object.entries(files)) {
    const exp = EXPECTED[key];
    if (f.png.length !== exp.bytes) {
      throw new Error(`${key}: expected ${exp.bytes} bytes, UPNG produced ${f.png.length}`);
    }
    const chunks = parseChunks(f.png);
    const ihdr = chunks.find((c) => c.type === "IHDR");
    if (ihdr.bitDepth !== exp.bitDepth || ihdr.colorType !== exp.colorType) {
      throw new Error(`${key}: IHDR depth/ctype ${ihdr.bitDepth}/${ihdr.colorType} != ${exp.bitDepth}/${exp.colorType}`);
    }
    const plte = chunks.find((c) => c.type === "PLTE");
    const trns = chunks.find((c) => c.type === "tRNS");
    const plteBytes = plte ? plte.length : 0;
    const trnsBytes = trns ? trns.length : 0;
    if (plteBytes !== exp.plteBytes || trnsBytes !== exp.trnsBytes) {
      throw new Error(`${key}: PLTE/tRNS bytes ${plteBytes}/${trnsBytes} != ${exp.plteBytes}/${exp.trnsBytes}`);
    }
    const { pixels } = decodePixels(f.png);
    assertPixelsEqual(pixels, f.expectedPixels, key);

    descriptors[key] = {
      key,
      title: key === "original" ? "原色条（不限色数）" : key === "four" ? "四色条（收成四色）" : "原样 RGBA 压法",
      file: f.file,
      bytes: f.png.length,
      width: WIDTH,
      height: HEIGHT,
      colorType: ihdr.colorType,
      bitDepth: ihdr.bitDepth,
      plteBytes,
      trnsBytes,
      encodeCall: f.encodeCall,
      chunks: chunks.map((c) => ({
        type: c.type,
        length: c.length,
        ...(c.palette ? { palette: c.palette } : {}),
        ...(c.alpha ? { alpha: c.alpha } : {})
      })),
      pixels,
      sha256: crypto.createHash("sha256").update(f.png).digest("hex"),
      pngBase64: f.png.toString("base64")
    };
  }

  // The one invariant the stage must not violate: cell #5 of the four-colour
  // strip stays at [35, 65, 20, 64] — it must never revert to [0, 0, 0, 0].
  const cellFive = descriptors.four.pixels[4];
  if (JSON.stringify(cellFive) !== JSON.stringify([35, 65, 20, 64])) {
    throw new Error(`four cell #5 must be [35,65,20,64], got ${JSON.stringify(cellFive)}`);
  }
  if (JSON.stringify(descriptors.original.pixels[4]) !== JSON.stringify([0, 0, 0, 0])) {
    throw new Error("original cell #5 must be [0,0,0,0]");
  }

  return { descriptors, files };
}

function buildAssets() {
  fs.mkdirSync(ASSET_DIR, { recursive: true });
  const { descriptors, files } = encodeStrips();

  for (const key of Object.keys(files)) {
    const f = files[key];
    fs.writeFileSync(path.join(ROOT, f.file), f.png);
  }

  const manifest = {
    name: "backdrop-strip-lab",
    generatedAt: new Date().toISOString(),
    dimensions: { width: WIDTH, height: HEIGHT },
    signatureDecimal: [137, 80, 78, 71, 13, 10, 26, 10],
    ihdrPrefixDecimal: [0, 0, 0, 13, 73, 72, 68, 82],
    arithmetic: {
      originalMinusFour: 146 - 111,   // 35
      rawMinusFour: 119 - 111,        // 8
      originalMinusRaw: 146 - 119     // 27
    },
    settledCell: { index: 4, number: 5, rgba: [35, 65, 20, 64], neverRevertTo: [0, 0, 0, 0] },
    strips: Object.fromEntries(Object.values(descriptors).map((d) => [d.key, {
      file: d.file, bytes: d.bytes, colorType: d.colorType, bitDepth: d.bitDepth,
      plteBytes: d.plteBytes, trnsBytes: d.trnsBytes, sha256: d.sha256,
      encodeCall: d.encodeCall
    }]))
  };
  fs.writeFileSync(path.join(ASSET_DIR, "strip-manifest.json"), JSON.stringify(manifest, null, 2) + "\n");

  const data = {
    name: "STRIP_LAB",
    width: WIDTH,
    height: HEIGHT,
    signatureDecimal: manifest.signatureDecimal,
    ihdrPrefixDecimal: manifest.ihdrPrefixDecimal,
    arithmetic: manifest.arithmetic,
    settledCell: manifest.settledCell,
    strips: descriptors
  };
  const js =
    "/* Generated by scripts/build-strip.js — do not edit by hand. */\n" +
    "(function (root, factory) {\n" +
    "  var data = factory();\n" +
    "  if (typeof module !== 'undefined' && module.exports) module.exports = data;\n" +
    "  if (root) root.STRIP_LAB = data;\n" +
    "})(typeof globalThis !== 'undefined' ? globalThis : this, function () {\n" +
    "  return " + JSON.stringify(data, null, 2) + ";\n" +
    "});\n";
  fs.writeFileSync(path.join(ASSET_DIR, "strip-data.js"), js);

  return manifest;
}

if (require.main === module) {
  const manifest = buildAssets();
  for (const [key, s] of Object.entries(manifest.strips)) {
    console.log(`wrote ${s.file}  ${s.bytes} bytes  ctype=${s.colorType} depth=${s.bitDepth} plte=${s.plteBytes}B sha256=${s.sha256.slice(0, 12)}`);
  }
  console.log("cell #5 (four-colour) locked at", JSON.stringify(manifest.settledCell.rgba));
}

module.exports = {
  PIXELS_ORIGINAL,
  PIXELS_FOUR,
  EXPECTED,
  WIDTH,
  HEIGHT,
  ASSET_DIR,
  encodeStrips,
  buildAssets,
  parseChunks
};
