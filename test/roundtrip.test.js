const test = require("node:test");
const assert = require("node:assert/strict");
global.pako = require("pako");
const UPNG = require("../UPNG.js");

test("one pixel round trip keeps size", () => {
  const px = new Uint8Array([1, 2, 3, 255]);
  const bytes = UPNG.encodeLL([px.buffer], 1, 1, 3, 1, 8);
  const out = UPNG.decode(bytes);
  assert.equal(out.width, 1);
  assert.equal(out.height, 1);
  assert.equal(out.ctype, 6);
  const back = new Uint8Array(UPNG.toRGBA8(out)[0]);
  assert.deepEqual(Array.from(back), [1, 2, 3, 255]);
});
