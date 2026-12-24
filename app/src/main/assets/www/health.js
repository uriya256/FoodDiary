/**
 * Health measurements and blood tests: the user's own numbers, kept on the phone with the rest of the diary.
 * The app does not judge a value. The only range it shows is the one printed by the user's own lab.
 *
 * db.health = { entries: [{ id, key, date, v, v2?, unit?, lo?, hi?, src? }], custom: { key: { name, unit, kind } } }
 * One value per measurement per day; saving again for the same day replaces it.
 */
const HL_DEFS = [
  { key: 'bp', kind: 'vital', he: 'לחץ דם', en: 'Blood pressure', unit: 'mmHg', two: true },
  { key: 'pulse', kind: 'vital', he: 'דופק במנוחה', en: 'Resting heart rate', unit: ['פעימות בדקה', 'bpm'], min: 25, max: 230 },
  { key: 'sugar', kind: 'vital', he: 'סוכר (מד סוכר ביתי)', en: 'Glucose (home meter)', unit: 'mg/dL', min: 20, max: 700 },
  { key: 'waist', kind: 'vital', he: 'היקף מותניים', en: 'Waist', unit: ['ס״מ', 'cm'], min: 30, max: 250 },
  { key: 'fat', kind: 'vital', he: 'אחוז שומן', en: 'Body fat', unit: '%', min: 2, max: 75 },
  { key: 'sleep', kind: 'vital', he: 'שעות שינה', en: 'Sleep', unit: ['שעות', 'hours'], min: 0.5, max: 24 },
  { key: 'glucose', kind: 'blood', he: 'גלוקוז', en: 'Glucose', unit: 'mg/dL' },
  { key: 'hba1c', kind: 'blood', he: 'המוגלובין מסוכרר (HbA1c)', en: 'HbA1c', unit: '%' },
  { key: 'chol', kind: 'blood', he: 'כולסטרול כללי', en: 'Total cholesterol', unit: 'mg/dL' },
  { key: 'ldl', kind: 'blood', he: 'כולסטרול LDL', en: 'LDL cholesterol', unit: 'mg/dL' },
  { key: 'hdl', kind: 'blood', he: 'כולסטרול HDL', en: 'HDL cholesterol', unit: 'mg/dL' },
  { key: 'tg', kind: 'blood', he: 'טריגליצרידים', en: 'Triglycerides', unit: 'mg/dL' },
  { key: 'hb', kind: 'blood', he: 'המוגלובין', en: 'Hemoglobin', unit: 'g/dL' },
  { key: 'ferritin', kind: 'blood', he: 'פריטין', en: 'Ferritin', unit: 'ng/mL' },
  { key: 'iron', kind: 'blood', he: 'ברזל', en: 'Iron', unit: 'µg/dL' },
  { key: 'b12', kind: 'blood', he: 'ויטמין B12', en: 'Vitamin B12', unit: 'pg/mL' },
  { key: 'vitd', kind: 'blood', he: 'ויטמין D', en: 'Vitamin D', unit: 'ng/mL' },
  { key: 'folate', kind: 'blood', he: 'חומצה פולית', en: 'Folic acid', unit: 'ng/mL' },
  { key: 'tsh', kind: 'blood', he: 'TSH (בלוטת התריס)', en: 'TSH (thyroid)', unit: 'mIU/L' },
  { key: 'creat', kind: 'blood', he: 'קריאטינין', en: 'Creatinine', unit: 'mg/dL' },
  { key: 'alt', kind: 'blood', he: 'ALT (GPT)', en: 'ALT (GPT)', unit: 'U/L' },
  { key: 'ast', kind: 'blood', he: 'AST (GOT)', en: 'AST (GOT)', unit: 'U/L' },
  { key: 'crp', kind: 'blood', he: 'CRP', en: 'CRP', unit: 'mg/L' },
  { key: 'uric', kind: 'blood', he: 'חומצה אורית', en: 'Uric acid', unit: 'mg/dL' },
  { key: 'wbc', kind: 'blood', he: 'תאי דם לבנים (WBC)', en: 'White blood cells (WBC)', unit: 'K/µL' },
  { key: 'plt', kind: 'blood', he: 'טסיות (PLT)', en: 'Platelets (PLT)', unit: 'K/µL' },
];
const HL_KINDS = [['vital', 'מדדים', 'Measurements'], ['blood', 'בדיקות דם', 'Blood tests']];

