"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const {
  PIXELS_ORIGINAL,
  PIXELS_FOUR,
  EXPECTED,
  encodeStrips,
  parseChunks
} = require("../scripts/build-strip.js");

global.pako = require("pako");
const UPNG = require("../UPNG.js");

const SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];
const IHDR_PREFIX = [0, 0, 0, 13, 73, 72, 68, 82]; // length 13 + "IHDR"

function readAsset(rel) {
  return fs.readFileSync(path.join(ROOT, rel));
}

function decodedPixels(pngBuffer) {
  const dec = UPNG.decode(pngBuffer);
  const rgba = new Uint8Array(UPNG.toRGBA8(dec)[0]);
  const pixels = [];
  for (let i = 0; i < rgba.length; i += 4) {
    pixels.push([rgba[i], rgba[i + 1], rgba[i + 2], rgba[i + 3]]);
  }
  return { dec, pixels };
}

test("all three encodings reproduce the brief's exact byte lengths", () => {
  const { descriptors } = encodeStrips();
  assert.equal(descriptors.original.bytes, 146);
  assert.equal(descriptors.four.bytes, 111);
  assert.equal(descriptors.raw.bytes, 119);
  assert.equal(EXPECTED.original.bytes - EXPECTED.four.bytes, 35);
  assert.equal(EXPECTED.raw.bytes - EXPECTED.four.bytes, 8);
  assert.equal(EXPECTED.original.bytes - EXPECTED.raw.bytes, 27);
});

test("common sixteen-byte header matches the described PNG signature + IHDR", () => {
  const { files } = encodeStrips();
  for (const key of Object.keys(files)) {
    const head = Array.from(files[key].png.subarray(0, 16));
    assert.deepEqual(head, SIGNATURE.concat(IHDR_PREFIX), `${key} header`);
  }
});

test("146-byte original strip: ctype 3, depth 4, 36-byte PLTE with all 12 colours", () => {
  const { descriptors } = encodeStrips();
  const d = descriptors.original;
  assert.equal(d.colorType, 3);
  assert.equal(d.bitDepth, 4);
  assert.equal(d.plteBytes, 36);
  assert.equal(d.trnsBytes, 12);
  const plte = d.chunks.find((c) => c.type === "PLTE");
  assert.equal(plte.palette.length, 12);
  assert.deepEqual(plte.palette[0], [9, 40, 70]);
  assert.deepEqual(plte.palette[4], [0, 0, 0]);
  assert.deepEqual(plte.palette[11], [250, 245, 230]);
  const trns = d.chunks.find((c) => c.type === "tRNS");
  assert.deepEqual(trns.alpha, [255, 255, 255, 255, 0, 128, 255, 180, 255, 255, 255, 255]);

  const { dec, pixels } = decodedPixels(d.pngBase64 ? Buffer.from(d.pngBase64, "base64") : Buffer.alloc(0));
  // descriptors carry the buffer only via files; re-decode from the encoded result below
  assert.equal(dec.ctype, 3);
  assert.equal(dec.depth, 4);
  assert.deepEqual(pixels, PIXELS_ORIGINAL);
});

test("111-byte four-colour strip: ctype 3, depth 2, 12-byte PLTE, settled cell #5", () => {
  const { files } = encodeStrips();
  const png = files.four.png;
  const chunks = parseChunks(png);
  const ihdr = chunks.find((c) => c.type === "IHDR");
  assert.equal(ihdr.colorType, 3);
  assert.equal(ihdr.bitDepth, 2);
  const plte = chunks.find((c) => c.type === "PLTE");
  assert.equal(plte.length, 12);
  assert.deepEqual(plte.palette, [
    [193, 58, 58],
    [27, 81, 74],
    [35, 65, 20],
    [250, 245, 230]
  ]);
  const trns = chunks.find((c) => c.type === "tRNS");
  assert.deepEqual(trns.alpha, [255, 240, 64, 255]);

  const { pixels } = decodedPixels(png);
  assert.deepEqual(pixels, PIXELS_FOUR);

  // The core stage invariant: the formerly empty cell stays at 35,65,20,64.
  assert.deepEqual(pixels[4], [35, 65, 20, 64]);
  assert.notDeepEqual(pixels[4], [0, 0, 0, 0]);
  // Tally: 5 + 4 + 2 + 1 = 12
  const groups = { teal: 0, red: 0, olive: 0, cream: 0 };
  for (const p of pixels) {
    const key = p.join(",");
    if (key === "27,81,74,240") groups.teal++;
    else if (key === "193,58,58,255") groups.red++;
    else if (key === "35,65,20,64") groups.olive++;
    else if (key === "250,245,230,255") groups.cream++;
  }
  assert.deepEqual(groups, { teal: 5, red: 4, olive: 2, cream: 1 });
  assert.equal(groups.teal + groups.red + groups.olive + groups.cream, 12);

  // Only cell #12 is unchanged from the original; the other eleven differ.
  let unchanged = 0;
  for (let i = 0; i < 12; i++) {
    if (JSON.stringify(pixels[i]) === JSON.stringify(PIXELS_ORIGINAL[i])) unchanged++;
  }
  assert.equal(unchanged, 1);
  assert.deepEqual(pixels[11], [250, 245, 230, 255]);
});

