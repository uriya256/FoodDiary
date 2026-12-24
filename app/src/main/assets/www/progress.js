/**
 * Progress photos: pictures of the body over time, to compare dates.
 * They are the most private thing in the app, so they are kept apart from everything else:
 *  - only in the app's own private storage: on Android a folder that the system never backs up (the phone app
 *    saves and reads the files), elsewhere the browser's IndexedDB;
 *  - never in the diary data, so never in a backup file, and never sent to the chat or to any service;
 *  - blurred on screen until the user asks to see them, and blurred again when the app leaves the screen.
 * A photo is two files: "2026-12-24_k3j2h1.jpg" (up to 1600 px) and "2026-12-24_k3j2h1_t.jpg" (a small one for the list).
 * The date is in the name; nothing else is recorded about a photo.
 */
const PG_RE = /^(\d{4}-\d{2}-\d{2})_([a-z0-9]{4,24})(_t)?\.jpg$/;
const PGS = { show: false, cmp: null, view: null, pair: null, list: [], thumbs: {}, full: {}, loading: false, err: '' };

/* ---------- storage ---------- */
function pgNative() { return !!(A && A.progList && A.progSave && A.progRead && A.progDelete); }
let pgIdbP = null;
function pgIdb() {
  if (!pgIdbP) pgIdbP = new Promise((res) => {
    try {
      const rq = indexedDB.open('fooddiary-progress', 1);
      rq.onupgradeneeded = () => { rq.result.createObjectStore('p'); };
      rq.onsuccess = () => res(rq.result);
      rq.onerror = () => res(null);
    } catch (e) { res(null); }
  });
  return pgIdbP;
}
const PG = {
  async names() {
    if (pgNative()) { try { return JSON.parse(A.progList() || '[]').filter(n => PG_RE.test(n)); } catch (e) { return []; } }
    const d = await pgIdb();
    if (!d) return [];
    return new Promise((res) => { const r = d.transaction('p').objectStore('p').getAllKeys(); r.onsuccess = () => res((r.result || []).filter(n => PG_RE.test(n))); r.onerror = () => res([]); });
  },
  async save(name, b64) {
    if (!PG_RE.test(name) || !b64) return false;
    if (pgNative()) { try { return A.progSave(name, b64) === true; } catch (e) { return false; } }
    const d = await pgIdb();
    if (!d) return false;
    return new Promise((res) => { try { const t = d.transaction('p', 'readwrite'); t.objectStore('p').put(b64, name); t.oncomplete = () => res(true); t.onerror = t.onabort = () => res(false); } catch (e) { res(false); } });
  },
  async read(name) {
    if (!PG_RE.test(name)) return '';
    if (pgNative()) { try { return A.progRead(name) || ''; } catch (e) { return ''; } }
    const d = await pgIdb();
    if (!d) return '';
    return new Promise((res) => { const r = d.transaction('p').objectStore('p').get(name); r.onsuccess = () => res(typeof r.result === 'string' ? r.result : ''); r.onerror = () => res(''); });
  },
  async del(name) {
    if (!PG_RE.test(name)) return;
    if (pgNative()) { try { A.progDelete(name); } catch (e) { } return; }
    const d = await pgIdb();
    if (!d) return;
    return new Promise((res) => { try { const t = d.transaction('p', 'readwrite'); t.objectStore('p').delete(name); t.oncomplete = t.onerror = t.onabort = () => res(); } catch (e) { res(); } });
  },
};
const pgThumbName = (name) => name.replace(/\.jpg$/, '_t.jpg');
const pgDate = (name) => { const m = PG_RE.exec(name); return m ? m[1] : ''; };
/** The photos (not their small copies), newest first. */
async function pgList() {
  const names = await PG.names();
  return names.filter(n => !PG_RE.exec(n)[3]).sort((a, b) => (a < b ? 1 : a > b ? -1 : 0));
}
/** A JPEG (data URL or object URL) drawn no bigger than max px: its base64, or '' when it is not a picture. */
function pgScale(src, max, q) {
  return new Promise((res) => {
    const img = new Image();
    img.onload = () => {
      try {
        const sc = Math.min(1, max / Math.max(img.width, img.height));
        const cv = document.createElement('canvas');
        cv.width = Math.max(1, Math.round(img.width * sc)); cv.height = Math.max(1, Math.round(img.height * sc));
        cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
        res(cv.toDataURL('image/jpeg', q).split(',')[1] || '');
      } catch (e) { res(''); }
    };
    img.onerror = () => res('');
    img.src = src;
  });
}
/** Keeps a new photo (base64 JPEG) under a date. True when both files were written. */
async function pgAdd(b64, date) {
  const iso = /^\d{4}-\d{2}-\d{2}$/.test(date || '') && date <= todayISO() ? date : todayISO();
  const name = `${iso}_${uid().toLowerCase().replace(/[^a-z0-9]/g, '')}.jpg`;
  const thumb = await pgScale('data:image/jpeg;base64,' + b64, 360, 0.8);
  if (!thumb) return false;
  if (!(await PG.save(name, b64))) return false;
  if (!(await PG.save(pgThumbName(name), thumb))) { await PG.del(name); return false; }
  PGS.thumbs[name] = thumb;
  return true;
}
async function pgRemove(name) {
  await PG.del(name); await PG.del(pgThumbName(name));
  delete PGS.thumbs[name]; delete PGS.full[name];
}
/** "Delete all data" in the settings removes the photos too. */
async function pgClearAll() { for (const n of await PG.names()) await PG.del(n); PGS.list = []; PGS.thumbs = {}; PGS.full = {}; }
/** The weight that was logged nearest to a date (within 4 days), as text; '' when there is none. */
function pgWeight(iso) {
  let best = null;
  for (const w of weights()) { const dd = Math.abs(daysBetween(w.date, iso)); if (dd <= 4 && (!best || dd < best.dd)) best = { dd, kg: w.kg }; }
  return best ? `${fmtKg(best.kg)} ${tr('ק״ג', 'kg')}` : '';
}
function pgKg(iso) { let best = null; for (const w of weights()) { const dd = Math.abs(daysBetween(w.date, iso)); if (dd <= 4 && (!best || dd < best.dd)) best = { dd, kg: w.kg }; } return best ? best.kg : null; }