/* ---------- data ---------- */
/** Whatever does not have the right shape is dropped, so a bad backup can never break the screen. */
function hlClean(h) {
  const obj = (x) => !!x && typeof x === 'object' && !Array.isArray(x);
  const out = { entries: [], custom: {} };
  if (!obj(h)) return out;
  if (obj(h.custom)) for (const k of Object.keys(h.custom)) { const c = h.custom[k]; if (obj(c) && typeof c.name === 'string' && c.name.trim()) out.custom[k] = { name: c.name.trim().slice(0, 40), unit: typeof c.unit === 'string' ? c.unit.slice(0, 16) : '', kind: c.kind === 'vital' ? 'vital' : 'blood' }; }
  const num = (x) => typeof x === 'number' && isFinite(x);
  if (Array.isArray(h.entries)) for (const e of h.entries) {
    if (!obj(e) || typeof e.key !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(e.date || '') || !num(e.v)) continue;
    const x = { id: typeof e.id === 'string' ? e.id : 'h' + uid(), key: e.key, date: e.date, v: e.v };
    if (num(e.v2)) x.v2 = e.v2;
    if (typeof e.unit === 'string' && e.unit) x.unit = e.unit.slice(0, 16);
    if (num(e.lo)) x.lo = e.lo;
    if (num(e.hi)) x.hi = e.hi;
    if (e.src === 'photo') x.src = 'photo';
    out.entries.push(x);
  }
  return out;
}
function hlDb() { if (!db.health || !Array.isArray(db.health.entries) || !db.health.custom) db.health = hlClean(db.health); return db.health; }
/** show: the card on Today (on unless switched off); ai: the chat may see the values (off unless switched on). */
function hlSet() { const s = db.settings; if (!s.health || typeof s.health !== 'object' || Array.isArray(s.health)) s.health = {}; return s.health; }
function hlDefs() {
  const c = hlDb().custom;
  return HL_DEFS.concat(Object.keys(c).map(k => ({ key: k, kind: c[k].kind, he: c[k].name, en: c[k].name, unit: c[k].unit || '', custom: true })));
}
function hlDef(key) { return hlDefs().find(d => d.key === key) || null; }
function hlName(d) { return LANG === 'en' ? d.en : d.he; }
function hlDefUnit(d) { return Array.isArray(d.unit) ? tr(d.unit[0], d.unit[1]) : (d.unit || ''); }
function hlUnit(d, e) { return (e && e.unit) || hlDefUnit(d); }
function hlSameUnit(a, b) { const n = (x) => String(x || '').toLowerCase().replace(/[\s.]/g, '').replace(/μ/g, 'µ'); return n(a) === n(b); }
/** A unit that is just the measurement's own one (in either language) is not stored, so it follows the app's language. */
function hlKeepUnit(d, unit) {
  const u = String(unit || '').trim().slice(0, 16);
  if (!u) return null;
  const own = Array.isArray(d.unit) ? d.unit : [d.unit || ''];
  return own.some(x => hlSameUnit(x, u)) ? null : u;
}
function hlList(key) { return hlDb().entries.filter(e => e.key === key).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0)); }
function hlNum(v) { return (Math.round(v * 100) / 100).toLocaleString(LANG === 'en' ? 'en-US' : 'he-IL', { maximumFractionDigits: 2 }); }
function hlVal(e) { return e.v2 != null ? `${hlNum(e.v)}/${hlNum(e.v2)}` : hlNum(e.v); }
/** Outside the range that the user's lab printed next to the result (the app has no ranges of its own). */
function hlOut(e) { return (e.lo != null && e.v < e.lo) || (e.hi != null && e.v > e.hi); }
function hlRange(e) { return e.lo != null && e.hi != null ? `${hlNum(e.lo)}–${hlNum(e.hi)}` : e.lo != null ? `≥ ${hlNum(e.lo)}` : e.hi != null ? `≤ ${hlNum(e.hi)}` : ''; }
function hlParse(x) { const s = String(x == null ? '' : x).replace(',', '.').trim(); if (!/^-?\d*\.?\d+$/.test(s)) return null; const n = parseFloat(s); return isFinite(n) ? n : null; }
function hlValid(d, v, v2) {
  if (d.two) return v >= 50 && v <= 280 && v2 >= 30 && v2 <= 180 && v2 < v;
  if (d.min != null) return v >= d.min && v <= d.max;
  return v >= 0 && v < 100000;   // a blood test can be 0; units differ too much between labs for tighter limits
}
/** Saves a value for a day (replacing that day's one). extra: { unit, lo, hi, src }; a key given as null is removed. */
function hlPut(key, date, v, v2, extra) {
  const h = hlDb();
  let e = h.entries.find(x => x.key === key && x.date === date);
  if (!e) { e = { id: 'h' + uid(), key, date }; h.entries.push(e); }
  e.v = v;
  if (v2 != null) e.v2 = v2; else delete e.v2;
  for (const k of Object.keys(extra || {})) { if (extra[k] == null || extra[k] === '') delete e[k]; else e[k] = extra[k]; }
  return e;
}
function hlNewCustom(name, unit, kind) {
  const nm = String(name || '').trim().slice(0, 40);
  if (!nm) return null;
  const same = hlDefs().find(d => d.he.toLowerCase() === nm.toLowerCase() || d.en.toLowerCase() === nm.toLowerCase());
  if (same) return same.key;
  const key = 'c_' + uid();
  hlDb().custom[key] = { name: nm, unit: String(unit || '').trim().slice(0, 16), kind: kind === 'vital' ? 'vital' : 'blood' };
  return key;
}
function hlRefresh() {
  if (sheetStack.find(s => s.id === 'hmetric')) replaceSheetBody('hmetric', hlMetricHtml());
  if (sheetStack.find(s => s.id === 'health')) replaceSheetBody('health', healthSheetHtml());
  render({ keepScroll: true });
}

/* ---------- Today card ---------- */
function healthCardHtml() {
  const all = hlDb().entries;
  let sub = tr('לחץ דם, סוכר, בדיקות דם ועוד', 'Blood pressure, glucose, blood tests and more');
  if (all.length) {
    const last = all.slice().sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0))[0];
    const d = hlDef(last.key);
    if (d) sub = `${esc(hlName(d))}: <bdi dir="ltr">${hlVal(last)}</bdi> · ${agoText(last.date)}`;
  }
  return `<section class="card wt-card" aria-label="${tr('מדדים ובדיקות דם', 'Health and blood tests')}">
    <div class="meal-head">
      <span class="meal-icon tone-health">${icon('pulse', 22)}</span>
      <div class="meal-title"><h2>${tr('מדדים ובדיקות דם', 'Health and blood tests')}</h2><div class="sub">${sub}</div></div>
      <button class="iconbtn tonal" data-act="openHealth" aria-label="${tr('פתיחת מדדים ובדיקות דם', 'Open health and blood tests')}">${icon(all.length ? 'chart' : 'plus')}</button>
    </div></section>`;
}

