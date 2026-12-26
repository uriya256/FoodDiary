/**
 * A special day: a hotel with friends, a birthday, a wedding, any event where writing every food makes no sense.
 * The user gives the event a name and their own calorie estimate, either for the whole day or for certain hours.
 *   - whole day: the day counts only the estimate. Foods written in the meals stay in the diary but are not counted.
 *   - certain hours: the estimate is added to what is written in the meals.
 * Kept on the day itself: db.days[iso].special = { name, mode: 'day' | 'time', kcal, from, to }.
 * An event with no number is only a label on the day and changes no count.
 * The numbers are used by nutrition.js (dayN); this file holds the data rules, the texts and the editor.
 */
const SP_MAX_KCAL = 20000;
const SP_IDEAS = [['מלון עם חברים', 'Hotel with friends'], ['יום הולדת', 'Birthday'], ['חתונה', 'Wedding'], ['מסעדה', 'Restaurant'], ['חג', 'Holiday'], ['טיול', 'Trip']];
const SPS = { date: null, name: '', mode: 'day', kcal: '', from: '', to: '', days: 1, err: '' };

/* ---------- data ---------- */
function spTime(v) { const m = /^(\d{1,2}):(\d{2})$/.exec(String(v == null ? '' : v).trim()); return m && +m[1] < 24 && +m[2] < 60 ? `${pad(+m[1])}:${m[2]}` : ''; }
/** Anything (a saved value, a backup, what the chat asked for) as a clean event, or null when there is nothing in it. */
function spClean(x) {
  if (!x || typeof x !== 'object' || Array.isArray(x)) return null;
  const name = typeof x.name === 'string' ? x.name.replace(/\s+/g, ' ').trim().slice(0, 60) : '';
  const k = Math.round(typeof x.kcal === 'string' ? parseFloat(x.kcal.replace(/,/g, '')) : +x.kcal);
  const kcal = isFinite(k) && k > 0 ? Math.min(k, SP_MAX_KCAL) : 0;
  if (!name && !kcal) return null;
  const from = spTime(x.from), to = spTime(x.to);
  const mode = x.mode === 'time' || (x.mode !== 'day' && (from || to)) ? 'time' : 'day';
  return { name, mode, kcal, from: mode === 'time' ? from : '', to: mode === 'time' ? to : '' };
}
function daySpecial(d) { return d && d.special ? spClean(d.special) : null; }
/** An event changes the day's calories only when it has a number. */
function spCounts(sp) { return !!sp && sp.kcal > 0; }
function spName(sp) { return sp.name || tr('יום מיוחד', 'Special day'); }
/** "whole day", "19:00–23:00", "from 19:00", "part of the day". */
function spWhen(sp) {
  if (sp.mode !== 'time') return tr('כל היום', 'whole day');
  if (sp.from && sp.to) return `${sp.from}–${sp.to}`;
  if (sp.from) return tr(`מ-${sp.from}`, `from ${sp.from}`);
  if (sp.to) return tr(`עד ${sp.to}`, `until ${sp.to}`);
  return tr('חלק מהיום', 'part of the day');
}
/** The line in a day's text (sharing, text export, what the chat reads): "Hotel with friends – estimate 3,500 kcal, whole day". */
function specialToText(sp) {
  if (!sp) return '';
  return `${spName(sp)}${sp.kcal ? tr(` – הערכה ${fmtNum(sp.kcal)} קק״ל`, ` – estimate ${fmtNum(sp.kcal)} kcal`) : ''}, ${spWhen(sp)}`;
}
/** Reads that line back (text import), in either language. Also reads a line the user typed: "birthday 3000 calories 19:00-23:00". */
function specialFromText(raw) {
  let s = String(raw || '').replace(/\s+/g, ' ').trim();
  if (!s) return null;
  const o = { name: '', mode: 'day', kcal: 0, from: '', to: '' };
  // each part is taken from the END of the line: the name comes first and may itself hold a number or "whole day"
  const cut = (re) => {
    let m, last = null; const g = new RegExp(re.source, 'gi');
    while ((m = g.exec(s))) { last = m; if (m[0] === '') g.lastIndex++; }
    if (last) s = (s.slice(0, last.index) + ' ' + s.slice(last.index + last[0].length)).trim();
    return last;
  };
  const k = cut(/(?:[–\-]\s*)?(?:הערכה|הערכת|estimate|about)?\s*(\d{1,3}(?:[,.]\d{3})+|\d+)\s*(?:קק"ל|קק״ל|קק'ל|קלוריות|קל׳|kcal|calories|cal)/);
  if (k) o.kcal = +k[1].replace(/[,.]/g, '');
  const rg = cut(/,?\s*(\d{1,2}:\d{2})\s*[–\-]\s*(\d{1,2}:\d{2})/);
  if (rg) { o.from = rg[1]; o.to = rg[2]; o.mode = 'time'; }
  else {
    const t = cut(/,?\s*(?:עד|until|till) (\d{1,2}:\d{2})/); if (t) { o.to = t[1]; o.mode = 'time'; }
    const f = cut(/,?\s*(?:מ-|from )\s*(\d{1,2}:\d{2})/); if (f) { o.from = f[1]; o.mode = 'time'; }
  }
  if (cut(/,?\s*(?:חלק מהיום|part of the day)\s*$/)) o.mode = 'time';
  cut(/,?\s*(?:כל היום|whole day|all day)\s*$/);
  o.name = s.replace(/^[\s,;:–\-]+|[\s,;:–\-]+$/g, '');
  if (/^(?:יום מיוחד|special day)$/i.test(o.name)) o.name = '';
  if (!o.name && !o.kcal) o.name = tr('יום מיוחד', 'Special day');
  return spClean(o);
}
/** Puts an event on a day (null takes it off). Returns what was there before, for undo. */
function setSpecial(iso, sp) {
  const clean = spClean(sp);
  const d = getDay(iso, !!clean);
  const prev = d ? daySpecial(d) : null;
  if (!d) return prev;
  if (clean) d.special = clean; else { delete d.special; cleanupDay(iso); }
  return prev;
}

/* ---------- today ---------- */
/** In the badges under the date: the way in, while the day has no event yet. */
function specialBadgeHtml(iso) {
  if (daySpecial(getDay(iso, false))) return '';
  return `<button class="badge sp-add" data-act="openSpecial">${icon('star', 16)}${tr('יום מיוחד', 'Special day')}</button>`;
}
/** The event of the day, at the top of the day. A tap opens the editor. */
function specialCardHtml(iso) {
  const sp = daySpecial(getDay(iso, false));
  if (!sp) return '';
  const est = sp.kcal ? tr(`ההערכה שלך: ${fmtNum(sp.kcal)} קק״ל`, `Your estimate: ${fmtNum(sp.kcal)} kcal`) : tr('בלי הערכת קלוריות', 'No calorie estimate');
  return `<button class="card spcard" data-act="openSpecial" aria-label="${esc(tr(`יום מיוחד: ${spName(sp)}, ${spWhen(sp)}. ${est}. עריכה`, `Special day: ${spName(sp)}, ${spWhen(sp)}. ${est}. Edit`))}">
    <span class="sp-ic">${icon('star', 22)}</span>
    <span class="grow sp-tx"><b>${esc(spName(sp))}</b><span class="small muted">${tr('יום מיוחד', 'Special day')} · ${spWhen(sp)}</span><span class="sp-k">${est}</span></span>
    <span class="sp-edit">${icon('edit', 18)}</span></button>`;
}

/* ---------- the editor ---------- */
function openSpecial(iso) {
  const date = iso || S.date;
  const sp = daySpecial(getDay(date, false));
  Object.assign(SPS, { date, name: sp ? sp.name : '', mode: sp ? sp.mode : 'day', kcal: sp && sp.kcal ? String(sp.kcal) : '', from: sp ? sp.from : '', to: sp ? sp.to : '', days: 1, err: '', had: !!sp });
  openSheet('special', specialSheetHtml(), { full: true, title: tr('יום מיוחד', 'Special day') });
  if (!sp) setTimeout(() => { const i = $('#sheets [data-sp="name"]'); if (i) i.focus(); }, 300);
}
function spRead() {
  const g = (n) => { const e = $(`#sheets [data-sp="${n}"]`); return e ? e.value : SPS[n]; };
  SPS.name = String(g('name') || ''); SPS.kcal = String(g('kcal') || ''); SPS.from = String(g('from') || ''); SPS.to = String(g('to') || '');
}
function spRefresh() { if (sheetStack.find(s => s.id === 'special')) replaceSheetBody('special', specialSheetHtml()); }
function specialSheetHtml() {
  const goal = nutSet().goal;
  const day = getDay(SPS.date, false);
  const logged = hasFood(day) ? Math.round(NU.sumNut(MEALS.map(m => mealN(day.meals[m]))).k) : 0;
  const quick = [...new Set([goal, 1500, 2500, 3500].filter(Boolean))].sort((a, b) => a - b);
  const modes = [['day', tr('כל היום', 'The whole day')], ['time', tr('שעות מסוימות', 'Certain hours')]];
  return sheetHead(`${tr('יום מיוחד', 'Special day')} · ${shortDate(SPS.date)}`) + `<div class="body">
    <form class="stack" data-form="special" autocomplete="off" style="gap:14px">
      <label class="field"><span>${tr('מה האירוע?', 'What is the event?')}</span><input type="text" data-sp="name" maxlength="60" value="${esc(SPS.name)}" placeholder="${tr('למשל: מלון עם חברים', 'For example: hotel with friends')}"></label>
      <div class="chips sp-ideas" role="group" aria-label="${tr('רעיונות לשם', 'Ideas for the name')}">${SP_IDEAS.map(([he, en]) => `<button type="button" class="chip" data-act="spIdea" data-v="${esc(tr(he, en))}">${tr(he, en)}</button>`).join('')}</div>
      <div class="field"><span id="spModeLbl">${tr('ההערכה שלך היא ל:', 'Your estimate is for:')}</span>
        <div class="seg" role="group" aria-labelledby="spModeLbl">${modes.map(([v, l]) => `<button type="button" data-act="spMode" data-v="${v}" aria-pressed="${SPS.mode === v}">${l}</button>`).join('')}</div>
        <span class="small muted">${SPS.mode === 'day'
          ? tr('ביום הזה ייספר רק המספר שתכתוב. מה שרשום בארוחות נשאר ביומן, אבל לא נספר.', 'This day counts only the number you write. What is written in the meals stays in the diary, but is not counted.') + (logged ? ' ' + tr(`כרגע רשומים בארוחות כ-${fmtNum(logged)} קק״ל.`, `The meals now hold about ${fmtNum(logged)} kcal.`) : '')
          : tr('המספר שתכתוב יתווסף למה שרשום בארוחות באותו יום.', 'The number you write is added to what is written in the meals that day.')}</span></div>
      ${SPS.mode === 'time' ? `<div class="row sp-times" style="gap:10px">
        <label class="field grow"><span>${tr('משעה', 'From')}</span><input type="time" data-sp="from" value="${esc(SPS.from)}"></label>
        <label class="field grow"><span>${tr('עד שעה', 'Until')}</span><input type="time" data-sp="to" value="${esc(SPS.to)}"></label></div>` : ''}
      <label class="field"><span>${tr('כמה קלוריות, להערכתך?', 'How many calories, by your estimate?')}</span>
        <input class="gnum" type="text" inputmode="numeric" data-sp="kcal" maxlength="6" value="${esc(SPS.kcal)}" placeholder="${tr('למשל 3000', 'For example 3000')}" dir="ltr"></label>
      <div class="chips sp-quick" role="group" aria-label="${tr('מספרים מוכנים', 'Ready numbers')}">${quick.map(k => `<button type="button" class="chip" data-act="spKcal" data-v="${k}">${fmtNum(k)}${k === goal ? tr(' (היעד שלי)', ' (my goal)') : ''}</button>`).join('')}</div>
      <div class="row between wrap" style="gap:8px"><span id="spDaysLbl">${tr('כמה ימים האירוע נמשך?', 'How many days does the event last?')}</span>
        <div class="stepper" role="group" aria-labelledby="spDaysLbl"><button type="button" class="iconbtn plain" data-act="spDays" data-d="-1" aria-label="${tr('יום פחות', 'One day less')}">${icon('minus', 18)}</button><span class="val" style="min-width:64px" aria-live="polite">${SPS.days} ${plural(SPS.days, 'יום', 'ימים', 'day', 'days')}</span><button type="button" class="iconbtn plain" data-act="spDays" data-d="1" aria-label="${tr('יום נוסף', 'One more day')}">${icon('plus', 18)}</button></div></div>
      ${SPS.days > 1 ? `<span class="small muted">${tr(`אותו אירוע ואותה הערכה יירשמו בכל אחד מהימים ${P.displayDate(SPS.date)}–${P.displayDate(addDays(SPS.date, SPS.days - 1))}. אחר כך אפשר לשנות כל יום בנפרד.`, `The same event and estimate are written on each of the days ${P.displayDate(SPS.date)}–${P.displayDate(addDays(SPS.date, SPS.days - 1))}. Each day can be changed on its own afterwards.`)}</span>` : ''}
      ${SPS.err ? `<div class="small warn-t" role="alert">${esc(SPS.err)}</div>` : ''}
      <button type="submit" class="btn primary big block">${icon('check', 20)}${tr('שמירה', 'Save')}</button>
      ${SPS.had ? `<button type="button" class="btn danger block" data-act="spDelete">${icon('trash', 18)}${tr('ביטול היום המיוחד', 'Remove the special day')}</button>` : ''}
    </form></div>`;
}
function specialSubmit() {
  spRead();
  const kraw = SPS.kcal.replace(/[,\s]/g, '');
  if (kraw && !/^\d+$/.test(kraw)) { SPS.err = tr('בקלוריות כותבים מספר בלבד, למשל 3000.', 'Calories take a number only, for example 3000.'); spRefresh(); return; }
  if (+kraw > SP_MAX_KCAL) { SPS.err = tr(`המספר גדול מדי. אפשר עד ${fmtNum(SP_MAX_KCAL)} קק״ל ליום.`, `The number is too big. Up to ${fmtNum(SP_MAX_KCAL)} kcal a day.`); spRefresh(); return; }
  const sp = spClean({ name: SPS.name, mode: SPS.mode, kcal: +kraw || 0, from: SPS.from, to: SPS.to });
  if (!sp) { SPS.err = tr('כתוב שם לאירוע או הערכת קלוריות.', 'Write a name for the event or a calorie estimate.'); spRefresh(); return; }
  const snaps = [];
  for (let i = 0; i < SPS.days; i++) { const iso = addDays(SPS.date, i); snaps.push([iso, snapshotDay(iso)]); setSpecial(iso, sp); }
  save(); closeSheet(); render({ keepScroll: true }); reportToday();
  const undo = { label: tr('ביטול', 'Undo'), fn: () => { for (const [iso, snap] of snaps) { if (snap) db.days[iso] = snap; else delete db.days[iso]; } save(); render({ keepScroll: true }); reportToday(); } };
  toast(SPS.days > 1 ? tr(`היום המיוחד נשמר ל-${SPS.days} ימים`, `The special day was saved for ${SPS.days} days`) : tr('היום המיוחד נשמר', 'The special day was saved'), SPS.days > 1 || !SPS.had ? undo : undefined);
}

/* ---------- actions ---------- */
const SP_ACT = {
  openSpecial() { openSpecial(S.date); },
  spIdea(el) { spRead(); SPS.name = el.dataset.v; SPS.err = ''; spRefresh(); },
  spKcal(el) { spRead(); SPS.kcal = el.dataset.v; SPS.err = ''; spRefresh(); },
  spMode(el) { spRead(); SPS.mode = el.dataset.v === 'time' ? 'time' : 'day'; SPS.err = ''; spRefresh(); },
  spDays(el) { spRead(); SPS.days = Math.max(1, Math.min(14, SPS.days + (+el.dataset.d || 0))); spRefresh(); },
  spDelete() {
    const iso = SPS.date, snap = snapshotDay(iso);
    setSpecial(iso, null);
    save(); closeSheet(); render({ keepScroll: true }); reportToday();
    toast(tr('היום המיוחד בוטל', 'The special day was removed'), { label: tr('ביטול', 'Undo'), fn: () => { restoreDay(iso, snap); reportToday(); } });
  },
};