/* ---------- the list ---------- */
/** On the phone: while the photos are open, the screen cannot be captured and the list of recent apps shows nothing of it. */
function pgSecure(on) { try { A && A.secure && A.secure(on); } catch (e) { } }
function openProgress() {
  Object.assign(PGS, { show: false, cmp: null, view: null, pair: null, err: '' });
  pgSecure(true);
  openSheet('progress', pgHtml(), { full: true, title: tr('תמונות התקדמות', 'Progress photos'), onClose: () => { PGS.thumbs = {}; PGS.full = {}; PGS.show = false; PGS.cmp = null; pgSecure(false); } });
  pgLoad();
}
async function pgLoad() {
  PGS.loading = true;
  PGS.list = await pgList();
  for (const n of PGS.list) if (!PGS.thumbs[n]) PGS.thumbs[n] = await PG.read(pgThumbName(n));
  PGS.loading = false;
  pgRefresh();
}
function pgRefresh() {
  if (sheetStack.find(s => s.id === 'progress')) replaceSheetBody('progress', pgHtml());
  if (sheetStack.find(s => s.id === 'pgview')) replaceSheetBody('pgview', pgViewHtml());
  if (sheetStack.find(s => s.id === 'pgcmp')) replaceSheetBody('pgcmp', pgCmpHtml());
}
function pgShowBtn() {
  return `<button class="btn grow" data-act="pgShow" aria-pressed="${PGS.show}">${icon(PGS.show ? 'x' : 'image', 18)}${PGS.show ? tr('הסתרת התמונות', 'Hide the photos') : tr('הצגת התמונות', 'Show the photos')}</button>`;
}
function pgImg(b64, cls) { return `<span class="pg-img ${cls || ''}${PGS.show ? '' : ' pg-hide'}">${b64 ? `<img src="data:image/jpeg;base64,${b64}" alt="">` : `<span class="spin"></span>`}</span>`; }
function pgHtml() {
  const phone = !!(A && A.photo);
  const L = PGS.list;
  let h = sheetHead(tr('תמונות התקדמות', 'Progress photos')) + `<div class="body">
    <div class="small muted">${tr('התמונות נשמרות רק בטלפון הזה, באחסון הפרטי של האפליקציה. הן לא נשלחות לשום מקום, גם לא לצ׳אט, ולא נכנסות לשום גיבוי. לכן הסרת האפליקציה או מעבר לטלפון אחר מוחקים אותן.', "The photos are kept only on this phone, in the app's private storage. They are never sent anywhere, not to the chat either, and are not part of any backup. So uninstalling the app, or moving to another phone, deletes them.")}</div>
    <div class="row" style="gap:8px;flex-wrap:wrap">
      ${phone ? `<button class="btn primary grow" data-act="pgCam">${icon('camera', 18)}${tr('צילום', 'Camera')}</button>` : ''}
      <button class="btn grow${phone ? '' : ' primary'}" data-act="pgGal">${icon('image', 18)}${phone ? tr('מתמונה קיימת', 'From a photo') : tr('בחירת תמונה', 'Choose a photo')}</button>
    </div>
    <input type="file" accept="image/*" id="pgFile" data-on="pgFile" hidden>
    ${PGS.err ? `<div class="small warn-t" role="alert">${esc(PGS.err)}</div>` : ''}`;
  if (!L.length) {
    h += PGS.loading ? `<div class="row" style="gap:10px" role="status"><span class="spin"></span><span>${tr('טוען…', 'Loading…')}</span></div>`
      : `<div class="empty-state">${icon('image', 36)}<b style="color:var(--text)">${tr('עוד אין תמונות', 'No photos yet')}</b><span class="small muted">${tr('תמונה כל כמה שבועות, באותה תנוחה ובאותו אור, מראה שינוי שהמשקל לא תמיד מראה.', 'A photo every few weeks, in the same pose and the same light, shows change that the scale does not always show.')}</span></div>`;
  } else {
    h += `<div class="row" style="gap:8px;flex-wrap:wrap">${pgShowBtn()}${L.length > 1 ? `<button class="btn grow" data-act="pgCmp" aria-pressed="${!!PGS.cmp}">${icon('merge', 18)}${PGS.cmp ? tr('ביטול ההשוואה', 'Cancel comparing') : tr('השוואה בין שתי תמונות', 'Compare two photos')}</button>` : ''}</div>
      ${PGS.cmp ? `<div class="small" role="status">${PGS.cmp.length ? tr('עכשיו בחר את התמונה השנייה.', 'Now choose the second photo.') : tr('בחר שתי תמונות להשוואה.', 'Choose two photos to compare.')}</div>` : ''}
      <div class="pg-grid">${L.map(n => {
        const d = pgDate(n), w = pgWeight(d), picked = !!PGS.cmp && PGS.cmp.includes(n);
        return `<button class="pg-tile${picked ? ' picked' : ''}" data-act="pgOpen" data-name="${n}" aria-label="${tr(`תמונה מ-${P.displayDate(d)}`, `Photo from ${P.displayDate(d)}`)}${w ? `, ${w}` : ''}"${PGS.cmp ? ` aria-pressed="${picked}"` : ''}>
          ${pgImg(PGS.thumbs[n], 'sq')}<span class="pg-cap"><b>${P.displayDate(d)}</b>${w ? `<span>${w}</span>` : ''}</span></button>`;
      }).join('')}</div>`;
  }
  return h + `</div><footer><button class="btn primary big block" data-act="closeSheet">${tr('סיום', 'Done')}</button></footer>`;
}