/* ---------- the main window ---------- */
function openHealth() { openSheet('health', healthSheetHtml(), { full: true, title: tr('מדדים ובדיקות דם', 'Health and blood tests') }); }
function healthSheetHtml() {
  const s = hlSet();
  let h = sheetHead(tr('מדדים ובדיקות דם', 'Health and blood tests')) + `<div class="body">
    <div class="row" style="gap:8px;flex-wrap:wrap">
      <button class="btn primary grow" data-act="hlAdd">${icon('plus', 18)}${tr('הוספת ערכים', 'Add values')}</button>
      <button class="btn grow" data-act="hlScan">${icon('camera', 18)}${tr('מצילום או מקובץ', 'From a photo or file')}</button>
    </div>
    <button class="btn block" data-act="openProgress">${icon('image', 18)}${tr('תמונות התקדמות', 'Progress photos')}</button>`;
  const defs = hlDefs();
  let any = false;
  for (const [kind, he, en] of HL_KINDS) {
    const rows = defs.map(d => ({ d, L: hlList(d.key) })).filter(x => x.L.length);
    const mine = rows.filter(x => x.d.kind === kind);
    if (!mine.length) continue;
    any = true;
    mine.sort((a, b) => (a.L[a.L.length - 1].date < b.L[b.L.length - 1].date ? 1 : -1));
    h += `<div class="section-t">${tr(he, en)}</div><div class="list">${mine.map(({ d, L }) => {
      const e = L[L.length - 1], p = L[L.length - 2];
      const sub = [P.displayDate(e.date)];
      if (p && hlSameUnit(hlUnit(d, p), hlUnit(d, e))) sub.push(tr(`קודם: `, `before: `) + `<bdi dir="ltr">${hlVal(p)}</bdi>`);
      return `<div class="li"><button class="grow linkrow" data-act="hlOpen" data-key="${esc(d.key)}"><span class="t">${esc(hlName(d))}</span><br><span class="s">${sub.join(' · ')}</span></button>
        <span class="hl-v"><b dir="ltr">${hlVal(e)}</b><span class="s">${esc(hlUnit(d, e))}</span></span>
        ${hlOut(e) ? `<span class="hl-out">${tr('מחוץ לטווח המעבדה', "outside the lab's range")}</span>` : ''}</div>`;
    }).join('')}</div>`;
  }
  if (!any) h += `<div class="empty-state">${icon('pulse', 36)}<b style="color:var(--text)">${tr('כאן נשמרים המדדים ותוצאות הבדיקות שלך', 'Your measurements and test results are kept here')}</b>
    <span class="small muted">${tr('אפשר להקליד ערכים, או לצלם את דף התוצאות ולתת לאפליקציה לקרוא אותו. לכל מדד נשמרת היסטוריה עם גרף.', 'Type values in, or take a photo of the results sheet and let the app read it. Each measurement keeps its history, with a chart.')}</span></div>`;
  h += `<div class="section-t">${tr('הגדרות', 'Settings')}</div>
    <div class="stack">
      <div class="row between"><span>${tr('שהצ׳אט יראה את המדדים והבדיקות', 'Let the chat see these values')}</span>${sw('hlAi', s.ai === true, tr('שיתוף המדדים עם הצ׳אט', 'Share the values with the chat'))}</div>
      <div class="small muted">${tr('כשזה דלוק, הערכים האחרונים נשלחים ל-Google Gemini עם כל הודעה בצ׳אט, כדי שהתשובות יתחשבו בהם. כשזה כבוי, הם לא יוצאים מהטלפון.', 'When this is on, your latest values are sent to Google Gemini with every chat message, so the answers can take them into account. When it is off, they never leave the phone.')}</div>
      <div class="row between"><span>${tr('הצג במסך "היום"', 'Show on Today')}</span>${sw('hlShow', s.show !== false, tr('הצג מדדים במסך היום', 'Show health on Today'))}</div>
    </div>
    <p class="small muted" style="margin:14px 0 0">${tr('המספרים כאן הם לתיעוד ולמעקב. האפליקציה לא מפרשת תוצאות ולא מחליפה רופא; "מחוץ לטווח" מסומן רק לפי הטווח שכתוב בדף של המעבדה שלך.', 'These numbers are a record for you to follow. The app does not interpret results and is no substitute for a doctor; "outside the range" is marked only by the range printed on your own lab sheet.')}</p>
  </div><footer><button class="btn primary big block" data-act="closeSheet">${tr('סיום', 'Done')}</button></footer>`;
  return h;
}

/* ---------- one measurement: chart, a value for a day, history ---------- */
const HLS = { key: null, date: null };
function hlOpenMetric(key) {
  if (!hlDef(key)) return;
  HLS.key = key; HLS.date = todayISO();
  const d = hlDef(key);
  openSheet('hmetric', hlMetricHtml(), { full: true, title: hlName(d) });
}
function hlChartHtml(d, L) {
  const last = L[L.length - 1];
  const same = L.filter(e => hlSameUnit(hlUnit(d, e), hlUnit(d, last)));
  if (same.length < 2) return '';
  const pts = same.map(e => ({ d: e.date, v: e.v }));
  const extra = d.two ? [{ pts: same.filter(e => e.v2 != null).map(e => ({ d: e.date, v: e.v2 })), color: 'var(--health)', dash: true }] : [];
  let h = lineChartSvg(pts, { color: 'var(--health)', extra, fmt: v => hlNum(Math.round(v * 10) / 10), minPad: d.kind === 'vital' ? 2 : 0.2, label: tr(`גרף ${hlName(d)}`, `${hlName(d)} chart`) });
  if (d.two) h += `<div class="small muted chart-leg"><i class="dash"></i>${tr('הקו המלא: הערך העליון (סיסטולי). המקווקו: התחתון (דיאסטולי).', 'Solid line: the upper value (systolic). Dashed: the lower one (diastolic).')}</div>`;
  if (same.length < L.length) h += `<div class="small muted">${tr(`הגרף מציג רק ערכים ב-${esc(hlUnit(d, last))}.`, `The chart shows only values in ${esc(hlUnit(d, last))}.`)}</div>`;
  return h;
}
function hlMetricHtml() {
  const d = hlDef(HLS.key);
  if (!d) return sheetHead('') + `<div class="body"></div>`;
  const L = hlList(d.key);
  const on = L.find(e => e.date === HLS.date);
  const last = L[L.length - 1];
  const from = on || last || {};
  const unit = hlUnit(d, on || last);
  const vIn = (name, val, ph, lab) => `<label class="field grow"><span>${lab}</span><input class="gnum" type="text" inputmode="decimal" autocomplete="off" data-hm="${name}" value="${val != null ? val : ''}" placeholder="${ph}"></label>`;
  let h = sheetHead(esc(hlName(d))) + `<div class="body">
    ${hlChartHtml(d, L)}
    <form class="hl-form" data-form="hmetric" autocomplete="off">
      <label class="field"><span>${tr('תאריך', 'Date')}</span><input type="date" data-hm="date" data-on="hlDate" value="${HLS.date}" max="${todayISO()}"></label>
      <div class="row hl-vals">
        ${d.two ? vIn('v', on ? on.v : null, '120', tr('עליון', 'Upper')) + vIn('v2', on ? on.v2 : null, '80', tr('תחתון', 'Lower')) : vIn('v', on ? on.v : null, last ? hlNum(last.v) : '', tr('ערך', 'Value'))}
        <label class="field hl-unit"><span>${tr('יחידה', 'Unit')}</span><input type="text" autocomplete="off" data-hm="unit" value="${esc(unit)}" maxlength="16" dir="ltr"></label>
      </div>
      ${d.kind === 'blood' ? `<div class="row hl-vals">
        ${vIn('lo', from.lo, '–', tr('טווח המעבדה: מ-', "The lab's range: from"))}${vIn('hi', from.hi, '–', tr('עד', 'to'))}
      </div><div class="small muted">${tr('הטווח כתוב בדף התוצאות ליד כל בדיקה, והוא משתנה ממעבדה למעבדה. אפשר להשאיר ריק.', 'The range is printed next to each test on the results sheet, and differs between labs. You can leave it empty.')}</div>` : ''}
      <button type="submit" class="btn primary block" style="min-height:48px">${icon('check', 18)}${on ? tr('עדכון הערך של היום הזה', "Update this day's value") : tr('שמירה', 'Save')}</button>
    </form>`;
  if (L.length) {
    const rev = L.slice().reverse();
    h += `<div class="section-t">${tr('כל הערכים', 'All values')}</div><div class="list">${rev.map(e => `<div class="li"><button class="grow linkrow" data-act="hlPick" data-date="${e.date}"><span class="t"><bdi dir="ltr">${hlVal(e)}</bdi> ${esc(hlUnit(d, e))}</span><br><span class="s">${P.weekdayName(e.date)}, ${P.displayDate(e.date)}${hlRange(e) ? ` · ${tr('טווח המעבדה', "lab's range")} <bdi dir="ltr">${hlRange(e)}</bdi>` : ''}</span></button>
      ${hlOut(e) ? `<span class="hl-out">${tr('מחוץ לטווח', 'outside the range')}</span>` : ''}
      <button class="iconbtn plain" data-act="hlDel" data-id="${esc(e.id)}" aria-label="${tr(`מחיקת הערך מ-${P.displayDate(e.date)}`, `Delete the value from ${P.displayDate(e.date)}`)}">${icon('trash', 18)}</button></div>`).join('')}</div>`;
  } else h += `<p class="small muted" style="margin:0">${tr('עוד אין ערכים. אחרי שני ערכים יופיע כאן גרף.', 'No values yet. After two values a chart shows here.')}</p>`;
  if (d.custom) h += `<button class="btn danger block" data-act="hlDelMetric">${icon('trash', 18)}${tr('מחיקת המדד הזה וכל הערכים שלו', 'Delete this measurement and all its values')}</button>`;
  return h + `</div><footer><button class="btn primary big block" data-act="closeSheet">${tr('סיום', 'Done')}</button></footer>`;
}
function hlMetricSubmit() {
  const d = hlDef(HLS.key);
  if (!d) return;
  const get = (n) => { const el = $(`#sheets [data-hm="${n}"]`); return el ? el.value : ''; };
  const date = /^\d{4}-\d{2}-\d{2}$/.test(get('date')) && get('date') <= todayISO() ? get('date') : todayISO();
  const v = hlParse(get('v')), v2 = d.two ? hlParse(get('v2')) : null;
  if (v == null || (d.two && v2 == null) || !hlValid(d, v, v2)) {
    toast(d.two ? tr('נא להזין את שני הערכים, למשל 120 ו-80', 'Enter both values, e.g. 120 and 80') : d.min != null ? tr(`נא להזין מספר בין ${d.min} ל-${d.max}`, `Enter a number between ${d.min} and ${d.max}`) : tr('נא להזין מספר', 'Enter a number'));
    return;
  }
  const lo = d.kind === 'blood' ? hlParse(get('lo')) : null, hi = d.kind === 'blood' ? hlParse(get('hi')) : null;
  if (lo != null && hi != null && lo > hi) { toast(tr('בטווח, המספר הראשון צריך להיות הקטן', 'In the range, the first number must be the smaller one')); return; }
  hlPut(d.key, date, v, v2, { unit: hlKeepUnit(d, get('unit')), lo, hi });
  HLS.date = date;
  save(); hlRefresh();
  toast(tr('הערך נשמר', 'Value saved'));
}

