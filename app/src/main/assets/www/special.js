/**
 * A special day: a hotel with friends, a birthday, a wedding, any event where writing every food makes no sense.
 * The user gives the event a name and their own calorie estimate, either for the whole day or for certain hours.
 *   - whole day: the day counts only the estimate. Foods written in the meals stay in the diary but are not counted.
 *   - certain hours, or the evening (from 18:00): the estimate is added to what is written in the meals.
 * The number can be typed, or worked out by a debrief ("תחקור"): a few tap questions about what there was.
 * Kept on the day itself: db.days[iso].special = { name, mode: 'day' | 'time', kcal, from, to, ask? }
 * (ask = the debrief answers the number came from, so the debrief opens again as it was left).
 * An event with no number is only a label on the day and changes no count.
 * The numbers are used by nutrition.js (dayN); this file holds the data rules, the texts and the editor.
 */
const SP_MAX_KCAL = 20000;
const SP_IDEAS = [['מלון עם חברים', 'Hotel with friends'], ['יום הולדת', 'Birthday'], ['חתונה', 'Wedding'], ['מסעדה', 'Restaurant'], ['חג', 'Holiday'], ['טיול', 'Trip']];
const SP_EVE = '18:00';   // when "the evening" starts
// the editor: mode is 'day', 'eve' (the evening) or 'time' (hours). kcal2 / ask2 are for the whole days that follow
// the first evening, when an event starts in the evening and lasts more than a day.
const SPS = { date: null, name: '', mode: 'day', kcal: '', kcal2: '', from: '', to: '', days: 1, err: '', skip: false, skip2: false, ask: null, ask2: null };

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
  const out = { name, mode, kcal, from: mode === 'time' ? from : '', to: mode === 'time' ? to : '' };
  const ask = kcal ? spAskClean(x.ask, mode === 'day') : null;
  if (ask) out.ask = ask;
  return out;
}
function spIsEve(sp) { return !!sp && sp.mode === 'time' && sp.from === SP_EVE && !sp.to; }
function daySpecial(d) { return d && d.special ? spClean(d.special) : null; }
/** An event changes the day's calories only when it has a number. */
function spCounts(sp) { return !!sp && sp.kcal > 0; }
function spName(sp) { return sp.name || tr('יום מיוחד', 'Special day'); }
/** "whole day", "19:00–23:00", "from 19:00", "part of the day". */
function spWhen(sp) {
  if (sp.mode !== 'time') return tr('כל היום', 'whole day');
  if (spIsEve(sp)) return tr('מהערב', 'from the evening');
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
  if (cut(/(?:,\s*|\s)(?:מהערב|from the evening)\s*$/)) { o.mode = 'time'; if (!o.from && !o.to) o.from = SP_EVE; }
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

/* ---------- the debrief ("תחקור"): a few tap questions about what there was, and a rough estimate from them ---------- */
// Where the numbers come from. Measured averages of large UK restaurant chains: a main dish at a sit-down restaurant
// about 1,000 kcal and at a fast-food place about 750 (BMJ 2018;363:k4982); a starter about 490 and a dessert about 430
// (BMJ Open 2019;9:e029679). A drink of alcohol is taken as about 150 kcal (a small beer, a glass of wine: NHS figures),
// a glass of a sweet drink as about 100. The other kinds of meal and the "a little / a lot" steps are round estimates.
// It is a rough guide: the user sees how the number was reached and can change it.
// An option is [id, Hebrew, English, value]. Values are kcal, except "amount" and "meals" (they multiply the meal).
function spQuestions(whole) {
  const q = [];
  if (whole) q.push({ k: 'meals', he: 'כמה ארוחות גדולות היו ביום?', en: 'How many big meals were there that day?', def: '3', opts: [['1', 'אחת', 'One', 1], ['2', 'שתיים', 'Two', 2], ['3', 'שלוש', 'Three', 2.7]] });   // the third is taken as a lighter breakfast
  q.push({ k: 'type', he: whole ? 'איזה סוג אוכל היה בעיקר?' : 'איזה סוג ארוחה?', en: whole ? 'What kind of food was it mostly?' : 'What kind of meal?', def: '',
    opts: [['rest', 'מסעדה', 'Restaurant', 1000], ['buffet', 'בופה (מלון, אירוע)', 'Buffet (hotel, event)', 900], ['home', 'ארוחה חגיגית בבית', 'Festive meal at home', 800], ['bbq', 'על האש', 'Barbecue', 900], ['fast', 'מזון מהיר', 'Fast food', 750], ['light', 'כיבוד קל', 'Light refreshments', 350]] });
  q.push({ k: 'amount', he: whole ? 'כמה אכלת בכל ארוחה?' : 'כמה אכלת מהמנה העיקרית?', en: whole ? 'How much did you eat at each meal?' : 'How much of the main dish did you eat?', def: 'normal',
    opts: [['little', 'מעט', 'A little', 0.6], ['normal', 'רגיל', 'A regular portion', 1], ['much', 'הרבה', 'A lot', 1.4], ['lots', 'הרבה מאוד', 'A great deal', 1.8]] });
  q.push({ k: 'starters', he: 'מנות ראשונות, לחם ומטבלים?', en: 'Starters, bread and dips?', def: 'no', opts: [['no', 'לא', 'None', 0], ['some', 'קצת', 'A little', whole ? 300 : 250], ['many', 'הרבה', 'A lot', whole ? 800 : 500]] });
  q.push({ k: 'dessert', he: 'קינוחים?', en: 'Desserts?', def: 'no', opts: [['no', 'לא', 'None', 0], ['one', 'אחד', 'One', 400], ['two', whole ? 'שניים' : 'שניים ויותר', whole ? 'Two' : 'Two or more', 800]].concat(whole ? [['three', 'שלושה ויותר', 'Three or more', 1200]] : []) });
  q.push({ k: 'sweet', he: 'שתייה מתוקה (כוסות)?', en: 'Sweet drinks (glasses)?', def: 'no', opts: [['no', 'לא', 'None', 0], ['some', '1–2', '1–2', 150], ['many', whole ? '3–4' : '3 ויותר', whole ? '3–4' : '3 or more', 350]].concat(whole ? [['lots', '5 ויותר', '5 or more', 600]] : []) });
  q.push({ k: 'alcohol', he: 'אלכוהול (כוסות)?', en: 'Alcohol (drinks)?', def: 'no', opts: [['no', 'לא', 'None', 0], ['some', '1–2', '1–2', 225], ['many', '3–4', '3–4', 525], ['lots', '5 ויותר', '5 or more', 900]] });
  q.push({ k: 'snacks', he: whole ? 'נשנושים בין הארוחות (חטיפים, פיצוחים, עוגיות)?' : 'נשנושים לפני או אחרי (חטיפים, פיצוחים, עוגיות)?', en: whole ? 'Snacks between the meals (crisps, nuts, cookies)?' : 'Snacks before or after (crisps, nuts, cookies)?', def: 'no', opts: [['no', 'לא', 'None', 0], ['some', 'קצת', 'A little', 200], ['many', 'הרבה', 'A lot', 500]] });
  return q;
}
/** Debrief answers from anywhere (a saved event, a backup) as a clean set, or null. The kind of meal has to be there. */
function spAskClean(a, whole) {
  if (!a || typeof a !== 'object' || Array.isArray(a)) return null;
  const out = {};
  for (const q of spQuestions(whole)) { const v = String(a[q.k] == null ? '' : a[q.k]); out[q.k] = q.opts.some(o => o[0] === v) ? v : q.def; }
  return out.type ? out : null;
}
/** The estimate from a set of answers: the total rounded to 50 kcal, and the lines it is made of. Null with no kind of meal. */
function spAskKcal(a, whole) {
  const Q = spQuestions(whole), val = (k) => { const q = Q.find(x => x.k === k); const o = q && q.opts.find(x => x[0] === a[k]); return o ? o : null; };
  const type = val('type'); if (!type) return null;
  const amount = val('amount'), meals = whole ? val('meals') : null;
  const main = type[3] * amount[3] * (meals ? meals[3] : 1);
  const parts = [[tr(whole ? `הארוחות (${type[1]}, ${amount[1]})` : `העיקרית (${type[1]}, ${amount[1]})`, whole ? `The meals (${type[2]}, ${amount[2].toLowerCase()})` : `The main dish (${type[2]}, ${amount[2].toLowerCase()})`), main]];
  const names = { starters: ['ראשונות ולחם', 'Starters and bread'], dessert: ['קינוחים', 'Desserts'], sweet: ['שתייה מתוקה', 'Sweet drinks'], alcohol: ['אלכוהול', 'Alcohol'], snacks: ['נשנושים', 'Snacks'] };
  for (const k of Object.keys(names)) { const o = val(k); if (o && o[3] > 0) parts.push([tr(names[k][0], names[k][1]), o[3]]); }
  const sum = parts.reduce((s, x) => s + x[1], 0);
  return { kcal: Math.max(50, Math.round(sum / 50) * 50), parts };
}
/** The answers, when the number is still the one they add up to; null once the user wrote another number over it. */
function spAskFits(ask, whole, kcal) { const a = spAskClean(ask, whole), r = a && spAskKcal(a, whole); return r && r.kcal === kcal ? a : null; }
// which: 'kcal' (the event itself) or 'kcal2' (each whole day after a first evening)
const SPA = { which: 'kcal', whole: false, a: {} };
function spAskWhole(which) { return which === 'kcal2' || SPS.mode === 'day'; }
function openSpAsk(which) {
  spRead();
  const whole = spAskWhole(which), saved = which === 'kcal2' ? SPS.ask2 : SPS.ask;
  const a = spAskClean(saved, whole) || {};
  for (const q of spQuestions(whole)) if (a[q.k] == null) a[q.k] = q.def;
  Object.assign(SPA, { which, whole, a });
  openSheet('spask', spAskHtml(), { full: true, title: tr('תחקור', 'Debrief') });
}
function spAskHtml() {
  const whole = SPA.whole, r = spAskKcal(SPA.a, whole);
  const title = whole ? tr('תחקור: מה היה ביום?', 'Debrief: what was there that day?') : tr('תחקור: מה היה בארוחה?', 'Debrief: what was in the meal?');
  let h = sheetHead(title) + `<div class="body">
    <p class="small muted" style="margin:0">${tr('עונים בלחיצה, והאפליקציה מעריכה את הקלוריות. ההערכה גסה, ואפשר לשנות את המספר אחר כך.', 'Answer with a tap, and the app estimates the calories. The estimate is rough, and you can change the number afterwards.')}</p>`;
  for (const q of spQuestions(whole)) {
    h += `<div class="field"><span id="spq-${q.k}">${tr(q.he, q.en)}</span><div class="chips sp-ask" role="group" aria-labelledby="spq-${q.k}">${q.opts.map(o => `<button class="chip${SPA.a[q.k] === o[0] ? ' sel' : ''}" data-act="spAns" data-k="${q.k}" data-v="${o[0]}" aria-pressed="${SPA.a[q.k] === o[0]}">${tr(o[1], o[2])}</button>`).join('')}</div></div>`;
  }
  // how the number was reached, at the end of the questions; the number itself stays in sight, above the buttons
  if (r) h += `<div class="small muted sp-parts">${tr('איך הגענו למספר: ', 'How the number was reached: ')}${r.parts.map(x => `${esc(x[0])} ${fmtNum(x[1])}`).join(' + ')}</div>`;
  h += `${aiSet().key ? `<button class="linkbtn sp-chat" data-act="spAskChat">${icon('chat', 16)}${tr('מעדיף שהצ׳אט ישאל אותך? תחקור בצ׳אט', 'Rather have the chat ask you? Debrief in the chat')}</button>` : ''}
  </div><footer class="sp-foot">
    <div class="sp-res" role="status">${r ? `<b>${tr(`ההערכה: כ-${fmtNum(r.kcal)} קק״ל`, `The estimate: about ${fmtNum(r.kcal)} kcal`)}</b>` : `<span class="muted">${tr('בחר סוג ארוחה כדי לקבל הערכה.', 'Choose the kind of meal to get an estimate.')}</span>`}</div>
    <button class="btn grow" data-act="spAskSkip">${tr('דילוג על התחקור', 'Skip the debrief')}</button>
    <button class="btn primary big grow" data-act="spAskUse" ${r ? '' : 'disabled'}>${icon('check', 20)}${tr('שימוש בהערכה', 'Use the estimate')}</button>
  </footer>`;
  return h;
}

/* ---------- the editor ---------- */
function openSpecial(iso) {
  const date = iso || S.date;
  const sp = daySpecial(getDay(date, false));
  Object.assign(SPS, { date, name: sp ? sp.name : '', mode: !sp ? 'day' : spIsEve(sp) ? 'eve' : sp.mode, kcal: sp && sp.kcal ? String(sp.kcal) : '', kcal2: '', from: sp && !spIsEve(sp) ? sp.from : '', to: sp ? sp.to : '',
    days: 1, err: '', had: !!sp, skip: !!(sp && sp.kcal), skip2: false, ask: sp && sp.ask ? sp.ask : null, ask2: null });
  openSheet('special', specialSheetHtml(), { full: true, title: tr('יום מיוחד', 'Special day') });
  if (!sp) setTimeout(() => { const i = $('#sheets [data-sp="name"]'); if (i) i.focus(); }, 300);
}
function spRead() {
  const g = (n) => { const e = $(`#sheets [data-sp="${n}"]`); return e ? e.value : SPS[n]; };
  for (const n of ['name', 'kcal', 'kcal2', 'from', 'to']) SPS[n] = String(g(n) || '');
}
function spRefresh() { if (sheetStack.find(s => s.id === 'special')) replaceSheetBody('special', specialSheetHtml()); }
/** The calories of the event (which = 'kcal'), or of each whole day after a first evening ('kcal2'): the debrief first, or a number typed by hand. */
function spKcalHtml(which, label) {
  const second = which === 'kcal2', val = SPS[which], typed = !!val || (second ? SPS.skip2 : SPS.skip);
  const goal = nutSet().goal;
  const quick = [...new Set((spAskWhole(which) ? [goal, 2500, 3500, 4500] : [800, 1500, 2000, 2500]).filter(Boolean))].sort((a, b) => a - b);
  const ask = second ? SPS.ask2 : SPS.ask;
  if (!typed) return `<div class="field"><span>${label}</span>
      <button type="button" class="btn block sp-go" data-act="spAsk" data-w="${which}">${icon('chat', 18)}${tr('תחקור: כמה שאלות קצרות על מה שהיה', 'Debrief: a few short questions about what there was')}</button>
      <button type="button" class="btn block" data-act="spSkip" data-w="${which}">${tr('דילוג על התחקור, אכתוב מספר בעצמי', 'Skip the debrief, I will write a number myself')}</button></div>`;
  return `<label class="field"><span>${label}</span>
      <input class="gnum" type="text" inputmode="numeric" data-sp="${which}" maxlength="6" value="${esc(val)}" placeholder="${tr('למשל 3000', 'For example 3000')}" dir="ltr"></label>
    ${spAskFits(ask, spAskWhole(which), +val.replace(/[,\s]/g, '')) ? `<span class="small muted sp-from">${icon('check', 14)} ${tr('לפי התחקור', 'From the debrief')}</span>` : ''}
    <div class="chips sp-quick" role="group" aria-label="${tr('מספרים מוכנים', 'Ready numbers')}">${quick.map(k => `<button type="button" class="chip" data-act="spKcal" data-w="${which}" data-v="${k}">${fmtNum(k)}${k === goal && spAskWhole(which) ? tr(' (היעד שלי)', ' (my goal)') : ''}</button>`).join('')}
      <button type="button" class="chip tpl" data-act="spAsk" data-w="${which}">${icon('chat', 16)}${tr('תחקור', 'Debrief')}</button></div>`;
}
function specialSheetHtml() {
  const day = getDay(SPS.date, false);
  const logged = hasFood(day) ? Math.round(loggedN(day).k) : 0;
  const modes = [['day', tr('כל היום', 'The whole day')], ['eve', tr('ערב', 'The evening')], ['time', tr('שעות מסוימות', 'Certain hours')]];
  const many = SPS.days > 1, eveMany = SPS.mode === 'eve' && many;
  const last = P.displayDate(addDays(SPS.date, SPS.days - 1));
  const note = SPS.mode === 'day'
    ? tr('ביום הזה ייספר רק המספר של ההערכה. מה שרשום בארוחות נשאר ביומן, אבל לא נספר.', 'This day counts only the number of the estimate. What is written in the meals stays in the diary, but is not counted.') + (logged ? ' ' + tr(`כרגע רשומים בארוחות כ-${fmtNum(logged)} קק״ל.`, `The meals now hold about ${fmtNum(logged)} kcal.`) : '')
    : SPS.mode === 'eve'
      ? (eveMany ? tr(`האירוע מתחיל בערב (מ-${SP_EVE}): ההערכה של הערב מתווספת למה שרשום בארוחות באותו יום. הימים שאחריו, עד ${last}, הם ימים מיוחדים מלאים.`, `The event starts in the evening (from ${SP_EVE}): the evening's estimate is added to what is written in the meals that day. The days after it, until ${last}, are whole special days.`)
        : tr(`ההערכה היא לערב (מ-${SP_EVE}), והיא מתווספת למה שרשום בארוחות באותו יום.`, `The estimate is for the evening (from ${SP_EVE}), and it is added to what is written in the meals that day.`))
      : tr('ההערכה מתווספת למה שרשום בארוחות באותו יום.', 'The estimate is added to what is written in the meals that day.');
  const k1 = eveMany ? tr('כמה קלוריות בערב הראשון?', 'How many calories on the first evening?') : SPS.mode === 'day' ? tr('כמה קלוריות ביום?', 'How many calories that day?') : SPS.mode === 'eve' ? tr('כמה קלוריות בערב?', 'How many calories that evening?') : tr('כמה קלוריות באירוע?', 'How many calories at the event?');
  return sheetHead(`${tr('יום מיוחד', 'Special day')} · ${shortDate(SPS.date)}`) + `<div class="body">
    <form class="stack" data-form="special" autocomplete="off" style="gap:14px">
      <label class="field"><span>${tr('מה האירוע?', 'What is the event?')}</span><input type="text" data-sp="name" maxlength="60" value="${esc(SPS.name)}" placeholder="${tr('למשל: מלון עם חברים', 'For example: hotel with friends')}"></label>
      <div class="chips sp-ideas" role="group" aria-label="${tr('רעיונות לשם', 'Ideas for the name')}">${SP_IDEAS.map(([he, en]) => `<button type="button" class="chip" data-act="spIdea" data-v="${esc(tr(he, en))}">${tr(he, en)}</button>`).join('')}</div>
      <div class="field"><span id="spModeLbl">${tr('מתי?', 'When?')}</span>
        <div class="seg" role="group" aria-labelledby="spModeLbl">${modes.map(([v, l]) => `<button type="button" data-act="spMode" data-v="${v}" aria-pressed="${SPS.mode === v}">${l}</button>`).join('')}</div>
        <span class="small muted">${note}</span></div>
      ${SPS.mode === 'time' ? `<div class="row sp-times" style="gap:10px">
        <label class="field grow"><span>${tr('משעה', 'From')}</span><input type="time" data-sp="from" value="${esc(SPS.from)}"></label>
        <label class="field grow"><span>${tr('עד שעה', 'Until')}</span><input type="time" data-sp="to" value="${esc(SPS.to)}"></label></div>` : ''}
      <div class="row between wrap" style="gap:8px"><span id="spDaysLbl">${tr('כמה ימים האירוע נמשך?', 'How many days does the event last?')}</span>
        <div class="stepper" role="group" aria-labelledby="spDaysLbl"><button type="button" class="iconbtn plain" data-act="spDays" data-d="-1" aria-label="${tr('יום פחות', 'One day less')}">${icon('minus', 18)}</button><span class="val" style="min-width:64px" aria-live="polite">${SPS.days} ${plural(SPS.days, 'יום', 'ימים', 'day', 'days')}</span><button type="button" class="iconbtn plain" data-act="spDays" data-d="1" aria-label="${tr('יום נוסף', 'One more day')}">${icon('plus', 18)}</button></div></div>
      ${many && !eveMany ? `<span class="small muted">${tr(`אותו אירוע ואותה הערכה יירשמו בכל אחד מהימים ${P.displayDate(SPS.date)}–${last}. אחר כך אפשר לשנות כל יום בנפרד.`, `The same event and estimate are written on each of the days ${P.displayDate(SPS.date)}–${last}. Each day can be changed on its own afterwards.`)}</span>` : ''}
      ${spKcalHtml('kcal', k1)}
      ${eveMany ? spKcalHtml('kcal2', tr('כמה קלוריות בכל יום מלא שאחריו?', 'How many calories on each whole day after it?')) : ''}
      ${SPS.err ? `<div class="small warn-t" role="alert">${esc(SPS.err)}</div>` : ''}
      <button type="submit" class="btn primary big block">${icon('check', 20)}${tr('שמירה', 'Save')}</button>
      ${SPS.had ? `<button type="button" class="btn danger block" data-act="spDelete">${icon('trash', 18)}${tr('ביטול היום המיוחד', 'Remove the special day')}</button>` : ''}
    </form></div>`;
}
/** A calories field as a number: [n] when it is fine (0 when empty), or [null, message]. */
function spNum(v) {
  const raw = String(v || '').replace(/[,\s]/g, '');
  if (raw && !/^\d+$/.test(raw)) return [null, tr('בקלוריות כותבים מספר בלבד, למשל 3000.', 'Calories take a number only, for example 3000.')];
  if (+raw > SP_MAX_KCAL) return [null, tr(`המספר גדול מדי. אפשר עד ${fmtNum(SP_MAX_KCAL)} קק״ל ליום.`, `The number is too big. Up to ${fmtNum(SP_MAX_KCAL)} kcal a day.`)];
  return [+raw || 0];
}
function specialSubmit() {
  spRead();
  const eveMany = SPS.mode === 'eve' && SPS.days > 1;
  const [k1, e1] = spNum(SPS.kcal), [k2, e2] = eveMany ? spNum(SPS.kcal2) : [0];
  if (k1 == null || k2 == null) { SPS.err = e1 || e2; spRefresh(); return; }
  const first = spClean({ name: SPS.name, mode: SPS.mode === 'day' ? 'day' : 'time', kcal: k1, from: SPS.mode === 'eve' ? SP_EVE : SPS.from, to: SPS.mode === 'eve' ? '' : SPS.to, ask: spAskFits(SPS.ask, SPS.mode === 'day', k1) });
  if (!first) { SPS.err = tr('כתוב שם לאירוע או הערכת קלוריות.', 'Write a name for the event or a calorie estimate.'); spRefresh(); return; }
  // an event that starts in the evening: the days after the first are whole special days, with a number of their own
  const rest = eveMany ? spClean({ name: SPS.name, mode: 'day', kcal: k2, ask: spAskFits(SPS.ask2, true, k2) }) || spClean({ name: spName(first), mode: 'day' }) : first;
  const snaps = [];
  for (let i = 0; i < SPS.days; i++) { const iso = addDays(SPS.date, i); snaps.push([iso, snapshotDay(iso)]); setSpecial(iso, i ? rest : first); }
  save(); closeSheet(); render({ keepScroll: true }); reportToday();
  const undo = { label: tr('ביטול', 'Undo'), fn: () => { for (const [iso, snap] of snaps) { if (snap) db.days[iso] = snap; else delete db.days[iso]; } save(); render({ keepScroll: true }); reportToday(); } };
  const none = !first.kcal ? tr(', בלי הערכת קלוריות', ', with no calorie estimate') : '';
  toast((SPS.days > 1 ? tr(`היום המיוחד נשמר ל-${SPS.days} ימים`, `The special day was saved for ${SPS.days} days`) : tr('היום המיוחד נשמר', 'The special day was saved')) + none, SPS.days > 1 || !SPS.had ? undo : undefined);
}

/* ---------- actions ---------- */
const SP_ACT = {
  openSpecial() { openSpecial(S.date); },
  spIdea(el) { spRead(); SPS.name = el.dataset.v; SPS.err = ''; spRefresh(); },
  spKcal(el) { spRead(); SPS[el.dataset.w === 'kcal2' ? 'kcal2' : 'kcal'] = el.dataset.v; SPS.err = ''; spRefresh(); },
  spMode(el) { spRead(); SPS.mode = ['eve', 'time'].includes(el.dataset.v) ? el.dataset.v : 'day'; SPS.err = ''; spRefresh(); },
  spDays(el) { spRead(); SPS.days = Math.max(1, Math.min(14, SPS.days + (+el.dataset.d || 0))); spRefresh(); },
  spSkip(el) {
    spRead(); const w = el.dataset.w === 'kcal2' ? 'kcal2' : 'kcal';
    SPS[w === 'kcal2' ? 'skip2' : 'skip'] = true; spRefresh();
    const i = $(`#sheets [data-sp="${w}"]`); if (i) i.focus();
  },
  spAsk(el) { openSpAsk(el.dataset.w === 'kcal2' ? 'kcal2' : 'kcal'); },
  spAns(el) { const q = spQuestions(SPA.whole).find(x => x.k === el.dataset.k); if (q && q.opts.some(o => o[0] === el.dataset.v)) { SPA.a[q.k] = el.dataset.v; replaceSheetBody('spask', spAskHtml()); } },
  spAskUse() {
    const r = spAskKcal(SPA.a, SPA.whole); if (!r) return;
    const second = SPA.which === 'kcal2';
    SPS[SPA.which] = String(r.kcal); SPS[second ? 'ask2' : 'ask'] = clone(SPA.a); SPS[second ? 'skip2' : 'skip'] = true; SPS.err = '';
    closeSheet(); spRefresh();
  },
  spAskSkip() {
    const w = SPA.which, second = w === 'kcal2';
    SPS[second ? 'skip2' : 'skip'] = true;
    closeSheet(); spRefresh();
    const i = $(`#sheets [data-sp="${w}"]`); if (i) i.focus();
  },
  /** The debrief by the chat instead: the chat asks its own short questions and sets the event when the user agrees. */
  spAskChat() {
    spRead();
    const whole = SPA.whole, name = SPS.name.trim(), d = P.displayDate(SPS.date);
    const what = whole ? tr('יום מיוחד', 'a special day') : SPS.mode === 'eve' ? tr('ערב מיוחד', 'a special evening') : tr('אירוע מיוחד', 'a special event');
    const text = tr(`יש לי ${what}${name ? ` (${name})` : ''} ב-${d}. תתחקר אותי בקצרה על מה שאכלתי ותעריך את הקלוריות.`, `I have ${what}${name ? ` (${name})` : ''} on ${d}. Debrief me briefly about what I ate and estimate the calories.`);
    while (sheetStack.length) closeSheet();
    S.tab = 'chat'; render();
    aiSend(text);
  },
  spDelete() {
    const iso = SPS.date, snap = snapshotDay(iso);
    setSpecial(iso, null);
    save(); closeSheet(); render({ keepScroll: true }); reportToday();
    toast(tr('היום המיוחד בוטל', 'The special day was removed'), { label: tr('ביטול', 'Undo'), fn: () => { restoreDay(iso, snap); reportToday(); } });
  },
};