/* ---------- one photo ---------- */
async function pgOpenView(name) {
  PGS.view = name;
  const was = PGS.show;   // showing a photo here lasts only while this window is open: the list goes back to how it was
  openSheet('pgview', pgViewHtml(), { full: true, title: tr('תמונת התקדמות', 'Progress photo'), onClose: () => { delete PGS.full[PGS.view]; PGS.view = null; if (PGS.show !== was) { PGS.show = was; pgRefresh(); } } });
  if (!PGS.full[name]) { PGS.full[name] = await PG.read(name); pgRefresh(); }
}
function pgViewHtml() {
  const n = PGS.view;
  if (!n) return sheetHead('') + `<div class="body"></div>`;
  const d = pgDate(n), w = pgWeight(d);
  return sheetHead(`${P.displayDate(d)}${w ? ` · ${w}` : ''}`) + `<div class="body">
    <button class="pg-big" data-act="pgShow" aria-label="${PGS.show ? tr('הסתרת התמונה', 'Hide the photo') : tr('הצגת התמונה', 'Show the photo')}">${pgImg(PGS.full[n] || PGS.thumbs[n])}${PGS.show ? '' : `<span class="pg-tap">${icon('image', 20)}${tr('לחיצה מציגה את התמונה', 'Tap to show the photo')}</span>`}</button>
    <label class="field"><span>${tr('תאריך הצילום', 'Date of the photo')}</span><input type="date" data-on="pgDate" value="${d}" max="${todayISO()}"></label>
    <div class="row" style="gap:8px;flex-wrap:wrap">
      ${PGS.list.length > 1 ? `<button class="btn grow" data-act="pgCmpFrom">${icon('merge', 18)}${tr('השוואה עם תמונה אחרת', 'Compare with another photo')}</button>` : ''}
      <button class="btn danger grow" data-act="pgDel">${icon('trash', 18)}${tr('מחיקת התמונה', 'Delete the photo')}</button>
    </div>
  </div><footer><button class="btn primary big block" data-act="closeSheet">${tr('סיום', 'Done')}</button></footer>`;
}