/* ---------- typing in several values for one day ---------- */
const HLA = { date: null };
function hlOpenAdd() { HLA.date = todayISO(); openSheet('hadd', hlAddHtml(), { full: true, title: tr('הוספת ערכים', 'Add values') }); }
function hlAddRow(d) {
  const lab = `<span class="grow"><span class="t">${esc(hlName(d))}</span><br><span class="s" dir="auto">${esc(hlDefUnit(d))}</span></span>`;
  const inp = (attr, ph, al) => `<input class="gnum" type="text" inputmode="decimal" autocomplete="off" ${attr}="${esc(d.key)}" placeholder="${ph}" aria-label="${esc(al)}">`;
  return `<div class="li hl-in${d.two ? ' two' : ''}" data-hlrow="${esc((d.he + ' ' + d.en).toLowerCase())}">${lab}${d.two ? inp('data-hl', '120', `${hlName(d)}, ${tr('עליון', 'upper')}`) + `<span aria-hidden="true">/</span>` + inp('data-hl2', '80', `${hlName(d)}, ${tr('תחתון', 'lower')}`) : inp('data-hl', '', hlName(d))}</div>`;
}
function hlAddHtml() {
  const defs = hlDefs();
  let h = sheetHead(tr('הוספת ערכים', 'Add values')) + `<div class="body">
    <div class="row hl-vals">
      <label class="field"><span>${tr('תאריך המדידה או הבדיקה', 'Date of the measurement or test')}</span><input type="date" data-hla="date" value="${HLA.date}" max="${todayISO()}"></label>
      <label class="field grow"><span>${tr('חיפוש', 'Search')}</span><input type="search" data-on="hlFilter" autocomplete="off" placeholder="${tr('למשל: כולסטרול', 'e.g. cholesterol')}"></label>
    </div>
    <div class="small muted">${tr('ממלאים רק את מה שיש. שורה ריקה לא נשמרת.', 'Fill in only what you have. An empty row is not saved.')}</div>`;
  for (const [kind, he, en] of HL_KINDS) h += `<div class="section-t" data-hlsec>${tr(he, en)}</div><div class="list">${defs.filter(d => d.kind === kind).map(hlAddRow).join('')}</div>`;
  h += `<div class="section-t">${tr('מדד או בדיקה שלא ברשימה', 'A measurement or test that is not on the list')}</div>
    <div class="row hl-vals wide">
      <label class="field grow"><span>${tr('שם', 'Name')}</span><input type="text" data-hlc="name" maxlength="40" autocomplete="off"></label>
      <label class="field hl-unit"><span>${tr('יחידה', 'Unit')}</span><input type="text" data-hlc="unit" maxlength="16" autocomplete="off" dir="ltr"></label>
      <label class="field"><span>${tr('סוג', 'Kind')}</span><select data-hlc="kind"><option value="blood">${tr('בדיקת דם', 'Blood test')}</option><option value="vital">${tr('מדד', 'Measurement')}</option></select></label>
      <button class="btn" data-act="hlNewMetric">${icon('plus', 18)}${tr('הוספה לרשימה', 'Add to the list')}</button>
    </div>
  </div><footer><button class="btn grow" data-act="closeSheet">${tr('ביטול', 'Cancel')}</button><button class="btn primary grow" data-act="hlAddSave">${icon('check', 18)}${tr('שמירה', 'Save')}</button></footer>`;
  return h;
}
/** What is typed in the rows now: { key: [v, v2] } (as text), so that drawing the window again keeps it. */
function hlTyped() {
  const o = {};
  $$('#sheets [data-hl]').forEach(el => { if (el.value.trim()) (o[el.dataset.hl] = o[el.dataset.hl] || ['', ''])[0] = el.value; });
  $$('#sheets [data-hl2]').forEach(el => { if (el.value.trim()) (o[el.dataset.hl2] = o[el.dataset.hl2] || ['', ''])[1] = el.value; });
  return o;
}
function hlAddSave() {
  const di = $('#sheets [data-hla="date"]');
  const date = di && /^\d{4}-\d{2}-\d{2}$/.test(di.value) && di.value <= todayISO() ? di.value : todayISO();
  const typed = hlTyped(), bad = [], ok = [];
  for (const key of Object.keys(typed)) {
    const d = hlDef(key);
    if (!d) continue;
    const v = hlParse(typed[key][0]), v2 = d.two ? hlParse(typed[key][1]) : null;
    if (v == null || (d.two && v2 == null) || !hlValid(d, v, v2)) bad.push(hlName(d)); else ok.push([d, v, v2]);
  }
  if (bad.length) { toast(tr(`הערך של ${bad[0]} לא נראה כמו מספר תקין. תקן או מחק אותו.`, `The value for ${bad[0]} does not look like a valid number. Fix it or clear it.`)); return; }
  if (!ok.length) { toast(tr('לא הוקלד אף ערך', 'No value was typed')); return; }
  for (const [d, v, v2] of ok) {
    // the range of the last time stays with the same test (the same lab, usually)
    const prev = hlList(d.key).filter(e => e.date < date).pop();
    const had = hlDb().entries.find(e => e.key === d.key && e.date === date);
    hlPut(d.key, date, v, v2, !had && prev && d.kind === 'blood' ? { unit: prev.unit || null, lo: prev.lo, hi: prev.hi } : {});
  }
  save(); closeSheet(); hlRefresh();
  toast(ok.length === 1 ? tr('הערך נשמר', 'Value saved') : tr(`נשמרו ${ok.length} ערכים`, `${ok.length} values saved`));
}

