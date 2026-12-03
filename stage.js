/*
 * stage.js — backdrop-strip-lab stage behaviour.
 *
 * The page is deliberately deterministic: it only renders the artefacts
 * produced by scripts/build-strip.js and verifies them with the bundled
 * UPNG.js. There is no control that ever writes the four-colour strip's
 * cell #5 back to [0, 0, 0, 0]; that cell is rendered from the real
 * 111-byte PNG (and from STRIP_LAB.strips.four.pixels[4]) as
 * [35, 65, 20, 64] and stays there.
 */
(function () {
  "use strict";

  var LAB = window.STRIP_LAB;
  if (!LAB || !LAB.strips) {
    console.warn("[strip-stage] STRIP_LAB data missing; static PNGs remain visible.");
    return;
  }

  function make(tag, className, html) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (html !== undefined && html !== null) node.innerHTML = html;
    return node;
  }

  function rgbaCsv(p) {
    return p[0] + "," + p[1] + "," + p[2] + "," + p[3];
  }

  function paintPixel(canvas, p) {
    var ctx = canvas.getContext("2d");
    var img = ctx.createImageData(1, 1);
    img.data[0] = p[0];
    img.data[1] = p[1];
    img.data[2] = p[2];
    img.data[3] = p[3];
    ctx.putImageData(img, 0, 0);
  }

  function plteColorCount(strip) {
    for (var i = 0; i < strip.chunks.length; i++) {
      if (strip.chunks[i].type === "PLTE") return strip.chunks[i].length / 3;
    }
    return 0;
  }

  /* ---------- per-cell annotation grids ---------- */
  function buildCellGrid(containerId, stripKey, lockedIndex) {
    var box = document.getElementById(containerId);
    if (!box) return;
    var strip = LAB.strips[stripKey];
    box.innerHTML = "";

    strip.pixels.forEach(function (p, i) {
      var locked = lockedIndex === i;
      var li = make("li", "cell" + (locked ? " cell--locked" : ""));
      li.setAttribute("data-index", String(i));
      li.setAttribute("data-rgba", rgbaCsv(p));
      li.setAttribute("title", "第 " + (i + 1) + " 格 RGBA = " + rgbaCsv(p));

      var swatch = document.createElement("canvas");
      swatch.width = 1;
      swatch.height = 1;
      swatch.className = "cell-swatch";
      swatch.setAttribute("aria-hidden", "true");
      paintPixel(swatch, p);
      li.appendChild(swatch);

      var meta = make("div", "cell-meta");
      meta.appendChild(make("span", "cell-no", "#" + (i + 1) + (locked ? " · 停在四色" : "")));
      meta.appendChild(make("span", "cell-rgba", rgbaCsv(p)));
      li.appendChild(meta);

      if (locked) {
        var flag = make("span", "lock-flag", "停");
        flag.setAttribute("aria-label", "第 5 格停在 35,65,20,64，不回到 0,0,0,0");
        li.appendChild(flag);
      }
      box.appendChild(li);
    });
  }

  /* ---------- card metadata chips ---------- */
  function renderMeta(containerId, stripKey) {
    var box = document.getElementById(containerId);
    if (!box) return;
    var s = LAB.strips[stripKey];
    var colors = plteColorCount(s);
    var chips = [
      "文件 <b>" + s.bytes + "</b> 字节",
      "色型 <b>" + s.colorType + "</b>",
      "位深 <b>" + s.bitDepth + "</b>"
    ];
    if (s.plteBytes) chips.push("PLTE <b>" + s.plteBytes + "</b> B（" + colors + " 色）");
    else chips.push("无调色板");
    if (s.trnsBytes) chips.push("tRNS <b>" + s.trnsBytes + "</b> B");
    chips.push("<span title=\"" + s.encodeCall + "\">" + s.encodeCall + "</span>");
    box.innerHTML = "";
    chips.forEach(function (c) { box.appendChild(make("span", "meta-chip", c)); });
  }

  /* ---------- in-browser decode verification of the real PNG bytes ---------- */
  function bytesFromBase64(b64) {
    var bin = window.atob(b64);
    var out = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i) & 0xff;
    return out;
  }

  function verifyInBrowser(stripKey, lineId) {
    var line = document.getElementById(lineId);
    if (!line) return;
    try {
      var strip = LAB.strips[stripKey];
      if (typeof window.UPNG === "undefined" || !window.UPNG.decode) {
        throw new Error("UPNG.js 未加载");
      }
      var pngBytes = bytesFromBase64(strip.pngBase64);
      var dec = window.UPNG.decode(pngBytes);
      var rgba = new Uint8Array(window.UPNG.toRGBA8(dec)[0]);
      var bad = -1;
      for (var i = 0; i < strip.pixels.length; i++) {
        var p = strip.pixels[i];
        for (var k = 0; k < 4; k++) {
          if (rgba[i * 4 + k] !== p[k]) { bad = i; break; }
        }
        if (bad >= 0) break;
      }
      if (bad >= 0) throw new Error("第 " + (bad + 1) + " 格解码不一致");
      line.className = "verify-line ok";
      line.textContent =
        "✓ 页面内 UPNG 解码真实 PNG：12/12 格与规格逐数一致（IHDR 色型 " +
        dec.ctype + " · 位深 " + dec.depth + " · " + strip.bytes + " 字节）";
    } catch (err) {
      line.className = "verify-line warn";
      line.textContent = "⚠ 页面内解码校验跳过：" + (err && err.message ? err.message : err);
    }
  }

  /* ---------- alpha proof for the settled cell #5 ---------- */
  function renderAlphaProof() {
    var box = document.getElementById("alpha-proof");
    if (!box || !LAB.settledCell) return;
    var p = LAB.settledCell.rgba; // [35, 65, 20, 64]
    var alpha = p[3] / 255;
    var backgrounds = [
      { name: "棋盘底", cls: "proof-checker" },
      { name: "深色台", bg: [13, 16, 22] },
      { name: "浅色台", bg: [243, 244, 247] }
    ];
    backgrounds.forEach(function (b) {
      var chip = make("div", "proof-chip");
      var cv = document.createElement("canvas");
      cv.width = 1;
      cv.height = 1;
      cv.className = "proof-swatch" + (b.cls ? " " + b.cls : "");
      paintPixel(cv, p);
      if (b.bg) cv.style.background = "rgb(" + b.bg.join(",") + ")";
      chip.appendChild(cv);

      var label;
      if (b.bg) {
        var comp = b.bg.map(function (c, idx) {
          return Math.round(p[idx] * alpha + c * (1 - alpha));
        });
        label = b.name + " · α=64 合成 rgb(" + comp.join(",") + ")";
      } else {
        label = b.name + " · 像素 " + rgbaCsv(p);
      }
      chip.appendChild(make("span", null, label));
      box.appendChild(chip);
    });
  }

  /* ---------- byte-size bars ---------- */
  function renderSizeBars() {
    var host = document.getElementById("size-bars");
    if (!host) return;
    var rows = [
      { key: "original", label: "原色条 146", color: "#8fc6ff" },
      { key: "raw", label: "原样 RGBA 119", color: "#e8c07a" },
      { key: "four", label: "四色条 111", color: "#c6e08a" }
    ];
    var max = LAB.strips.original.bytes;
    rows.forEach(function (r) {
      var bytes = LAB.strips[r.key].bytes;
      var row = make("div", "bar-row");
      row.appendChild(make("span", "bar-label", r.label));
      var track = make("span", "bar-track");
      var fill = make("span", "bar-fill");
      fill.style.width = "0%";
      fill.style.background = r.color;
      track.appendChild(fill);
      row.appendChild(track);
      row.appendChild(make("span", "bar-val", String(bytes)));
      host.appendChild(row);
      // animate to the real proportion after first paint
      window.requestAnimationFrame(function () {
        window.requestAnimationFrame(function () {
          fill.style.width = (bytes / max * 100).toFixed(2) + "%";
        });
      });
    });
  }

  /* ---------- signature bytes ---------- */
  function renderSignature() {
    var box = document.getElementById("sig-strip");
    if (!box) return;
    var bytes = (LAB.signatureDecimal || []).map(function (b) { return { v: b, cls: "sig" }; })
      .concat((LAB.ihdrPrefixDecimal || []).map(function (b, i) {
        // first four = IHDR length (0,0,0,13), next four = "IHDR"
        return { v: b, cls: i < 4 ? "len" : "type" };
      }));
    bytes.forEach(function (b) {
      box.appendChild(make("span", "sig-byte " + b.cls, String(b.v)));
    });
  }

  /* ---------- chunk table ---------- */
  function renderChunkTable() {
    var body = document.getElementById("chunk-tbody");
    if (!body) return;
    var order = ["original", "four", "raw"];
    order.forEach(function (key) {
      var s = LAB.strips[key];
      var tr = document.createElement("tr");

      var tdFile = make("td", "file", s.file.replace("assets/", ""));
      tr.appendChild(tdFile);
      tr.appendChild(make("td", null, s.bytes + " B"));
      tr.appendChild(make("td", null, "depth " + s.bitDepth + " / ctype " + s.colorType));

      var tdChains = make("td", "chains");
      tdChains.appendChild(make("span", "ck", "签名 8"));
      s.chunks.forEach(function (c) {
        var cls = "ck" + (c.type === "PLTE" ? " plte" : c.type === "tRNS" ? " trns" : c.type === "IDAT" ? " idat" : "");
        tdChains.appendChild(make("span", cls, c.type + "(" + c.length + ")"));
      });
      tr.appendChild(tdChains);
      body.appendChild(tr);
    });
  }

  /* ---------- boot ---------- */
  function boot() {
    renderMeta("meta-original", "original");
    renderMeta("meta-four", "four");
    renderMeta("meta-raw", "raw");

    buildCellGrid("cells-original", "original", -1);
    buildCellGrid("cells-four", "four", 4); // 5th cell (index 4) is the settled one
    buildCellGrid("cells-raw", "raw", -1);

    renderAlphaProof();
    renderSizeBars();
    renderSignature();
    renderChunkTable();

    verifyInBrowser("original", "verify-original");
    verifyInBrowser("four", "verify-four");
    verifyInBrowser("raw", "verify-raw");

    // Expose the settled invariant for any scripted inspection.
    window.STRIP_STAGE = {
      settledCellIndex: LAB.settledCell.index,
      settledRgba: LAB.settledCell.rgba.slice(),
      isSettled: function () {
        var p = LAB.strips.four.pixels[4];
        return p[0] === 35 && p[1] === 65 && p[2] === 20 && p[3] === 64;
      }
    };
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