/* ---------- two photos side by side ---------- */
async function pgOpenCmp(a, b) {
  const pair = [a, b].sort();   // the earlier date first
  PGS.pair = pair; PGS.cmp = null;
  const was = PGS.show;
  openSheet('pgcmp', pgCmpHtml(), { full: true, title: tr('השוואה', 'Comparison'), onClose: () => { for (const n of pair) delete PGS.full[n]; PGS.pair = null; if (PGS.show !== was) { PGS.show = was; pgRefresh(); } } });
  for (const n of pair) if (!PGS.full[n]) PGS.full[n] = await PG.read(n);
  pgRefresh();
}
function pgCmpHtml() {
  const pair = PGS.pair;
  if (!pair) return sheetHead('') + `<div class="body"></div>`;
  const [a, b] = pair, da = pgDate(a), db_ = pgDate(b);
  const days = daysBetween(da, db_), ka = pgKg(da), kb = pgKg(db_);
  const span = days >= 60 ? tr(`${Math.round(days / 30.44)} חודשים`, `${Math.round(days / 30.44)} months`) : days >= 14 ? tr(`${Math.round(days / 7)} שבועות`, `${Math.round(days / 7)} weeks`) : days === 1 ? tr('יום אחד', '1 day') : tr(`${days} ימים`, `${days} days`);
  const diff = ka != null && kb != null ? Math.round((kb - ka) * 10) / 10 : null;
  const sum = [days > 0 ? tr(`${span} בין התמונות`, `${span} between the photos`) : tr('שתי התמונות מאותו יום', 'Both photos are from the same day')];
  if (diff != null && days > 0) sum.push(diff === 0 ? tr('אותו משקל', 'the same weight') : diff < 0 ? tr(`${fmtKg(-diff)} ק״ג פחות`, `${fmtKg(-diff)} kg less`) : tr(`${fmtKg(diff)} ק״ג יותר`, `${fmtKg(diff)} kg more`));
  const side = (n, d, lab) => `<figure class="pg-side">${pgImg(PGS.full[n] || PGS.thumbs[n])}<figcaption><span class="s">${lab}</span><b>${P.displayDate(d)}</b>${pgWeight(d) ? `<span>${pgWeight(d)}</span>` : ''}</figcaption></figure>`;
  return sheetHead(tr('השוואה', 'Comparison')) + `<div class="body">
    <div class="row" style="gap:8px">${pgShowBtn()}</div>
    <div class="pg-cmp">${side(a, da, tr('לפני', 'Before'))}${side(b, db_, tr('אחרי', 'After'))}</div>
    <p class="small" style="margin:0;text-align:center">${sum.join(' · ')}</p>
  </div><footer><button class="btn primary big block" data-act="closeSheet">${tr('סיום', 'Done')}</button></footer>`;
}