/* ---------- reading a photo or a file of results (Gemini) ---------- */
const HSC = { step: 'pick', status: '', err: '', items: [], date: null, req: null, pages: 0 };
const HL_SCHEMA = {
  type: 'OBJECT',
  properties: {
    date: { type: 'STRING', nullable: true },
    items: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: { name: { type: 'STRING' }, key: { type: 'STRING', nullable: true }, value: { type: 'NUMBER' }, value2: { type: 'NUMBER', nullable: true }, unit: { type: 'STRING', nullable: true }, low: { type: 'NUMBER', nullable: true }, high: { type: 'NUMBER', nullable: true } },
        required: ['name', 'value'],
      },
    },
  },
  required: ['items'],
};
function hlScanPrompt() {
  return `You are reading a photo or a PDF of medical lab results (often in Hebrew, from an Israeli health fund), or of a health measurement such as a blood-pressure monitor.
List every result that has a NUMERIC value. Copy each number exactly as it is printed; never guess, round or correct a number. Skip a result you cannot read with confidence, and skip results that are not numbers (negative/positive, text, images).
For each result give:
- "name": the test's name as printed.
- "key": one of these when it clearly is that test, otherwise "": glucose (blood glucose), hba1c, chol (total cholesterol), ldl, hdl, tg (triglycerides), hb (hemoglobin), ferritin, iron, b12, vitd (25-OH vitamin D), folate (folic acid), tsh, creat (creatinine), alt (ALT / GPT), ast (AST / GOT), crp, uric (uric acid), wbc, plt (platelets), bp (blood pressure: value = systolic, value2 = diastolic), pulse.
- "value": the number. "value2": only for blood pressure.
- "unit": as printed (mg/dL, %, g/dL, U/L …), or null.
- "low" and "high": the reference range printed next to that result, or null when it is not printed (a one-sided range such as "< 100" gives only high; "> 40" only low).
"date": the date the sample was taken, as YYYY-MM-DD, if it is printed; otherwise null.
Answer with JSON only: {"date": "YYYY-MM-DD" or null, "items": [{"name": "...", "key": "...", "value": 0, "value2": null, "unit": "...", "low": null, "high": null}]}`;
}
/** The model's answer -> rows to check: only numbers, a known key or none, sane text lengths. Null when nothing usable. */
function hlScanParse(text) {
  let j;
  try { j = JSON.parse(String(text).replace(/^\s*```(?:json)?/i, '').replace(/```\s*$/, '').trim()); } catch (e) { return null; }
  const arr = Array.isArray(j) ? j : j && Array.isArray(j.items) ? j.items : null;
  if (!arr) return null;
  const num = (x) => (typeof x === 'number' && isFinite(x) ? x : typeof x === 'string' ? hlParse(x) : null);
  const keys = new Set(HL_DEFS.map(d => d.key));
  const items = [];
  for (const x of arr) {
    if (!x || typeof x !== 'object') continue;
    const v = num(x.value);
    const name = String(x.name || '').replace(/\s+/g, ' ').trim().slice(0, 40);
    if (v == null || !name) continue;
    const key = keys.has(x.key) ? x.key : '';
    const it = { name, key, v, unit: typeof x.unit === 'string' ? x.unit.trim().slice(0, 16) : '', lo: num(x.low), hi: num(x.high) };
    if (key === 'bp') { it.v2 = num(x.value2); if (it.v2 == null) continue; }
    if (it.lo != null && it.hi != null && it.lo > it.hi) { it.lo = null; it.hi = null; }
    items.push(it);
  }
  if (!items.length) return null;
  const date = j && typeof j.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(j.date) && j.date <= todayISO() && j.date > '1990-01-01' ? j.date : null;
  return { date, items };
}
function hlOpenScan() {
  if (HSC.req) { HSC.req.cancel(); HSC.req = null; }
  Object.assign(HSC, { step: 'pick', status: '', err: '', items: [], date: null, pages: 0 });
  openSheet('hscan', hlScanHtml(), { full: true, title: tr('קריאה מצילום או מקובץ', 'Read a photo or a file'), onClose: () => { if (HSC.req) { HSC.req.cancel(); HSC.req = null; } } });
}
function hlScanRefresh() { if (sheetStack.find(s => s.id === 'hscan')) replaceSheetBody('hscan', hlScanHtml()); }
function hlScanPickHtml(more) {
  const phone = !!(A && A.photo);
  return `<div class="row" style="gap:8px;flex-wrap:wrap">
      ${phone ? `<button class="btn grow${more ? '' : ' primary'}" data-act="hlCam">${icon('camera', 18)}${more ? tr('צילום עמוד נוסף', 'Photo of another page') : tr('צילום הדף', 'Photo of the sheet')}</button>` : ''}
      <button class="btn grow${phone || more ? '' : ' primary'}" data-act="hlFilePick">${icon('file', 18)}${more ? tr('עוד תמונה או PDF', 'Another image or PDF') : tr('תמונה או קובץ PDF', 'An image or a PDF file')}</button>
    </div>
    <input type="file" accept="image/*,application/pdf" id="hlFile" data-on="hlFile" hidden>`;
}
function hlScanHtml() {
  const head = sheetHead(tr('קריאה מצילום או מקובץ', 'Read a photo or a file'));
  if (!aiSet().key) return head + `<div class="body">
      <div class="empty-state">${icon('camera', 36)}<b style="color:var(--text)">${tr('צלמו את דף התוצאות, והאפליקציה תקרא את הערכים', 'Take a photo of the results sheet, and the app reads the values')}</b></div>
      <p class="small muted" style="margin:0">${tr('הקריאה נעשית ב-Google Gemini, בחינם. צריך פעם אחת מפתח אישי וחינמי, שמגדירים בצ׳אט (אותו מפתח משמש גם לצ׳אט ולצילום הצלחת). בלי מפתח אפשר להקליד את הערכים ב"הוספת ערכים".', 'Google Gemini does the reading, for free. It needs a personal free key, set up once in the chat (the same key is used for the chat and for the plate photo). Without a key you can type the values in under "Add values".')}</p>
      <button class="btn primary big block" data-act="hlToChat">${icon('sparkle', 18)}${tr('להגדרת המפתח בצ׳אט', 'Set up the key in the chat')}</button>
    </div>`;
  if (HSC.step === 'busy') return head + `<div class="body">
      <div class="row" style="gap:10px" role="status"><span class="spin"></span><span class="grow" id="hlStat">${esc(HSC.status || tr('Gemini קורא את התוצאות…', 'Gemini is reading the results…'))}</span></div>
      <button class="btn block" data-act="hlScanCancel">${tr('ביטול', 'Cancel')}</button>
    </div>`;
  if (HSC.step === 'review') {
    const defs = hlDefs();
    return head + `<div class="body">
      <div class="small warn-t" role="note">${tr('בדוק כל מספר מול הדף לפני השמירה. קריאה אוטומטית יכולה לטעות בספרה או בנקודה עשרונית.', 'Check every number against the sheet before saving. Automatic reading can get a digit or a decimal point wrong.')}</div>
      <label class="field"><span>${tr('תאריך הבדיקה', 'Date of the test')}</span><input type="date" data-hsc="date" value="${HSC.date || todayISO()}" max="${todayISO()}"></label>
      ${HSC.items.map((it, i) => {
        const d = it.key ? defs.find(x => x.key === it.key) : null;
        const nm = d ? hlName(d) : it.name;
        const two = !!(d && d.two);
        const f = (k, val, lab, cls) => `<label class="field ${cls || 'grow'}"><span>${lab}</span><input class="gnum" type="text" inputmode="decimal" autocomplete="off" data-hsv="${k}" value="${val != null ? val : ''}"></label>`;
        return `<fieldset class="hl-rv" data-i="${i}">
          <legend><label class="row" style="gap:8px"><input type="checkbox" data-hsv="on" ${it.off ? '' : 'checked'}> <b>${esc(nm)}</b></label></legend>
          ${d && nm !== it.name ? `<div class="small muted">${tr('בדף', 'On the sheet')}: <bdi>${esc(it.name)}</bdi></div>` : ''}
          ${d ? '' : `<label class="field"><span>${tr('שם הבדיקה (יתווסף לרשימה שלך)', 'Test name (added to your list)')}</span><input type="text" data-hsv="name" maxlength="40" value="${esc(it.name)}"></label>`}
          <div class="row hl-vals">
            ${two ? f('v', it.v, tr('עליון', 'Upper')) + f('v2', it.v2, tr('תחתון', 'Lower')) : f('v', it.v, tr('ערך', 'Value'))}
            <label class="field hl-unit"><span>${tr('יחידה', 'Unit')}</span><input type="text" autocomplete="off" data-hsv="unit" maxlength="16" dir="ltr" value="${esc(it.unit || (d ? hlDefUnit(d) : ''))}"></label>
          </div>
          ${two ? '' : `<div class="row hl-vals">${f('lo', it.lo, tr('טווח המעבדה: מ-', "The lab's range: from")) + f('hi', it.hi, tr('עד', 'to'))}</div>`}
        </fieldset>`;
      }).join('')}
      ${HSC.err ? `<div class="small warn-t" role="alert">${esc(HSC.err)}</div>` : ''}
      <div class="section-t">${tr('עוד עמודים של אותה בדיקה', 'More pages of the same test')}</div>
      ${hlScanPickHtml(true)}
    </div><footer><button class="btn grow" data-act="closeSheet">${tr('ביטול', 'Cancel')}</button><button class="btn primary grow" data-act="hlScanSave">${icon('check', 18)}${tr('שמירת הערכים', 'Save the values')}</button></footer>`;
  }
  return head + `<div class="body">
      ${HSC.err ? `<div class="small warn-t" role="alert">${esc(HSC.err)}</div>` : `<div class="empty-state">${icon('camera', 36)}<b style="color:var(--text)">${tr('צלמו את דף התוצאות, או בחרו תמונה או קובץ PDF', 'Take a photo of the results sheet, or choose an image or a PDF file')}</b><span class="small muted">${tr('Gemini יקרא את הערכים, ואת הטווחים שכתובים לידם. לפני השמירה תראה הכול ותוכל לתקן.', 'Gemini reads the values, and the ranges printed next to them. Before saving you see everything and can correct it.')}</span></div>`}
      ${hlScanPickHtml(false)}
      <div class="small muted">${tr('כדאי לצלם ישר מלמעלה ובאור טוב, שכל השורות ייראו חדות. התמונה או הקובץ נשלחים ל-Google לקריאה (צריך אינטרנט) ולא נשמרים באפליקציה. אם בדף כתובים שם ומספר זהות, גם הם נשלחים; אפשר לכסות אותם לפני הצילום.', 'Best straight from above in good light, with every row sharp. The image or file is sent to Google to be read (needs internet) and is not kept in the app. If the sheet shows your name and ID number, they are sent too; you can cover them before taking the photo.')}</div>
    </div>`;
}
function hlAsk(b64, mime) {
  if (HSC.req) HSC.req.cancel();
  if (HSC.step === 'review') HSC.items = hlScanRead();   // what was corrected so far stays
  const had = HSC.items.length > 0;
  Object.assign(HSC, { step: 'busy', status: '', err: '' });
  if (!sheetStack.find(s => s.id === 'hscan')) openSheet('hscan', hlScanHtml(), { full: true, title: tr('קריאה מצילום או מקובץ', 'Read a photo or a file'), onClose: () => { if (HSC.req) { HSC.req.cancel(); HSC.req = null; } } });
  else hlScanRefresh();
  HSC.req = aiPhotoAsk({
    b64, mime, prompt: hlScanPrompt(), schema: HL_SCHEMA, precise: true,
    parse: hlScanParse,
    status(t) { HSC.status = t; const el = $('#hlStat'); if (el) el.textContent = t; },
    done(r) {
      HSC.req = null;
      // the same test read again (an overlapping page) is not added twice
      const seen = new Set(HSC.items.map(x => (x.key || x.name.toLowerCase())));
      HSC.items = HSC.items.concat(r.items.filter(x => !seen.has(x.key || x.name.toLowerCase())));
      if (!HSC.date) HSC.date = r.date || todayISO();
      HSC.pages++; HSC.step = 'review';
      hlScanRefresh();
    },
    fail(why, code) {
      HSC.req = null;
      HSC.err = code === 'empty' ? tr('לא נמצאו ערכים מספריים בתמונה. נסה לצלם שוב, קרוב יותר ובאור טוב, או הקלד את הערכים.', 'No numeric values were found in the image. Try another photo, closer and in good light, or type the values in.') : aiErrText(code, why);
      HSC.step = had ? 'review' : 'pick';
      hlScanRefresh();
    },
  });
}
/** The rows of the check window as they are on screen now (the user may have corrected them). */
function hlScanRead() {
  return $$('#sheets .hl-rv').map(row => {
    const it = Object.assign({}, HSC.items[+row.dataset.i] || {});
    const g = (k) => { const el = $(`[data-hsv="${k}"]`, row); return el ? el.value : null; };
    const on = $('[data-hsv="on"]', row);
    it.off = !!on && !on.checked;
    it.vT = g('v'); it.v2T = g('v2');
    const v = hlParse(it.vT); if (v != null) it.v = v;
    if (g('v2') != null) { const v2 = hlParse(it.v2T); if (v2 != null) it.v2 = v2; }
    if (g('name') != null) it.name = g('name').trim().slice(0, 40) || it.name;
    it.unit = (g('unit') || '').trim().slice(0, 16);
    if (g('lo') != null) { it.lo = hlParse(g('lo')); it.hi = hlParse(g('hi')); }
    return it;
  });
}
function hlScanSave() {
  const di = $('#sheets [data-hsc="date"]');
  const date = di && /^\d{4}-\d{2}-\d{2}$/.test(di.value) && di.value <= todayISO() ? di.value : todayISO();
  const rows = hlScanRead().filter(it => !it.off);
  if (!rows.length) { toast(tr('לא סומן אף ערך לשמירה', 'No value is marked to save')); return; }
  const defs = hlDefs();
  for (const it of rows) {
    const d = it.key ? defs.find(x => x.key === it.key) : null;
    const v = hlParse(it.vT), v2 = d && d.two ? hlParse(it.v2T) : null;
    const nm = d ? hlName(d) : it.name;
    if (v == null || (d && d.two && v2 == null) || !hlValid(d || {}, v, v2)) { toast(tr(`הערך של ${nm} לא נראה כמו מספר תקין. תקן אותו או הסר את הסימון.`, `The value for ${nm} does not look like a valid number. Fix it or untick it.`)); return; }
    if (it.lo != null && it.hi != null && it.lo > it.hi) { toast(tr(`בטווח של ${nm}, המספר הראשון צריך להיות הקטן`, `In the range for ${nm}, the first number must be the smaller one`)); return; }
  }
  for (const it of rows) {
    let d = it.key ? defs.find(x => x.key === it.key) : null;
    if (!d) { const key = hlNewCustom(it.name, it.unit, 'blood'); d = hlDef(key); }
    if (!d) continue;
    hlPut(d.key, date, hlParse(it.vT), d.two ? hlParse(it.v2T) : null, { unit: hlKeepUnit(d, it.unit), lo: it.lo, hi: it.hi, src: 'photo' });
  }
  save(); closeSheet(); hlRefresh();
  toast(rows.length === 1 ? tr('הערך נשמר', 'Value saved') : tr(`נשמרו ${rows.length} ערכים`, `${rows.length} values saved`));
}
/** An image is made smaller (sharp enough for small print); a PDF goes as it is. */
function hlReadFile(file) {
  if (!file) return;
  const pdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name || '');
  const fail = (he, en) => { HSC.err = tr(he, en); if (HSC.step !== 'review') HSC.step = 'pick'; hlScanRefresh(); };
  if (pdf) {
    if (file.size > 12 * 1024 * 1024) { fail('הקובץ גדול מדי (עד 12MB). אפשר לצלם את העמודים במקום.', 'The file is too big (up to 12 MB). You can photograph the pages instead.'); return; }
    const rd = new FileReader();
    rd.onload = () => { const s = String(rd.result || ''); const b64 = s.slice(s.indexOf(',') + 1); if (b64) hlAsk(b64, 'application/pdf'); else fail('לא הצלחתי לקרוא את הקובץ.', 'The file could not be read.'); };
    rd.onerror = () => fail('לא הצלחתי לקרוא את הקובץ.', 'The file could not be read.');
    rd.readAsDataURL(file);
    return;
  }
  const img = new Image();
  const url = URL.createObjectURL(file);
  img.onload = () => {
    const sc = Math.min(1, 2200 / Math.max(img.width, img.height));
    const cv = document.createElement('canvas');
    cv.width = Math.round(img.width * sc); cv.height = Math.round(img.height * sc);
    cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
    URL.revokeObjectURL(url);
    hlAsk(cv.toDataURL('image/jpeg', 0.88).split(',')[1], 'image/jpeg');
  };
  img.onerror = () => { URL.revokeObjectURL(url); fail('זה לא נראה כמו תמונה או קובץ PDF.', 'This does not look like an image or a PDF file.'); };
  img.src = url;
}
/** A photo from the phone's camera (base64 JPEG). If the phone closed the app while the camera was open, the window opens again. */
window.onHealthPhoto = (b64, status) => {
  const pend = photoTaken('health');
  if (status === 'cancel') return;
  if (!sheetStack.find(s => s.id === 'hscan')) {
    if (!pend || !b64) return;
    while (sheetStack.length) closeSheet();
    openHealth();
  }
  if (!b64) { HSC.err = status === 'nocamera' ? tr('לא הצלחתי לפתוח את המצלמה.', 'The camera could not be opened.') : tr('לא הצלחתי לקרוא את התמונה. נסה שוב.', 'The photo could not be read. Try again.'); if (HSC.step !== 'review') HSC.step = 'pick'; hlScanRefresh(); return; }
  hlAsk(b64, 'image/jpeg');
};