test("119-byte raw RGBA strip: ctype 6, depth 8, no palette, exact round trip", () => {
  const { files } = encodeStrips();
  const png = files.raw.png;
  const chunks = parseChunks(png);
  const ihdr = chunks.find((c) => c.type === "IHDR");
  assert.equal(ihdr.colorType, 6);
  assert.equal(ihdr.bitDepth, 8);
  assert.equal(chunks.some((c) => c.type === "PLTE"), false);
  assert.equal(chunks.some((c) => c.type === "tRNS"), false);
  assert.equal(png.length, 119);
  const { pixels } = decodedPixels(png);
  assert.deepEqual(pixels, PIXELS_ORIGINAL);
  assert.deepEqual(pixels[4], [0, 0, 0, 0]);
});

test("committed asset files exist with exact sizes and match a fresh deterministic build", () => {
  const { files } = encodeStrips();
  const onDisk = {
    original: readAsset("assets/strip-original-146.png"),
    four: readAsset("assets/strip-four-color-111.png"),
    raw: readAsset("assets/strip-raw-rgba-119.png")
  };
  assert.equal(onDisk.original.length, 146);
  assert.equal(onDisk.four.length, 111);
  assert.equal(onDisk.raw.length, 119);
  for (const key of Object.keys(onDisk)) {
    assert.ok(onDisk[key].equals(files[key].png), `${key} asset is out of date — run node scripts/build-strip.js`);
  }
});

test("strip-data.js carries the same pixels and base64 PNGs that decode correctly", () => {
  const data = require("../assets/strip-data.js");
  assert.equal(data.width, 4);
  assert.equal(data.height, 3);
  assert.deepEqual(data.settledCell.rgba, [35, 65, 20, 64]);
  assert.deepEqual(data.strips.four.pixels[4], [35, 65, 20, 64]);
  for (const key of ["original", "four", "raw"]) {
    const s = data.strips[key];
    const bytes = Buffer.from(s.pngBase64, "base64");
    assert.equal(bytes.length, s.bytes);
    const { pixels } = decodedPixels(bytes);
    assert.deepEqual(pixels, s.pixels);
  }
});

test("index.html is the stage that shows both real strips and locks cell #5", () => {
  const html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
  assert.ok(html.includes('src="assets/strip-original-146.png"'), "original 146B img wired");
  assert.ok(html.includes('src="assets/strip-four-color-111.png"'), "four-colour 111B img wired");
  assert.ok(html.includes('src="assets/strip-raw-rgba-119.png"'), "raw 119B img wired");
  assert.ok(html.includes('src="UPNG.js"'), "UPNG bundled script wired");
  assert.ok(html.includes('src="assets/strip-data.js"'), "data module wired");
  assert.ok(html.includes('src="stage.js"'), "stage behaviour wired");
  // Key numbers / invariant present in the DOM source.
  for (const marker of ["146", "111", "119", "35,65,20,64", "0,0,0,0", 'data-state="settled"', "第 5 格"]) {
    assert.ok(html.includes(marker), `index.html should contain ${marker}`);
  }
  // The hero images must not be hidden by inline display:none / hidden attr.
  assert.ok(!/id="img-four"[^>]*hidden/.test(html));
  assert.ok(!/id="img-four"[^>]*style="[^"]*display:\s*none/.test(html));

  const stageJs = fs.readFileSync(path.join(ROOT, "stage.js"), "utf8");
  assert.ok(stageJs.includes('buildCellGrid("cells-four", "four", 4)'), "four grid renders locked index 4");
  assert.ok(stageJs.includes("35") && stageJs.includes("65") && stageJs.includes("20") && stageJs.includes("64"));
});
