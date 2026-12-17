/* Unlocks a page of the private research notebook (/phd/...).
   Same scheme as preprint-unlock.js: the page is stored encrypted in
   assets/phd/*.bin (AES-256-GCM, key from PBKDF2-SHA256, 600,000 rounds);
   nothing readable about the work is in this repository.
   Layout of the .bin: "PC1" | salt (16 bytes) | iv (12 bytes) | ciphertext+tag.
   The password is kept for the browser session (sessionStorage, key from the
   form's data-session-key), so moving between notebook pages asks only once.
   Source of truth: website/thesis/phd-unlock.js in the research repository. */
(function () {
  "use strict";
  window.phdHeat = heat;   // also usable on its own (local previews)
  // constants of the table shading (below); defined here, before the early return, so phdHeat works anywhere
  var HEAT_OFF = "phd-heat-off";
  var UNIT = "(%|×|x|s|dex|km|h|min|GB|°|ms)?";
  var NUM = "([+-]?\\d[\\d,]*(?:\\.\\d+)?)";
  var RE_ONE = new RegExp("^[~≈]?\\s*(×)?\\s*" + NUM + "\\s*" + UNIT + "\\s*\\*?(?:\\s*±\\s*[\\d.]+)?(?:\\s*\\([^()]*\\))?$");
  var RE_RANGE = new RegExp("^[~≈]?\\s*(×)?\\s*" + NUM + "\\s*[–-]\\s*" + NUM + "\\s*" + UNIT + "$");
  var ITER = 600000;
  var form = document.getElementById("pc-unlock");
  if (!form || !window.crypto || !crypto.subtle) return;
  var KEY = form.getAttribute("data-session-key") || "phd-notebook-pw";
  var root = document.getElementById("pc-root");
  var input = document.getElementById("pc-pw");
  var btn = document.getElementById("pc-go");
  var err = document.getElementById("pc-err");

  async function unlock(pw) {
    var res = await fetch(form.getAttribute("data-payload"), { cache: "no-cache" });
    if (!res.ok) throw new Error("payload " + res.status);
    var buf = new Uint8Array(await res.arrayBuffer());
    var salt = buf.slice(3, 19), iv = buf.slice(19, 31), ct = buf.slice(31);
    var km = await crypto.subtle.importKey("raw", new TextEncoder().encode(pw), "PBKDF2", false, ["deriveKey"]);
    var key = await crypto.subtle.deriveKey({ name: "PBKDF2", salt: salt, iterations: ITER, hash: "SHA-256" },
                                            km, { name: "AES-GCM", length: 256 }, false, ["decrypt"]);
    var gz = await crypto.subtle.decrypt({ name: "AES-GCM", iv: iv }, key, ct);
    var text = await new Response(new Blob([gz]).stream().pipeThrough(new DecompressionStream("gzip"))).text();
    return JSON.parse(text);
  }


  // ---- table shading: numbers in tables get a background whose depth tracks the value ----
  // Per column when columns hold different quantities; one scale for the whole table when it is a
  // grid of one quantity (same unit, comparable size). Signed data: two hues around zero. Wide
  // ranges (> 30x): log scale. A cell is shaded if it is one number (unit allowed) or a range a–b
  // (at its midpoint); "a / b" pairs are left alone, as are parameter columns (n_T, f_CN, angles).
  // Opt out per table with class "no-heat"; force a
  // mode with data-heat="table|cols|none"; skip columns with data-heat-skip="0,2".
  // A cell's value: one number (unit, ×, ±, "(note)" allowed), a range a–b (its midpoint) or h:mm:ss.
  function cellNum(t) {
    t = t.replace(/\u2212/g, "-").replace(/\s+/g, " ").trim();
    var m = t.match(/^(\d+):(\d\d):(\d\d)$/), f = function (x) { return parseFloat(x.replace(/,/g, "")); };
    if (m) return { v: +m[1] * 3600 + +m[2] * 60 + +m[3], u: "hms" };
    if ((m = t.match(RE_ONE))) return { v: f(m[2]), u: m[3] || (m[1] ? "×" : "") };
    if ((m = t.match(RE_RANGE)) && f(m[3]) >= f(m[2]))
      return { v: (f(m[2]) + f(m[3])) / 2, u: m[4] || (m[1] ? "×" : ""), mid: true };
    return null;
  }
  function grid(tbl) {
    var rows = [], occ = [];
    Array.prototype.forEach.call(tbl.rows, function (tr, r) {
      occ[r] = occ[r] || [];
      var c = 0, cells = [];
      Array.prototype.forEach.call(tr.cells, function (td) {
        while (occ[r][c]) c++;
        var rs = td.rowSpan || 1, cs = td.colSpan || 1;
        for (var i = 0; i < rs; i++) { occ[r + i] = occ[r + i] || []; for (var j = 0; j < cs; j++) occ[r + i][c + j] = 1; }
        cells.push({ el: td, c: c, cs: cs, th: td.tagName === "TH" });
        c += cs;
      });
      rows.push(cells);
    });
    return rows;
  }
  function headText(h, dropSub) {
    if (!h) return "";
    var c = h.cloneNode(true);
    if (dropSub) c.querySelectorAll("sub,sup").forEach(function (e) { e.remove(); });
    return c.textContent;
  }
  function heatTable(tbl) {
    var mode = tbl.getAttribute("data-heat") || "auto";
    if (mode === "none") return;
    var skip = {}; (tbl.getAttribute("data-heat-skip") || "0").split(",").forEach(function (k) { skip[+k] = 1; });
    var cols = {}, head = {};
    grid(tbl).forEach(function (cells) {
      if (cells.every(function (x) { return x.th; })) {                 // header / section row
        cells.forEach(function (x) { if (x.cs === 1) head[x.c] = x.el; });
        return;
      }
      cells.forEach(function (x) {
        if (x.th || x.cs > 1 || skip[x.c]) return;
        var col = cols[x.c] = cols[x.c] || { cells: [], n: 0 };
        col.n++;
        var p = cellNum(x.el.textContent);
        if (p && isFinite(p.v)) col.cells.push({ el: x.el, v: p.v, u: p.u, mid: p.mid });
      });
    });
    var cand = Object.keys(cols).map(function (k) {
      var col = cols[k], h = head[k];
      col.vs = col.cells.map(function (x) { return x.v; });
      var d = {}; col.vs.forEach(function (v) { d[v] = 1; }); col.distinct = Object.keys(d).length;
      col.u = col.cells.length ? col.cells[0].u : "";
      // a grid column: its header is a parameter value (48, +3 h, C = 5, ×1.41), not a quantity name
      var hs = headText(h, true).replace(/\s+/g, " ").trim();
      col.matrix = /\d/.test(hs) && hs.length <= 12;
      // a parameter column (a setting, not a result): an input symbol as header (n_T, f_CN, N, S (B)),
      // an angle, or only two integer values
      var ht = headText(h, false).replace(/\(.*?\)/g, "").replace(/\s+/g, "");
      col.param = (h && !col.matrix && /^(nT|nS|fCN|nCN|Lt|N|S|C|u|R|k)$/.test(ht)) ||
                  col.u === "°" ||
                  (col.vs.length && col.vs.every(function (v) { return v === Math.round(v) && v >= 1990 && v <= 2100; }));
      // only two integer values (S = 1,140 / 11,400; L_t = 1 / 2): a setting, unless the table is a grid
      col.twoInts = !col.matrix && col.distinct <= 2 && col.cells.length > 2 && col.vs.every(function (v) { return v === Math.round(v); });
      return col;
    }).filter(function (col) { return col.cells.length && col.cells.length >= 0.5 * col.n && !col.param; });
    var grid_ = cand.filter(function (c) { return c.matrix; });
    var whole = mode === "table", shared = false, num, groups;
    if (mode !== "cols" && grid_.length >= 2) {
      // a grid of one quantity: join the other columns of the same unit (e.g. "uncapped" next to C = 5 ... 50)
      var nu = {}, u = grid_[0].u;
      grid_.forEach(function (c) { nu[c.u] = (nu[c.u] || 0) + 1; if (nu[c.u] > nu[u]) u = c.u; });   // the majority unit
      num = cand.filter(function (c) { return c.u === u; });
      whole = true;
    } else {
      num = cand.filter(function (c) { return c.cells.length >= 3 && c.distinct > 1 && !c.twoInts; });
      if (mode === "auto") {
        // columns of one quantity share a scale: same unit, same sign, medians within 10x
        num.forEach(function (c) {
          c.sg = c.vs.some(function (v) { return v < 0; }) ? (c.vs.some(function (v) { return v > 0; }) ? 0 : -1) : 1;
          var srt = c.vs.map(Math.abs).sort(function (p, q) { return p - q; }); c.med = srt[srt.length >> 1];
        });
        var clusters = [];
        num.slice().sort(function (p, q) { return p.med - q.med; }).forEach(function (c) {
          var k = clusters.filter(function (g) { return g.u === c.u && g.sg === c.sg && g.lo > 0 && c.med / g.lo < 10; })[0];
          if (k) k.cols.push(c); else clusters.push({ u: c.u, sg: c.sg, lo: c.med, cols: [c] });
        });
        groups = clusters.map(function (g) { return g.cols.reduce(function (acc, c) { return acc.concat(c.cells); }, []); });
        whole = clusters.length === 1 && num.length > 1;
        shared = !whole && clusters.some(function (g) { return g.cols.length > 1; });
      }
    }
    if (!num.length) return;
    groups = whole ? [num.reduce(function (acc, c) { return acc.concat(c.cells); }, [])]
                   : (groups || num.map(function (c) { return c.cells; }));
    var anyLog = false, anyDiv = false, anyMid = false, shaded = 0;
    groups.forEach(function (g) {
      var vs = g.map(function (x) { return x.v; });
      var lo = Math.min.apply(null, vs), hi = Math.max.apply(null, vs);
      var m = Math.max(Math.abs(lo), Math.abs(hi));
      if (!(hi - lo > 0.01 * m)) return;                                  // (near) constant: leave plain
      var div = lo < 0 && hi > 0, log = !div && lo > 0 && hi / lo >= 30;
      anyLog = anyLog || log; anyDiv = anyDiv || div;
      g.forEach(function (x) {
        var t, hue = "56,120,220";
        if (div) { t = Math.abs(x.v) / m; if (x.v > 0) hue = "225,120,40"; }
        else if (log) t = (Math.log(x.v) - Math.log(lo)) / (Math.log(hi) - Math.log(lo));
        else t = (x.v - lo) / (hi - lo);
        x.el.style.setProperty("--heat", "rgba(" + hue + "," + (0.04 + 0.5 * t).toFixed(3) + ")");
        x.el.classList.add("heat"); shaded++;
        anyMid = anyMid || x.mid;
        x.el.title = x.el.title || ((x.mid ? "midpoint of the range; " : "") +
          (div ? (x.v < 0 ? "negative" : "positive") + ", " + Math.round(100 * t) + "% of the largest magnitude"
               : Math.round(100 * t) + "% of the way from smallest to largest" + (log ? " (log scale)" : "")));
      });
    });
    if (!shaded) return;
    var note = document.createElement("div");
    note.className = "heat-note";
    note.innerHTML = "<i" + (anyDiv ? " class=\"div\"" : "") + "></i>Shading " +
      (whole ? "uses one scale for the whole table" : shared ? "uses one scale per quantity (columns with the same unit and size share it)" : "is per column") +
      (anyDiv ? "; blue below zero, orange above" : "; darker = larger") +
      (anyLog ? "; log scale where values span &gt; 30×" : "") +
      (anyMid ? "; a range is shaded at its midpoint" : "") +
      ". <a href=\"#\" data-heat-toggle></a>";
    tbl.parentNode.insertBefore(note, tbl.nextSibling);
  }
  function heat(scope) {
    scope.querySelectorAll("table").forEach(function (t) {
      if (t.closest(".no-heat, #am, #tm")) return;
      try { heatTable(t); } catch (e) { /* leave the table plain */ }
    });
    var off = false; try { off = localStorage.getItem(HEAT_OFF) === "1"; } catch (e) { /* ignore */ }
    function apply() {
      scope.classList.toggle("heat-off", off);
      scope.querySelectorAll("[data-heat-toggle]").forEach(function (a) { a.textContent = off ? "Turn shading on" : "Turn shading off"; });
    }
    scope.addEventListener("click", function (e) {
      if (!e.target.matches("[data-heat-toggle]")) return;
      e.preventDefault(); off = !off;
      try { localStorage.setItem(HEAT_OFF, off ? "1" : "0"); } catch (x) { /* ignore */ }
      apply();
    });
    apply();
  }

  function show(p) {
    root.innerHTML = p.html;
    (p.js || []).forEach(function (code) {
      var s = document.createElement("script");
      s.textContent = code;
      document.body.appendChild(s);
    });
    // a "lock" link clears the session password
    root.querySelectorAll("[data-phd-lock]").forEach(function (a) {
      a.addEventListener("click", function (e) {
        e.preventDefault();
        try { sessionStorage.removeItem(KEY); } catch (x) { /* ignore */ }
        location.reload();
      });
    });
    heat(root);
    if (location.hash) {
      var el = document.getElementById(location.hash.slice(1));
      if (el) el.scrollIntoView();
    }
  }

  // GoatCounter event: this notebook page was opened (not just its password box seen).
  // The counter script loads async, so wait for it briefly; no counter, nothing sent.
  function countUnlock(tries) {
    tries = tries || 0;
    var gc = window.goatcounter;
    if (gc && gc.count) { gc.count({ path: "unlocked: " + location.pathname, title: document.title, event: true }); return; }
    if (tries < 20) setTimeout(function () { countUnlock(tries + 1); }, 250);
  }

  async function attempt(pw, quiet) {
    btn.disabled = true; btn.textContent = "Decrypting…"; err.textContent = "";
    try {
      var p = await unlock(pw);
      try { sessionStorage.setItem(KEY, pw); } catch (e) { /* storage blocked: fine */ }
      show(p);
      countUnlock();
    } catch (e) {
      try { sessionStorage.removeItem(KEY); } catch (x) { /* ignore */ }
      btn.disabled = false; btn.textContent = "Open";
      if (!quiet) err.textContent = e && e.name === "OperationError" ? "Wrong password." : "Could not open the page.";
    }
  }

  form.addEventListener("submit", function (e) { e.preventDefault(); attempt(input.value, false); });

  var saved = null;
  try { saved = sessionStorage.getItem(KEY); } catch (e) { /* ignore */ }
  if (saved) attempt(saved, true);
})();