/* ---------- what the chat is told (only when the user switched it on) ---------- */
function healthContext() {
  if (hlSet().ai !== true) return '';
  const lines = [];
  for (const d of hlDefs()) {
    const L = hlList(d.key);
    if (!L.length) continue;
    const e = L[L.length - 1], p = L[L.length - 2];
    let s = `- ${hlName(d)}: ${hlVal(e)} ${hlUnit(d, e)} (${e.date})`;
    if (hlRange(e)) s += `, the lab's range ${hlRange(e)}${hlOut(e) ? ': OUTSIDE it' : ''}`;
    if (p) s += `; before: ${hlVal(p)} (${p.date})`;
    lines.push(s);
  }
  if (!lines.length) return '';
  return `
HEALTH VALUES — the user chose to share these with you (typed by them, or read from their own lab sheets; they may contain mistakes):
${lines.join('\n')}
You are not a doctor and this is not a medical service. Do not diagnose, and never tell the user to start, stop or change a medicine or a dose. You may explain in general what a test measures and how food and habits relate to it. When a value is outside the range printed by the lab, or the user is worried about one, say that it is worth showing to their doctor. Mention these values only when they are relevant to what the user asked.`;
}

/* ---------- settings ---------- */
function healthSettingsHtml() {
  const s = hlSet();
  return `<section class="card stack">
    <h2 class="row">${icon('pulse', 20)}${tr('מדדים ובדיקות דם', 'Health and blood tests')}</h2>
    <div class="row between"><span>${tr('הצג במסך "היום"', 'Show on Today')}</span>${sw('hlShow', s.show !== false, tr('הצג מדדים במסך היום', 'Show health on Today'))}</div>
    <button class="btn" data-act="openHealth">${icon('chart', 18)}${tr('ערכים, גרפים וקריאה מצילום', 'Values, charts and reading a photo')}</button>
  </section>`;
}

