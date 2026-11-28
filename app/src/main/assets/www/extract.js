/*
 * Reads a product's nutrition values (per 100 g) from the web page that is open in the app's browser,
 * usually the manufacturer's product page. The app runs this inside that page when you tap
 * "use the values on this page"; it returns JSON text:
 * { ok, k, p, c, f, g, per, name, host, url }  (ok = all four values were found; g = serving size in grams, if written;
 * per = 'serving' when the page gave the values per serving only, like an American label, and they were turned into 100 g;
 * per = 'servingOnly' when they are per serving and the page gives no serving weight: then no values are returned;
 * sure = the page itself says the values are per 100 g).
 * Loaded in the app itself (window.__FD_LABEL_API set first), it only adds window.FDLabel.fromText(text),
 * which reads the same values from the text of a photographed label.
 */
(function () {
  function num(s) { return parseFloat(String(s).replace(',', '.')); }
  var NUM = /(\d+(?:[.,]\d+)?)/;
  var KCAL_AFTER = /(\d+(?:[.,]\d+)?)\s*(?:kcal|קק["״'׳]?ל|קלוריות|קילו[\s-]*קלוריות)/i;
  var KJ = /(קילו[\s-]*ג['׳]?(?:או|ו)ל|ק["״]?ג['׳]?|kj\b|kilojoule)/i;
  // "סך השומנים", "סה"כ פחמימות", "חלבונים", ...: also with the article ה and slightly misread endings
  var LABELS = {
    k: /(^|[\s(|])(אנרג[א-ת]*|קלורי[א-ת]*|ערך\s*קלורי|energy|calories)/i,
    p: /(^|[\s(|])(ה?חלבו[א-ת]*|proteins?)(?![a-z])/i,
    c: /(^|[\s(|])((?:סה["״]?כ|סך)\s*ה?פחמי[א-ת]*|ה?פחמי[א-ת]*|carbohydrates?|total\s*carb)/i,
    f: /(^|[\s(|])((?:סה["״]?כ|סך)\s*ה?שומנ[א-ת]*|ה?שומנ[א-ת]*|ה?שומן|total\s*fat|fats?)(?![a-z])/i,
  };
  // lines about a part of the fat or the carbs ("saturated", "sugars"), not the total
  var NOT = {
    k: /^$/,
    p: /^$/,
    c: /(סוכר|sugars|polyol|כהלים)/i,
    f: /(רוו|טראנס|trans|saturat|כולסטרול|cholest|חומצות|בלתי|unsatur)/i,
  };
  // "of which ..." before the name: a part ("מתוכם שומן רווי"); after it ("סך השומנים, מתוכם:") the line is still the total
  var PART = /(מתוכ|of which)/i;
  function skip(key, line, m) { return NOT[key].test(line) || PART.test(line.slice(0, m.index + m[0].length)); }
  var SECTION = /(ערכים\s*תזונתיים|ערך\s*תזונתי|סימון\s*תזונתי|מידע\s*תזונתי|תכולה\s*תזונתית|nutrition(?:al)?\s*(?:facts|values|information|info)?)/i;

  function linesOf(text) {
    return String(text || '').split(/\n+/).map(function (l) { return l.replace(/\s+/g, ' ').trim(); }).filter(Boolean);
  }
  /** Every element without child elements, in page order: also finds tables hidden in closed tabs. */
  function leafLines() {
    var out = [];
    var all = document.body ? document.body.getElementsByTagName('*') : [];
    for (var i = 0; i < all.length; i++) {
      var el = all[i];
      if (/^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE|SVG|PATH)$/i.test(el.tagName)) continue;
      if (el.tagName === 'TR') { // a table row as one line: "חלבונים 11 27.5"
        var cells = [];
        for (var j = 0; j < el.children.length; j++) cells.push(el.children[j].textContent);
        out.push(cells.join(' '));
        continue;
      }
      if (el.closest && el.closest('tr')) continue;
      if (el.children.length === 0 && el.textContent) out.push(el.textContent);
    }
    return linesOf(out.join('\n'));
  }
  /** The part of the page about nutrition, when the page names it. */
  function section(lines) {
    for (var i = 0; i < lines.length; i++) if (SECTION.test(lines[i])) return lines.slice(i, i + 80);
    return lines;
  }
  function energy(line, labelEnd) {
    var rest = line.slice(labelEnd);
    var m = rest.match(KCAL_AFTER);
    if (m) return num(m[1]);
    var lab = line.slice(0, labelEnd + 14);
    // "אנרגיה (קילוג'ול)" alone: kJ, turned into kcal
    var n = rest.match(NUM);
    if (!n) return null;
    if (KJ.test(lab) && !/קלורי|kcal|קק/i.test(lab)) return Math.round(num(n[1]) / 4.184);
    return num(n[1]);
  }
  // "about 99 kcal in a slice", "113 kcal per 30g serving": calories of a piece, not the table's energy row
  var ENERGY_ROW = /(אנרג|energy|ערך\s*קלורי)/i;
  var PER_UNIT = /(בפרוסה|לפרוסה|ליחידה|ביחידה|בכוס|בשקית|בגביע|למנה|per\s*(?:slice|serving|portion|bar|piece|cup|pack))/i;
  /** kJ only on this line ("ENERGY 1604kJ"), and the kcal on the next one, in a row without a name ("378kcal", "- 378 kcal"). */
  function kcalBelow(lines, i) {
    for (var j = 1; j <= 2 && i + j < lines.length; j++) {
      var nx = lines[i + j];
      if (!/^[\s\-–—|]*\d/.test(nx)) break;
      var e = nx.match(KCAL_AFTER);
      if (e) return num(e[1]);
    }
    return null;
  }
  function kjOnly(text) { return KJ.test(text) && !/kcal|קק["״'׳]?ל|קלורי/i.test(text); }
  function find(lines, key) {
    // energy: the row named "energy" first; a line that only says "calories" (maybe of one slice) is the second choice
    if (key === 'k') {
      var first = findIn(lines, key, function (l) { return ENERGY_ROW.test(l); });
      return first != null ? first : findIn(lines, key, function (l) { return !PER_UNIT.test(l); });
    }
    return findIn(lines, key, null);
  }
  function findIn(lines, key, want) {
    for (var i = 0; i < lines.length; i++) {
      var line = lines[i];
      var m = line.match(LABELS[key]);
      if (!m || skip(key, line, m)) continue;
      if (want && !want(line)) continue;
      var end = m.index + m[0].length;
      var v = null;
      if (key === 'k') {
        v = energy(line, end);
        if (v != null && kjOnly(line)) { var kb = kcalBelow(lines, i); if (kb != null) v = kb; }
      }
      else { var n = line.slice(end).match(NUM); if (n) v = num(n[1]); }
      // the number before the name, on the same line: "579 אנרגיה (קלוריות)"
      if (v == null) { var b = line.slice(0, m.index).match(/(\d+(?:[.,]\d+)?)\s*$/); if (b) v = num(b[1]); }
      // the number is in the next cell: "חלבונים" then "11"
      for (var j = 1; v == null && j <= 3 && i + j < lines.length; j++) {
        var nx = lines[i + j];
        if (!/^\s*\d/.test(nx)) { if (/[א-תa-z]{3}/i.test(nx) && !/^(גרם|ג['׳]|g|מ["״]?ג|mg|kcal|קק["״]?ל|קלוריות)/i.test(nx)) break; continue; }
        if (key === 'k') { var e = nx.match(KCAL_AFTER); v = e ? num(e[1]) : num(nx.match(NUM)[1]); }
        else v = num(nx.match(NUM)[1]);
      }
      if (v != null && isFinite(v)) return v;
    }
    return null;
  }
  function read(lines) {
    var s = section(lines);
    var o = {};
    ['k', 'p', 'c', 'f'].forEach(function (k) { o[k] = find(s, k); if (o[k] == null && s !== lines) o[k] = find(lines, k); });
    return o;
  }
  function good(o) {
    return o.k != null && o.k > 0 && o.k < 950 && ['p', 'c', 'f'].every(function (k) { return o[k] != null && o[k] >= 0 && o[k] <= 100; });
  }
  function count(o) { return ['k', 'p', 'c', 'f'].filter(function (k) { return o[k] != null; }).length; }
  // the serving size: "גודל מנה: 30 גרם", "מנה = 390 מ"ל", "Serving size 1 bar (60g)"
  var SERVING = /(גודל\s*(?:ה)?מנה|מנה\s*(?:של|=)|serving\s*size)[\s\S]{0,30}?(\d+(?:[.,]\d+)?)\s*(גרם|ג['׳]|gr?\b|מ["״]?ל|ml)/i;
  // the page names a "100 g" column / says "per 100 g"; or it gives values per serving (an American label)
  var HAS100 = /((?:^|[^\d.,])100\s*(?:g\b|gr\b|ml\b|grams?|גרם|גר['׳]?|ג['׳]|מ["״]?ל|מיליליטר)|ל\s*-?\s*100|per\s*100)/i;
  var PERSERV = /(amount\s*per\s*serving|%\s*daily\s*value|\bper\s*serving\b|\bper\s*portion\b)/i;
  var COL100 = /((?:^|[^\d.,])100\s*(?:g\b|gr\b|ml\b|grams?|גרם|גר['׳]?|ג['׳]|מ["״]?ל|מיליליטר)|ל\s*-?\s*100|per\s*100|^\s*100\s*$)/i;
  function cellText(c) { return String(c.textContent || '').replace(/\s+/g, ' ').trim(); }
  function cellValue(key, name, m, text) {
    if (key === 'k') return energy(name + ' ' + text, m.index + m[0].length);
    var n = text.match(NUM);
    return n ? num(n[1]) : null;
  }
  /** A real table whose header names a "100 g" column (ל-100 גרם, 100 מ"ל, Per 100 g, or just 100):
   *  the values from that column, also when the serving column comes first. */
  var SERV_COL = /(למנה|^\s*מנה|per\s*(?:serving|portion|pack|bar|slice)|^\s*serving)/i;
  /** A table whose header names only a serving column ("למנה", "Per serving") and no "100 g" one: its values
   *  are per serving. They come back marked servingOnly; the caller turns them into 100 g or refuses them. */
  function fromTables() {
    var best = {}, serving = null;
    var tables = document.getElementsByTagName('table');
    for (var t = 0; t < tables.length; t++) {
      var rows = tables[t].rows;
      if (!rows || rows.length < 3) continue;
      var col = -1, scol = -1;
      for (var r = 0; r < rows.length && r < 5 && col < 0; r++) {
        var cs = rows[r].cells;
        if (!cs.length || ROW.test(cellText(cs[0]))) continue; // a row of values, not the header
        for (var c = 1; c < cs.length; c++) {
          if (COL100.test(cellText(cs[c]))) { col = c; break; }
          if (scol < 0 && SERV_COL.test(cellText(cs[c]))) scol = c;
        }
      }
      var only = col < 1 && scol >= 1;
      if (only) col = scol;
      if (col < 1) continue;
      var o = {};
      for (var r2 = 0; r2 < rows.length; r2++) {
        var cells = rows[r2].cells;
        if (cells.length <= col) continue;
        var name = cellText(cells[0]);
        for (var q = 0; q < 4; q++) {
          var key = 'kpcf'.charAt(q);
          if (o[key] != null) continue;
          var m = name.match(LABELS[key]);
          if (!m || skip(key, name, m)) continue;
          var v = cellValue(key, name, m, cellText(cells[col]));
          // "ENERGY | 1604kJ" and the kcal in the next row, whose name is empty or "-"
          if (key === 'k' && v != null && kjOnly(name + ' ' + cellText(cells[col])) && r2 + 1 < rows.length) {
            var nc = rows[r2 + 1].cells;
            if (nc.length > col && /^[\s\-–—]*$/.test(cellText(nc[0]))) { var e2 = cellText(nc[col]).match(KCAL_AFTER); if (e2) v = num(e2[1]); }
          }
          if (v != null && isFinite(v)) o[key] = v;
        }
      }
      if (only) { if (!serving && count(o) >= 3) { o.servingOnly = true; serving = o; } continue; }
      if (good(o)) return o;
      if (count(o) > count(best)) best = o;
    }
    return count(best) >= 3 ? best : (serving || best);
  }

  // names of every row a nutrition table may have, so a table read column by column can be matched up
  var ROW = /(אנרג|קלורי|חלבו|פחמי|סוכר|שומנ|שומן|רוו|טראנס|כולסטרול|נתרן|סיבים|סידן|מלח|ויטמין|ברזל|אשלגן|energy|calor|protein|carb|sugar|fat|satur|trans|cholest|sodium|fib(?:er|re)|salt|calcium)/i;
  var NUMLINE = /^\s*(\d+(?:[.,]\d+)?)(?:\s*(?:גרם|ג['׳]|מ["״]?ג|קק["״]?ל|קלוריות|g|mg|kcal))?(?:\s+\d+(?:[.,]\d+)?(?:\s*(?:גרם|ג['׳]|מ["״]?ג|g|mg))?)?\s*$/i;
  /** The reader sometimes gives all the row names, then all the numbers: match them by order. */
  function byColumns(lines, a) {
    var rows = [], nums = [];
    lines.forEach(function (l) {
      if (ROW.test(l) && !/\d/.test(l)) rows.push(l);
      else { var m = l.match(NUMLINE); if (m) nums.push(num(m[1])); }
    });
    if (rows.length < 3 || nums.length < rows.length) return a;
    var clean = nums.length === rows.length || nums.length === 2 * rows.length;
    var o = clean ? {} : { k: a.k, p: a.p, c: a.c, f: a.f };
    ['k', 'p', 'c', 'f'].forEach(function (k) {
      if (o[k] != null) return;
      for (var i = 0; i < rows.length; i++) { var m = rows[i].match(LABELS[k]); if (m && !skip(k, rows[i], m)) { o[k] = nums[i]; break; } }
    });
    return o;
  }
  /** Values from plain text (a photographed label read by OCR). */
  function fromText(text) {
    var t = String(text || '').replace(/[|]/g, ' ');
    var a = read(linesOf(t));
    var b = byColumns(section(linesOf(t)), a);
    if (count(b) >= count(a)) a = b;
    ['p', 'c', 'f'].forEach(function (k) { if (a[k] != null && (a[k] < 0 || a[k] > 100)) a[k] = null; });
    if (a.k != null && (a.k <= 0 || a.k >= 950)) a.k = null;
    var sv = t.match(SERVING);
    a.g = sv ? num(sv[2]) : null;
    a.ok = good(a);
    return a;
  }
  if (typeof window !== 'undefined' && window.__FD_LABEL_API) { window.FDLabel = { fromText: fromText }; return ''; }

  try {
    var all = (document.body ? document.body.innerText : '');
    var lines = linesOf(all);
    var a = fromTables(); // a table with a "100 g" column: that column
    var servingOnly = !!a.servingOnly;
    var col100 = !servingOnly && good(a);
    if (!col100 && !servingOnly) {
      var t1 = read(lines);
      if (count(t1) >= count(a)) a = t1;
      if (!good(a)) {
        var b = read(leafLines());
        if (good(b) || count(b) > count(a)) a = b;
      }
    }
    var sv = all.match(SERVING);
    var g = sv ? num(sv[2]) : null;
    // values per serving only (an American label: "Amount per serving", "% Daily Value"): turned into 100 g
    var per = '';
    var sec = section(lines).join('\n');
    if (servingOnly || (!col100 && PERSERV.test(sec) && !HAS100.test(sec))) {
      if (g > 0 && g < 1000) {
        ['k', 'p', 'c', 'f'].forEach(function (k) { if (a[k] != null) a[k] = Math.round(a[k] * 1000 / g) / 10; });
        per = 'serving';
      } else if (servingOnly) {
        // per serving, and the page doesn't say how much a serving weighs: these are not values per 100 g
        a = {}; per = 'servingOnly';
      }
    }
    // whether the page itself says the values are per 100 g (a "100 g" column, or "per 100 g" by the table)
    var sure = col100 || per === 'serving' || HAS100.test(sec);
    ['p', 'c', 'f'].forEach(function (k) { if (a[k] != null && (a[k] < 0 || a[k] > 100)) a[k] = null; });
    if (a.k != null && (a.k <= 0 || a.k >= 950)) a.k = null;
    var h1 = document.querySelector('h1');
    var og = document.querySelector('meta[property="og:title"]');
    var name = (h1 && h1.textContent.trim()) || (og && og.getAttribute('content')) || document.title || '';
    name = name.replace(/\s+/g, ' ').split(/\s[|–—-]\s/)[0].trim().slice(0, 80);
    return JSON.stringify({
      ok: good(a), k: a.k, p: a.p, c: a.c, f: a.f, g: g, per: per, sure: sure,
      name: name, host: location.hostname.replace(/^www\./, ''), url: location.href,
    });
  } catch (e) {
    return JSON.stringify({ ok: false, err: String(e) });
  }
})();