/* ---------- a new photo ---------- */
async function pgGot(b64) {
  PGS.err = '';
  const ok = b64 ? await pgAdd(b64, todayISO()) : false;
  if (!ok) PGS.err = tr('לא הצלחתי לשמור את התמונה. ייתכן שאין מספיק מקום פנוי בטלפון.', 'The photo could not be saved. The phone may be out of free space.');
  PGS.list = await pgList();
  pgRefresh();
  if (ok) toast(tr('התמונה נשמרה', 'Photo saved'));
}
/** A photo from the phone (base64 JPEG, already made smaller). If the phone closed the app while the camera was open, the window opens again. */
window.onProgressPhoto = (b64, status) => {
  const pend = photoTaken('progress');
  if (status === 'cancel') return;
  if (!sheetStack.find(s => s.id === 'progress')) {
    if (!pend || !b64) return;
    while (sheetStack.length) closeSheet();
    openProgress();
  }
  if (!b64) { PGS.err = status === 'nocamera' ? tr('לא הצלחתי לפתוח את המצלמה.', 'The camera could not be opened.') : tr('לא הצלחתי לקרוא את התמונה. נסה שוב.', 'The photo could not be read. Try again.'); pgRefresh(); return; }
  pgGot(b64);
};
/** A photo chosen in the browser / the Windows app: made smaller first. */
async function pgReadFile(file) {
  if (!file) return;
  const url = URL.createObjectURL(file);
  const b64 = await pgScale(url, 1600, 0.88);
  URL.revokeObjectURL(url);
  if (!b64) { PGS.err = tr('זה לא נראה כמו תמונה.', 'This does not look like a photo.'); pgRefresh(); return; }
  pgGot(b64);
}
// leaving the app hides the photos again
document.addEventListener('visibilitychange', () => { if (document.hidden && PGS.show) { PGS.show = false; pgRefresh(); } });

/* ---------- actions ---------- */
const PG_ACT = {
  openProgress() { openProgress(); },
  pgShow() { PGS.show = !PGS.show; pgRefresh(); },
  pgCam() { photoPending('progress', {}); A.photo('progress', 'camera'); },
  pgGal() { if (A && A.photo) { photoPending('progress', {}); A.photo('progress', 'gallery'); } else { const f = $('#pgFile'); if (f) { f.value = ''; f.click(); } } },
  pgCmp() { PGS.cmp = PGS.cmp ? null : []; pgRefresh(); },
  pgOpen(el) {
    const n = el.dataset.name;
    if (!PGS.cmp) { pgOpenView(n); return; }
    if (PGS.cmp.includes(n)) PGS.cmp = PGS.cmp.filter(x => x !== n); else PGS.cmp.push(n);
    if (PGS.cmp.length === 2) { const [a, b] = PGS.cmp; pgRefresh(); pgOpenCmp(a, b); } else pgRefresh();
  },
  pgCmpFrom() { const n = PGS.view; closeSheet(); PGS.cmp = n ? [n] : []; pgRefresh(); },
  pgDel() {
    const n = PGS.view;
    if (!n) return;
    confirmSheet(tr('למחוק את התמונה?', 'Delete this photo?'), tr(`התמונה מ-${P.displayDate(pgDate(n))} תימחק מהטלפון. אין דרך לשחזר אותה.`, `The photo from ${P.displayDate(pgDate(n))} will be deleted from the phone. It cannot be brought back.`), tr('מחיקה', 'Delete'), async () => {
      await pgRemove(n);
      while (sheetStack.find(s => s.id === 'pgview')) closeSheet();
      PGS.list = await pgList(); pgRefresh();
      toast(tr('התמונה נמחקה', 'Photo deleted'));
    });
  },
};
const PG_ON = {
  /** Another date for the photo: its two files are written again under the new name, then the old ones go. */
  async pgDate(el) {
    const n = PGS.view, iso = el.value;
    if (!n || !/^\d{4}-\d{2}-\d{2}$/.test(iso) || iso > todayISO() || iso === pgDate(n)) return;
    const full = PGS.full[n] || await PG.read(n), thumb = PGS.thumbs[n] || await PG.read(pgThumbName(n));
    const nn = n.replace(/^\d{4}-\d{2}-\d{2}/, iso);
    if (!full || !thumb || !(await PG.save(nn, full)) || !(await PG.save(pgThumbName(nn), thumb))) { toast(tr('לא הצלחתי לשנות את התאריך', 'The date could not be changed')); return; }
    await pgRemove(n);
    PGS.full[nn] = full; PGS.thumbs[nn] = thumb; PGS.view = nn;
    PGS.list = await pgList(); pgRefresh();
  },
};
const PG_FILE_ON = { pgFile(el) { pgReadFile(el.files && el.files[0]); el.value = ''; } };