/* ---------- actions ---------- */
const HL_ACT = {
  openHealth() { openHealth(); },
  hlOpen(el) { hlOpenMetric(el.dataset.key); },
  hlAdd() { hlOpenAdd(); },
  hlAddSave() { hlAddSave(); },
  hlScan() { hlOpenScan(); },
  hlScanSave() { hlScanSave(); },
  hlScanCancel() { if (HSC.req) { HSC.req.cancel(); HSC.req = null; } HSC.step = HSC.items.length ? 'review' : 'pick'; hlScanRefresh(); },
  hlToChat() { while (sheetStack.length) closeSheet(); ACT.tab({ dataset: { id: 'chat' } }); },
  hlCam() { if (HSC.step === 'review') HSC.items = hlScanRead(); photoPending('health', {}); A.photo('health', 'camera'); },
  hlFilePick() { const f = $('#hlFile'); if (f) { f.value = ''; f.click(); } },
  hlPick(el) { HLS.date = el.dataset.date; replaceSheetBody('hmetric', hlMetricHtml()); setTimeout(() => { const i = $('#sheets [data-hm="v"]'); if (i) { i.focus(); i.select && i.select(); } }, 60); },
  hlDel(el) {
    const h = hlDb(), i = h.entries.findIndex(e => e.id === el.dataset.id);
    if (i < 0) return;
    const old = h.entries.splice(i, 1)[0];
    save(); hlRefresh();
    toast(tr(`נמחק הערך מ-${P.displayDate(old.date)}`, `Deleted the value from ${P.displayDate(old.date)}`), { label: tr('ביטול', 'Undo'), fn: () => { hlDb().entries.push(old); save(); hlRefresh(); } });
  },
  hlDelMetric() {
    const d = hlDef(HLS.key);
    if (!d || !d.custom) return;
    confirmSheet(tr('למחוק את המדד?', 'Delete this measurement?'), tr(`"${esc(hlName(d))}" וכל הערכים שנשמרו לו יימחקו.`, `"${esc(hlName(d))}" and all the values saved for it will be deleted.`), tr('מחיקה', 'Delete'), () => {
      const h = hlDb();
      h.entries = h.entries.filter(e => e.key !== d.key);
      delete h.custom[d.key];
      save();
      while (sheetStack.find(s => s.id === 'hmetric')) closeSheet();
      hlRefresh();
    });
  },
  hlNewMetric() {
    const g = (k) => { const el = $(`#sheets [data-hlc="${k}"]`); return el ? el.value : ''; };
    if (!g('name').trim()) { toast(tr('נא לכתוב שם למדד', 'Write a name for it')); return; }
    const typed = hlTyped(), di = $('#sheets [data-hla="date"]');
    if (di && di.value) HLA.date = di.value;
    const key = hlNewCustom(g('name'), g('unit'), g('kind'));
    save();
    replaceSheetBody('hadd', hlAddHtml());
    for (const k of Object.keys(typed)) { const a = $(`#sheets [data-hl="${k}"]`), b = $(`#sheets [data-hl2="${k}"]`); if (a) a.value = typed[k][0]; if (b) b.value = typed[k][1]; }
    const inp = $(`#sheets [data-hl="${key}"]`);
    if (inp) { inp.scrollIntoView({ block: 'center' }); inp.focus(); }
  },
  hlAi() { const s = hlSet(); s.ai = s.ai !== true; save(); hlRefresh(); },
  hlShow() { const s = hlSet(); s.show = s.show === false; save(); hlRefresh(); },
};
const HL_ON = {
  hlDate(el) { if (/^\d{4}-\d{2}-\d{2}$/.test(el.value) && el.value <= todayISO() && el.value !== HLS.date) { HLS.date = el.value; replaceSheetBody('hmetric', hlMetricHtml()); } },
  /** Rows that do not match the search are hidden (not drawn again, so what was typed stays). */
  hlFilter(el) {
    const q = el.value.trim().toLowerCase();
    $$('#sheets [data-hlrow]').forEach(r => { r.hidden = !!q && !r.dataset.hlrow.includes(q); });
    $$('#sheets [data-hlsec]').forEach(t => { const list = t.nextElementSibling; const any = list && $$('[data-hlrow]', list).some(r => !r.hidden); t.hidden = !any; if (list) list.hidden = !any; });
  },
};
const HL_FILE_ON = { hlFile(el) { hlReadFile(el.files && el.files[0]); el.value = ''; } };
