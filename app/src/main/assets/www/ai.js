'use strict';
/* AI chat about your food diary (Google Gemini, free tier).
   Everything — the chat, what the assistant remembers, your key — is stored only on the phone.
   Loaded before app.js; runs only when app.js calls it. */

const AI_BASE = 'https://generativelanguage.googleapis.com/v1beta/';
const AI = { busy: false, reqId: null, streamText: '', model: null, onDone: null, slowMs: 35000 /* no words after this long: switch to the other model */ };

/* Several conversations ("pages"). db.ai.chats holds them; aiDb().messages is the open one. */
const AI_MAX_CHATS = 40;
function aiDb() {
  if (!db.ai || typeof db.ai !== 'object') db.ai = { memory: [] };
  const ai = db.ai;
  ai.memory = ai.memory || [];
  const desc = Object.getOwnPropertyDescriptor(ai, 'messages');
  if (!Array.isArray(ai.chats) || (desc && !desc.get)) {
    // older versions kept one chat in db.ai.messages
    const old = desc && !desc.get && Array.isArray(ai.messages) ? ai.messages : [];
    delete ai.messages;
    if (!Array.isArray(ai.chats)) ai.chats = [];
    if (old.length) { const c = { id: 'c' + uid(), t: old[0].t || new Date().toISOString(), messages: old }; ai.chats.push(c); ai.cur = c.id; }
  }
  if (!Object.getOwnPropertyDescriptor(ai, 'messages')) {
    Object.defineProperty(ai, 'messages', { enumerable: false, configurable: true, get() { return curChat().messages; }, set(v) { curChat().messages = v; } });
  }
  return ai;
}
function curChat() {
  const ai = db.ai;
  let c = ai.chats.find(x => x.id === ai.cur);
  if (!c) {
    c = ai.chats[ai.chats.length - 1];
    if (!c) { c = { id: 'c' + uid(), t: new Date().toISOString(), messages: [] }; ai.chats.push(c); }
    ai.cur = c.id;
  }
  if (!Array.isArray(c.messages)) c.messages = [];
  return c;
}
function chatTitle(c) {
  if (c.title) return c.title;
  const first = (c.messages || []).find(m => m.role === 'user' && m.text);
  if (!first) return tr('שיחה חדשה', 'New chat');
  const t = first.text.replace(/\s+/g, ' ').trim();
  return t.length > 48 ? t.slice(0, 46) + '…' : t;
}
function newChat() {
  const ai = aiDb();
  const cur = curChat();
  if (!cur.messages.length) return false;
  const c = { id: 'c' + uid(), t: new Date().toISOString(), messages: [] };
  ai.chats.push(c); ai.cur = c.id;
  // keep the newest conversations; very old ones go first
  while (ai.chats.length > AI_MAX_CHATS) ai.chats.shift();
  AI.draft = '';
  return true;
}
function aiSet() {
  const s = db.settings;
  if (!s.ai) s.ai = { key: '', model: '', fallback: '', autoMemory: true, allowLog: true };
  return s.ai;
}

/**
 * The two models the chat can answer with, in the order it tries them. It starts with the fast (lighter) one
 * unless "smart" was chosen in the settings; the other one is the second try when Google is busy or at the free limit.
 */
function aiChatModels() {
  const s = aiSet(), main = s.model || 'gemini-flash-latest';
  const lite = s.fallback && s.fallback !== main ? s.fallback : '';
  if (!lite) return { first: main, second: '', fast: false, choice: false };
  return s.speed === 'smart' ? { first: main, second: lite, fast: false, choice: true } : { first: lite, second: main, fast: true, choice: true };
}

/* ---------- transport: native (no CORS, works in the app) or fetch (browser) ---------- */
const aiPending = {};
function aiHttpGet(path) {
  const key = aiSet().key;
  return new Promise((resolve) => {
    const id = 'g' + uid();
    if (A && A.aiGet) { aiPending[id] = resolve; A.aiGet(id, path, key); return; }
    fetch(AI_BASE + path, { headers: { 'x-goog-api-key': key } })
      .then(async r => resolve({ code: r.status, body: await r.text() }))
      .catch(e => resolve({ code: 0, body: String(e) }));
  });
}
window.onAiHttp = (id, code, body) => { const f = aiPending[id]; delete aiPending[id]; if (f) f({ code, body }); };

function aiStream(model, body, handlers) {
  const id = 's' + uid();
  AI.reqId = id;
  aiPending[id] = handlers;
  const key = aiSet().key;
  if (A && A.aiStream) { A.aiStream(id, model, key, JSON.stringify(body)); return id; }
  // browser fallback (used while developing)
  const ctl = new AbortController(); aiCtl[id] = ctl;
  fetch(`${AI_BASE}models/${model}:streamGenerateContent?alt=sse`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key }, body: JSON.stringify(body), signal: ctl.signal })
    .then(async (r) => {
      if (!r.ok) { window.onAiError(id, r.status, await r.text()); return; }
      const reader = r.body.getReader(); const dec = new TextDecoder(); let buf = '';
      for (;;) {
        const { value, done } = await reader.read(); if (done) break;
        buf += dec.decode(value, { stream: true });
        let i; while ((i = buf.indexOf('\n')) >= 0) { const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1); if (line.startsWith('data:')) window.onAiChunk(id, line.slice(5).trim()); }
      }
      window.onAiDone(id);
    }).catch(e => window.onAiError(id, navigator.onLine === false ? 0 : -1, String(e)))
    .finally(() => { delete aiCtl[id]; });
  return id;
}
const aiCtl = {};
/** Stops a request without telling its handlers. */
function aiCancelReq(id) {
  if (!id) return;
  delete aiPending[id];
  if (A && A.aiCancel) A.aiCancel(id);
  if (aiCtl[id]) { try { aiCtl[id].abort(); } catch (e) { } delete aiCtl[id]; }
}
window.onAiChunk = (id, json) => {
  const h = aiPending[id]; if (!h) return;
  try {
    const d = JSON.parse(json);
    const parts = (((d.candidates || [])[0] || {}).content || {}).parts || [];
    const text = parts.filter(p => !p.thought && typeof p.text === 'string').map(p => p.text).join('');
    if (text) h.chunk(text);
    const fr = ((d.candidates || [])[0] || {}).finishReason;
    if (fr === 'MAX_TOKENS') h.truncated && h.truncated();
    if (fr && fr !== 'STOP' && fr !== 'MAX_TOKENS' && !text) h.blocked && h.blocked(fr);
  } catch (e) { }
};
window.onAiDone = (id) => { const h = aiPending[id]; delete aiPending[id]; if (h) h.done(); };
window.onAiError = (id, code, body) => { const h = aiPending[id]; delete aiPending[id]; if (h) h.error(code, body); };

/* ---------- choosing a free model ---------- */
function verNum(name) { const m = name.match(/gemini-(\d+(?:\.\d+)?)/); return m ? parseFloat(m[1]) : 0; }
async function aiPickModels() {
  const r = await aiHttpGet('models?pageSize=200');
  if (r.code === 400 || r.code === 401 || r.code === 403) return { error: 'key', detail: r.body };
  if (r.code !== 200) return { error: 'net', detail: r.body };
  let list = [];
  try { list = JSON.parse(r.body).models || []; } catch (e) { }
  const ok = list.filter(m => (m.supportedGenerationMethods || []).includes('generateContent'))
    .map(m => m.name.replace(/^models\//, ''))
    .filter(n => /^gemini/.test(n) && /flash/.test(n) && !/(image|tts|audio|live|embedding|vision|thinking-exp|native|computer)/.test(n));
  const score = (n) => verNum(n) * 10 + (/latest/.test(n) ? 5 : 0) - (/preview|exp/.test(n) ? 3 : 0) - (/lite/.test(n) ? 20 : 0);
  ok.sort((a, b) => score(b) - score(a));
  const main = ok.includes('gemini-flash-latest') ? 'gemini-flash-latest' : ok[0];
  const lite = ok.includes('gemini-flash-lite-latest') ? 'gemini-flash-lite-latest' : ok.find(n => /lite/.test(n) && n !== main);
  return { main: main || 'gemini-flash-latest', lite: lite || '', all: ok };
}

/* ---------- what the assistant knows ---------- */
function aiDiaryContext() {
  const dates = allDatesSorted();
  const recent = dates.slice().reverse();
  let txt = '', n = 0;
  for (const iso of recent) {
    const d = db.days[iso];
    const t = dayText(iso) + (nutOn() && hasFood(d) ? '\n• ' + tr('הערכת תזונה: ', 'Nutrition estimate: ') + nutLine(d) : '');
    if (txt.length + t.length > 45000) break;
    txt = t + '\n\n' + txt; n++;
  }
  const older = dates.length - n;
  return (older > 0 ? `(${older} older days not shown)\n\n` : '') + (txt || '(the diary is empty so far)');
}
function aiSystemPrompt() {
  const now = new Date();
  const iso = todayISO();
  const w = W();
  const mem = aiDb().memory;
  const lang = LANG === 'en' ? 'English' : 'Hebrew';
  return `You are a warm, practical companion inside the user's food-diary app ("${tr('יומן אוכל', 'Food Diary')}"). You talk with the user about what they ate, their habits, water, their gym workouts, and ideas for meals, using their real diary below. Diary lines that start with "אימון"/"Workout" are gym sessions: "3x10 60 ק״ג" means 3 sets of 10 reps with 60 kg; "12/10/8x40/45/50" lists each set's reps and kg.

Reply in ${lang} unless the user writes in another language. Keep answers short and friendly (usually 2–6 sentences or a short list). Use the diary to give concrete, personal answers (dates, foods, amounts). Do not invent diary entries.

You are not a doctor or dietitian. For medical conditions, medications, pregnancy, allergies or strong symptoms, give general information only and suggest talking to a doctor or registered dietitian. Never encourage extreme restriction, skipping meals, or very low calorie intake. If the user seems distressed about food or body, be gentle and suggest professional support.

MEMORY — things the user told you before (id: fact):
${mem.length ? mem.map(m => `${m.id}: ${m.text}`).join('\n') : '(nothing yet)'}

To save something worth remembering for future chats (preferences, dislikes, allergies, goals, routines, important life context, or anything the user asks you to remember), add a tag: <remember>short fact in ${lang}</remember>. Don't save trivial things or things already in memory. To delete an outdated or wrong fact, or when asked to forget: <forget id="m..."/>.
${aiSet().allowLog ? `
LOGGING — when the user tells you they ate or drank something and it is not already in the diary for that day, add it with a tag (one tag per meal):
<log date="YYYY-MM-DD" meal="breakfast|lunch|dinner|snack">items in the user's words, e.g. 2 פרוסות לחם, חביתה</log>
For water: <water date="YYYY-MM-DD" ml="250"/>
For a gym workout they did (exercises, sets x reps, kg, minutes): <workout date="YYYY-MM-DD">exercises, e.g. סקוואט 4x8 80 קג, ריצה 5 קמ 28:30</workout>
- This ADDS exercises to that day. To set or update a day's whole workout (replacing what is there), add mode="replace" (optional title="…"). To delete a day's workout: <workout date="YYYY-MM-DD" mode="delete"/>
- For several days at once use dates="YYYY-MM-DD,YYYY-MM-DD,…" instead of date, e.g. <workout dates="2026-11-02,2026-11-05" mode="replace">לחיצת חזה 3x10 60 קג, מתח 3x8</workout>
- "My gym days" / "all my workouts" means the days that already have a workout line in the diary below; list them in dates. If it is unclear which days or which exercises, ask first.
When they tell you their body weight: <weight date="YYYY-MM-DD" kg="82.4"/>
A special day (a hotel with friends, a birthday, a wedding, a trip: an event where listing every food makes no sense), when the user gives ONE calorie number of their own for it: <special date="YYYY-MM-DD" name="מלון עם חברים" kcal="3500"/>
- Like this it is an estimate for the WHOLE day: that day then counts only this number, and foods logged on it are not counted. For an event that is only part of the day add the hours, from="19:00" to="23:00" (or mode="time" when no hours were said): the number is then ADDED to the food logged that day. A special EVENING is from="18:00" with no to.
- days="3" writes the same event on the days that follow too. An event that starts in the evening and goes on (a hotel from Thursday evening): one <special> with from="18:00" for the first day, and a second <special> with the next date and days="…" for the whole days after it. A new <special> for a date replaces the one that is there; <special date="YYYY-MM-DD" mode="delete"/> removes it.
- The number: when the user gives one, use it as it is. When they name the event with no number, DEBRIEF them first, unless they ask to skip it ("בלי תחקור", "דלג", "skip"): in ONE short message ask what kind of meal it was (restaurant, buffet, festive meal at home, barbecue, fast food, light refreshments), how much they ate, and whether there were starters or bread, dessert, sweet drinks and alcohol. From the answers give a rough estimate with one line on how you reached it, and write the <special> only after they agree to the number. If they skip the debrief, ask only for their own number. Never write a number they did not give or agree to.
- A diary line "יום מיוחד" / "Special day" shows such a day: use its number as it is and do not ask what was eaten there.
Dates in tags are always YYYY-MM-DD; dates="…" with a comma list works in every tag.

CHANGING what is already in the diary — when the user corrects or removes something that is already logged (another amount, "it was a small piece", another food, "delete the pizza", "that was dinner, not lunch"):
- Food: rewrite that whole meal with <log date="YYYY-MM-DD" meal="lunch" mode="replace">the meal's full corrected list</log>. Copy every other item of that meal exactly as the diary shows it; an item you leave out is deleted. Do NOT also add the corrected item with a normal <log>.
- To empty a meal: <log date="YYYY-MM-DD" meal="lunch" mode="delete"/>
- To move food to another meal or day: mode="replace" on the meal it is in (without it), and a normal <log> for where it belongs.
- One food on ALL days at once (replace it by another food, or rename it): <swap from="משקה קפה" to="משקה חלבון"/>. The app goes over the whole diary itself, also days that are not shown to you, and keeps the amounts. Write the food in from="…" as the diary shows it. To limit it: since="YYYY-MM-DD", until="YYYY-MM-DD", meal="breakfast". To delete a food from every day: <swap from="…" mode="delete"/>. So never say that you cannot change many days or past days: use <swap>, or dates="…" in the other tags.
- Water: <water date="YYYY-MM-DD" ml="1500" mode="set"/> makes that day's total 1500 ml (ml="0" clears it).
- Weight: a new <weight> for the same date replaces the old one; <weight date="YYYY-MM-DD" mode="delete"/> removes it.
- The nutrition values of a food itself, when the user states them (from a package, for example): <food name="יוגורט" per="100g" kcal="62" protein="4.5" carbs="5" fat="3"/>, or for one unit: <food name="לחם" per="unit" grams="30" kcal="75"/> (grams = the weight of one unit or serving; give only what the user said). This changes how the food counts on EVERY day, so use it only for the food in general, never for one meal; <food name="…" mode="reset"/> goes back to the app's values.
Change only what the user asked for. If it is not clear which day, meal or item they mean, ask first.
If the meal isn't clear, choose by time (before 11:00 breakfast, 11–16 lunch, 16–21 dinner, otherwise snack). Don't log things they only plan or consider eating.` : `
LOGGING from the chat is turned OFF in the app settings, so you cannot change the diary. If the user asks you to log or change something, tell them to turn on "${tr('לרשום ולתקן ביומן מה שאני מספר בצ׳אט', 'Log and correct the diary from what I tell the chat')}" in ${tr('הגדרות › צ׳אט AI', 'Settings › AI chat')}.`}
Tags are hidden from the user and handled by the app; mention briefly in words what you saved or logged.
IMPORTANT: the diary changes ONLY through tags. Never say that you logged, added, updated, changed or deleted something unless the matching tags are in this same reply. If you cannot do something with the tags below, say so honestly.

NUTRITION: the "Nutrition estimate" lines are the app's rough estimates from average food values and usual portions, not measurements; say so when it matters. A food written without a number counts as ONE piece (one slice of bread, one slice of pizza, one egg); a plural without a number ("שקדים") counts as a usual portion. So when you log, write the number the user said, and write none when they gave none. A food written as small ("קטן", "קטנה", "small") counts as about 70% of its usual weight, and as large ("גדול", "גדולה", "large") as about 140%; keep that word in what you log when the user said it ("חתיכת עוגה קטנה"). ${nutSet().goal ? `Daily calorie goal: ${nutSet().goal} kcal (weekly ${weekGoal()}).` : 'No calorie goal set.'} ${nutTargetAi()}

WEIGHT LOG (kg):
${weightContext()}${healthContext()}

WATER: daily goal ${w.goalMl} ml; main bottle ${mainBottle().ml} ml; glass ${w.cupMl} ml.

THE DIARY (newest last):
${aiDiaryContext()}

NOW: today is ${P.weekdayName(iso)} ${P.displayDate(iso)} (${iso}), time ${pad(now.getHours())}:${pad(now.getMinutes())}. Eaten today so far: ${hasFood(db.days[iso]) ? nutLine(db.days[iso]) : 'nothing logged'}. Water today: ${dayWaterMl(db.days[iso])} ml.`;
}
function aiContents() {
  const msgs = aiDb().messages.filter(m => m.text && !m.error).slice(-80);
  const out = [];
  for (const m of msgs) {
    const role = m.role === 'user' ? 'user' : 'model';
    if (out.length && out[out.length - 1].role === role) out[out.length - 1].parts[0].text += '\n\n' + (m.raw || m.text);
    else out.push({ role, parts: [{ text: m.raw || m.text }] });
  }
  while (out.length && out[0].role !== 'user') out.shift();
  return out;
}

/* ---------- tags the model writes ---------- */
const TAG_RE = /<(remember)>([\s\S]*?)<\/remember>|<forget\s+id="([^"]+)"\s*\/?>(?:<\/forget>)?|<log\b([^>]*?)(?:\/>|>([\s\S]*?)<\/log>)|<water\s+([^>]*?)\/?>(?:<\/water>)?|<workout\b([^>]*?)(?:\/>|>([\s\S]*?)<\/workout>)|<weight\s+([^>]*?)\/?>(?:<\/weight>)?|<food\s+([^>]*?)\/?>(?:<\/food>)?|<swap\s+([^>]*?)\/?>(?:<\/swap>)?|<special\s+([^>]*?)\/?>(?:<\/special>)?/g;
function attrs(s) { const o = {}; String(s || '').replace(/(\w+)\s*=\s*["“”']([^"“”']*)["“”']/g, (m, k, v) => { o[k.toLowerCase()] = v; }); return o; }
/** "2026-11-03", "3/11/2026", "03.11.26", "3/11" -> ISO date, or null. */
function tagDate(v) {
  v = String(v || '').trim();
  let m = v.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (m) return `${m[1]}-${pad(+m[2])}-${pad(+m[3])}`;
  m = v.match(/^(\d{1,2})[\/.\-](\d{1,2})(?:[\/.\-](\d{2,4}))?$/);
  if (m) {
    let y = m[3] ? +m[3] : new Date().getFullYear();
    if (y < 100) y += 2000;
    const iso = `${y}-${pad(+m[2])}-${pad(+m[1])}`;
    if (!m[3] && iso > todayISO()) return `${y - 1}-${pad(+m[2])}-${pad(+m[1])}`;
    return iso;
  }
  return null;
}
/** The dates a tag applies to: dates="a,b,c" or date="a"; today when neither is given. */
function tagDates(a) {
  const list = String(a.dates || '').split(/[,;\s]+/).map(tagDate).filter(Boolean);
  if (list.length) return Array.from(new Set(list)).sort();
  return [tagDate(a.date) || todayISO()];
}
function stripTags(text) {
  return text.replace(TAG_RE, '')
    .replace(/<(remember|log|water|forget|workout|weight|food|swap|special)\b[^]*$/i, '') // a tag still streaming in
    .replace(/\n{3,}/g, '\n\n').trim();
}
/**
 * Makes one meal of a day exactly the list the model wrote (an empty list empties it). Entries that did not change
 * stay untouched, with their ids and product values; the same food with another amount keeps its product values.
 * Returns what the meal was before and a short text of what changed, or null when nothing changed.
 */
function replaceMeal(date, meal, items) {
  const day = getDay(date, items.length > 0);
  const old = day ? (day.meals[meal] || []) : [];
  if (!day || (!old.length && !items.length)) return null;
  const prev = clone(old);
  const shown = (it) => P.formatItem(it.amb && it.said ? Object.assign({}, it, { name: it.said }) : it);
  const key = (it) => shown(it).toLowerCase().replace(/[\s,.;]+/g, ' ').trim();
  const food = (it) => { const r = resolveFood(it.name); return nk(r ? r.name : it.name); };
  const pool = old.slice(), slots = [], fresh = [];
  for (const it of items) {
    const k = pool.findIndex(o => key(o) === key(it));
    if (k >= 0) slots.push(pool.splice(k, 1)[0]); else { slots.push(null); fresh.push(it); }
  }
  if (!fresh.length && !pool.length) return null;   // the same meal, maybe in another order
  day.meals[meal] = [];
  const added = fresh.length ? addItemsToMeal(date, meal, fresh, true, true) : [];
  const changed = [], plus = [];
  for (const it of added) {
    const k = pool.findIndex(o => food(o) === food(it));
    if (k >= 0) { const o = pool.splice(k, 1)[0]; if (o.prod && !it.prod) it.prod = o.prod; changed.push(`${shown(o)} ${tr('←', '→')} ${shown(it)}`); }
    else plus.push(shown(it));
  }
  let n = 0;
  getDay(date, true).meals[meal] = slots.map(x => x || added[n++]);
  if (!items.length) cleanupDay(date);
  save();
  const parts = changed.slice();
  if (plus.length) parts.push(tr('נוסף: ', 'added: ') + plus.join(', '));
  if (pool.length) parts.push(tr('נמחק: ', 'removed: ') + pool.map(shown).join(', '));
  return { prev, text: parts.join(' · ') };
}
/**
 * <food name="…" per="100g|unit" kcal protein carbs fat grams/> — the values the app counts for a food, on every day
 * (the same thing the value editor saves); mode="reset" goes back to the app's own values.
 */
function setFoodValues(a) {
  const name = String(a.name || '').trim();
  if (!name) return null;
  const r = resolveFood(name) || { name, cat: catOf(name) };
  db.nut = db.nut || {};
  const prev = db.nut[r.name] ? clone(db.nut[r.name]) : null;
  if (/^(reset|delete|default|remove|clear)$/i.test(a.mode || '')) {
    if (!prev) return null;
    delete db.nut[r.name]; nutInvalidate(); save();
    return { type: 'food', mode: 'reset', name: r.name, prev };
  }
  const num = (...v) => { for (const x of v) { const y = parseFloat(String(x == null ? '' : x).replace(',', '.')); if (isFinite(y) && y >= 0) return y; } return null; };
  const cur = NU.nutFor(r.name, r.cat, db.nut) || { k: 0, p: 0, c: 0, f: 0, serving: 100, piece: 100 };
  const gk = (prev && prev.gk) || NU.editWeightKey(cur);
  const inG = num(a.grams, a.g, a.weight);
  const g = inG > 0 ? inG : (cur[gk] || 100);
  const to100 = /^(unit|piece|serving|portion|one|1)$/i.test(a.per || '') ? 100 / g : 1;
  const inK = num(a.kcal, a.k, a.calories), inP = num(a.protein, a.p), inC = num(a.carbs, a.c), inF = num(a.fat, a.f);
  if (inK == null && inP == null && inC == null && inF == null && !(inG > 0)) return null;
  // 3 decimals per 100 g, so that values given for one unit come back as the same numbers
  const v = (x, was) => Math.round((x == null ? (+was || 0) : x * to100) * 1000) / 1000;
  const e = { k: v(inK, cur.k), p: v(inP, cur.p), c: v(inC, cur.c), f: v(inF, cur.f), g, gk };
  if (!(e.k > 0) || e.k > 900 || e.p > 100 || e.c > 100 || e.f > 100 || g > 2000) return null;   // not values of a food
  db.nut[r.name] = e; nutInvalidate(); save();
  return { type: 'food', name: r.name, prev, k: e.k, p: e.p, c: e.c, f: e.f, g: e.g, gk };
}
/**
 * <swap from="משקה קפה" to="משקה חלבון"/> — every entry of one food, on all days (or since/until, or one meal),
 * becomes another food; the amounts stay. mode="delete" removes the entries instead. The app does it itself, so it
 * also reaches days the model was not shown. Returns the action (with what is needed to undo it), or null.
 */
function swapFood(a) {
  const from = String(a.from || '').trim();
  const del = /^(delete|remove|clear)$/i.test(a.mode || '');
  if (!from) return null;
  const L = lex();
  const canon = (x) => { const k = nk(NU.stripSize(x) || x); return nk(L.aliases[k] || k); };
  const sizeOf = (name) => (NU.stripSize(name) !== name ? String(name).split(/\s+/).filter(w => NU.stripSize(w) === '').join(' ') : '');
  const want = canon(from);
  let to = null;
  if (!del) {
    // one food becomes one food. A name of two known words ("חלב שקדים") is read as two foods; here it is one name.
    const parsed = /[,;+]/.test(a.to || '') ? [] : P.parseItems(String(a.to || ''), L);
    if (!parsed.length || parsed.some((x, k) => k > 0 && (x.qty != null || x.unit))) return null;
    to = parsed.length === 1 ? parsed[0] : { name: parsed.map(x => x.said || x.name).join(' '), qty: parsed[0].qty, unit: parsed[0].unit };
    if (canon(to.name) === want) return null;
  }
  // Two foods written side by side used to be read as two entries ("משקה קפה" -> "משקה", "קפה"). When no entry has
  // the whole name, such a pair in a row is what the user sees as that food.
  const words = from.split(/\s+/).filter(Boolean);
  const run = words.length >= 2 ? words.map(w => { const q = P.parseItems(w, L); return q.length === 1 && resolveFood(q[0].name) ? canon(q[0].name) : null; }) : [];
  const since = tagDate(a.since), until = tagDate(a.until), meals = MEALS.includes(a.meal) ? [a.meal] : MEALS;
  const dates = Object.keys(db.days).filter(d => !(since && d < since) && !(until && d > until)).sort();
  const changes = [], touched = [];
  let n = 0;
  // the new food takes the place of an entry: its amount, its extras and its size word stay
  const put = (it, size, extra) => {
    it.name = to.name + (size && NU.stripSize(to.name) === to.name ? ' ' + size : '');
    if (to.said) it.said = to.said; else delete it.said;
    if (to.qty != null || to.unit) { it.qty = to.qty == null ? null : to.qty; it.unit = to.unit || null; }
    if (extra && extra.length) it.with = (it.with || []).concat(extra);
    delete it.amb; delete it.prod;
    touched.push(it);
  };
  const each = (fn) => { for (const date of dates) { for (const meal of meals) fn(date, meal, db.days[date].meals[meal] || []); } };
  // changes are noted from the end of each meal to its start, so that undoing them in reverse puts entries back in order
  each((date, meal, list) => {
    for (let i = list.length - 1; i >= 0; i--) {
      const it = list[i];
      const main = canon(it.name) === want || (it.said && canon(it.said) === want);
      const wi = (it.with || []).map((w, k) => (canon(w) === want ? k : -1)).filter(k => k >= 0);
      if (!main && !wi.length) continue;
      changes.push({ date, meal, idx: i, prev: clone(it) }); n++;
      if (main && del) { list.splice(i, 1); continue; }
      if (main) put(it, sizeOf(it.name));
      if (wi.length) it.with = del ? it.with.filter((w, k) => !wi.includes(k)) : it.with.map((w, k) => (wi.includes(k) ? to.name : w));
    }
  });
  if (!n && run.length >= 2 && run.every(Boolean)) each((date, meal, list) => {
    for (let i = list.length - run.length; i >= 0; i--) {
      if (!run.every((r, j) => canon(list[i + j].name) === r && (j === 0 || (list[i + j].qty == null && !list[i + j].unit)))) continue;
      const part = list.slice(i, i + run.length);
      for (let j = run.length - 1; j >= 0; j--) changes.push({ date, meal, idx: i + j, prev: clone(list[i + j]) });
      n++;
      if (del) { list.splice(i, run.length); }
      else { list.splice(i + 1, run.length - 1); put(list[i], part.map(x => sizeOf(x.name)).find(Boolean) || '', part.slice(1).flatMap(x => x.with || [])); }
      i -= run.length - 1;
    }
  });
  if (!n) return null;
  if (del) dates.forEach(cleanupDay);
  if (touched.length) { learnFoods(touched); if (typeof nutAiAuto === 'function') nutAiAuto([touched[0]]); }
  nutInvalidate(); save();
  return { type: 'swap', mode: del ? 'delete' : 'swap', from, to: to ? to.name : '', n, days: new Set(changes.map(c => c.date)).size, changes };
}
function applyTags(raw, msg) {
  const actions = [];
  const ai = aiDb();
  let m;
  TAG_RE.lastIndex = 0;
  while ((m = TAG_RE.exec(raw))) {
    if (m[1] && aiSet().autoMemory) {
      const text = m[2].trim();
      if (text && !ai.memory.some(x => x.text === text)) { const id = 'm' + uid().slice(-6); ai.memory.push({ id, text, t: new Date().toISOString() }); actions.push({ type: 'remember', id, text }); }
    } else if (m[3]) {
      const i = ai.memory.findIndex(x => x.id === m[3]);
      if (i >= 0) { const f = ai.memory.splice(i, 1)[0]; actions.push({ type: 'forget', text: f.text, fact: f }); }
    } else if (m[4] != null && aiSet().allowLog) {
      const a = attrs(m[4]);
      const meal = MEALS.includes(a.meal) ? a.meal : 'snack';
      const mode = /^(replace|set|update|edit|change)$/i.test(a.mode || '') ? 'replace' : /^(delete|remove|clear)$/i.test(a.mode || '') ? 'delete' : 'add';
      for (const date of tagDates(a)) {
        const items = mode === 'delete' ? [] : P.parseItems(m[5] || '', lex());
        if (mode === 'add') {
          if (!items.length) break;
          const added = addItemsToMeal(date, meal, items, true, true);
          actions.push({ type: 'log', date, meal, ids: added.map(x => x.id), text: added.map(x => P.formatItem(x)).join(', ') });
          continue;
        }
        // a change must name its meal (a guessed one could rewrite the wrong meal), and an empty "replace" changes nothing
        if (!MEALS.includes(a.meal) || (mode === 'replace' && !items.length)) continue;
        const r = replaceMeal(date, meal, items);
        if (r) actions.push({ type: 'log', mode, date, meal, prev: r.prev, text: r.text });
      }
    } else if (m[6] != null && aiSet().allowLog) {
      const a = attrs(m[6]);
      const ml = Math.round(+a.ml || 0);
      if (/^(set|replace|update|total|delete|clear)$/i.test(a.mode || '')) {
        // the day's total becomes this amount; without a readable number nothing changes (only "delete" clears)
        const clear = /^(delete|clear)$/i.test(a.mode), given = /^\s*\d+(?:[.,]\d+)?\s*$/.test(a.ml || '');
        const to = clear ? 0 : ml;
        if ((clear || given) && to >= 0 && to <= 10000) for (const date of tagDates(a)) {
          const d = getDay(date, to > 0);
          if (!d || drinksMl(d) === to) continue;
          const prev = clone(d.drinks || []);
          d.drinks = to > 0 ? [{ t: null, ml: to }] : [];
          if (!to) cleanupDay(date);
          actions.push({ type: 'water', mode: 'set', date, ml: to, prev });
        }
      } else if (ml > 0 && ml <= 5000) for (const date of tagDates(a)) {
        const d = getDay(date, true); d.drinks = d.drinks || [];
        const t = date === todayISO() ? nowHHMM() : null;
        d.drinks.push({ t, ml }); actions.push({ type: 'water', date, ml, t });
      }
    } else if (m[7] != null && aiSet().allowLog) {
      const a = attrs(m[7]);
      const mode = /^(replace|set|update)$/i.test(a.mode || '') ? 'replace' : /^(delete|remove|clear)$/i.test(a.mode || '') ? 'delete' : 'add';
      const r = window.Gym.parseWorkout(m[8] || '');
      if (mode !== 'delete' && !r.exercises.length) continue;
      for (const date of tagDates(a)) {
        const day = getDay(date, mode !== 'delete');
        if (!day) continue;
        const prev = day.gym ? clone(day.gym) : null;
        if (mode === 'delete') {
          if (!prev) continue;
          delete day.gym; cleanupDay(date);
          actions.push({ type: 'workout', mode, date, prev, text: '' });
          continue;
        }
        if (mode === 'replace') day.gym = { title: a.title || (prev && prev.title) || '', minutes: r.minutes || null, note: (prev && prev.note) || '', ex: [] };
        const g = gymOf(date, true);
        const added = addExercises(date, r.exercises);
        if (r.minutes && !g.minutes) g.minutes = r.minutes;
        if (a.title && !g.title) g.title = a.title;
        const act = { type: 'workout', mode, date, ids: added.map(x => x.id), text: added.map(x => window.Gym.exText(x)).join(', ') };
        if (mode === 'replace') act.prev = prev;
        actions.push(act);
      }
    } else if (m[9] != null && aiSet().allowLog) {
      const a = attrs(m[9]);
      const kg = parseFloat(String(a.kg || '').replace(',', '.'));
      if (/^(delete|remove|clear)$/i.test(a.mode || '')) { for (const date of tagDates(a)) { const prev = weightOn(date); if (prev) { setWeight(date, 0); actions.push({ type: 'weight', mode: 'delete', date, prev }); } } }
      else if (kg >= 20 && kg <= 400) for (const date of tagDates(a)) { const prev = weightOn(date); setWeight(date, kg); actions.push({ type: 'weight', date, kg, prev }); }
    } else if (m[10] != null && aiSet().allowLog) {
      const act = setFoodValues(attrs(m[10]));
      if (act) actions.push(act);
    } else if (m[11] != null && aiSet().allowLog) {
      const act = swapFood(attrs(m[11]));
      if (act) actions.push(act);
    } else if (m[12] != null && aiSet().allowLog) {
      const act = chatSpecial(attrs(m[12]));
      if (act) actions.push(act);
    }
  }
  msg.actions = actions;
  return actions;
}
/**
 * <special date name kcal [from to | mode="time"] [days]> puts an event with the user's own calorie estimate on a day
 * (special.js); mode="delete" takes it off. One card and one undo for all the days it touched.
 */
function chatSpecial(a) {
  const date = tagDate(a.date) || todayISO();
  if (/^(delete|remove|clear)$/i.test(a.mode || '')) {
    const prev = daySpecial(getDay(date, false));
    if (!prev) return null;
    setSpecial(date, null);
    return { type: 'special', mode: 'delete', date, text: specialToText(prev), changes: [{ date, prev }] };
  }
  const sp = spClean({ name: a.name || a.title || '', kcal: a.kcal || a.calories || '', from: a.from, to: a.to, mode: /^(time|part|hours)$/i.test(a.mode || '') ? 'time' : (a.from || a.to) ? 'time' : 'day' });
  if (!sp) return null;
  const n = Math.max(1, Math.min(14, Math.round(+a.days) || 1));
  const changes = [];
  for (let i = 0; i < n; i++) { const iso = addDays(date, i); changes.push({ date: iso, prev: setSpecial(iso, sp) }); }
  return { type: 'special', date, n, text: specialToText(sp), whole: sp.mode === 'day' && sp.kcal > 0, kcal: sp.kcal, changes };
}
function undoAction(msg, i) {
  const a = msg.actions[i]; if (!a || a.undone) return;
  const ai = aiDb();
  if (a.type === 'remember') ai.memory = ai.memory.filter(x => x.id !== a.id);
  else if (a.type === 'forget' && a.fact) ai.memory.push(a.fact);
  else if (a.type === 'log' && (a.mode === 'replace' || a.mode === 'delete')) { const d = getDay(a.date, true); d.meals[a.meal] = clone(a.prev || []); cleanupDay(a.date); }
  else if (a.type === 'log') { const d = getDay(a.date, false); if (d) { d.meals[a.meal] = d.meals[a.meal].filter(x => !a.ids.includes(x.id)); cleanupDay(a.date); } }
  else if (a.type === 'swap') {
    // put every entry back as it was: changed ones by their id, deleted ones at the place they had (first to last)
    for (const c of (a.changes || []).slice().reverse()) {
      const d = getDay(c.date, true), list = d.meals[c.meal];
      const k = list.findIndex(x => x.id === c.prev.id);
      if (k >= 0) list[k] = clone(c.prev); else list.splice(Math.min(c.idx, list.length), 0, clone(c.prev));
    }
    nutInvalidate();
  }
  else if (a.type === 'food') { db.nut = db.nut || {}; if (a.prev) db.nut[a.name] = clone(a.prev); else delete db.nut[a.name]; nutInvalidate(); }
  else if (a.type === 'water' && a.mode === 'set') { const d = getDay(a.date, true); d.drinks = clone(a.prev || []); cleanupDay(a.date); }
  else if (a.type === 'workout') {
    if (a.mode === 'replace' || a.mode === 'delete') {
      const d = getDay(a.date, !!a.prev);
      if (d) { if (a.prev) d.gym = clone(a.prev); else delete d.gym; pruneGym(a.date); }
    } else { const d = getDay(a.date, false); if (d && d.gym) { d.gym.ex = d.gym.ex.filter(x => !(a.ids || []).includes(x.id)); pruneGym(a.date); } }
  }
  else if (a.type === 'weight') setWeight(a.date, a.prev || 0);
  else if (a.type === 'special') { for (const c of a.changes || []) setSpecial(c.date, c.prev); }
  else if (a.type === 'water') { const d = getDay(a.date, false); if (d && d.drinks) { const k = d.drinks.findIndex(x => x.ml === a.ml && x.t === a.t); if (k >= 0) d.drinks.splice(k, 1); cleanupDay(a.date); } }
  a.undone = true;
  save();
}

/* ---------- simple, safe markdown ---------- */
function mdLite(text) {
  const lines = esc(text).split('\n');
  let html = '', list = null;
  const inline = (s) => s.replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/(^|[\s(])\*(?!\s)(.+?)\*(?=[\s).,!?:]|$)/g, '$1<i>$2</i>');
  for (const l of lines) {
    const ul = l.match(/^\s*[-*•]\s+(.*)$/), ol = l.match(/^\s*\d+[.)]\s+(.*)$/);
    const kind = ul ? 'ul' : ol ? 'ol' : null;
    if (kind !== list) { if (list) html += `</${list}>`; if (kind) html += `<${kind}>`; list = kind; }
    if (kind) html += `<li>${inline((ul || ol)[1])}</li>`;
    else if (l.trim()) html += `<p>${inline(l)}</p>`;
  }
  if (list) html += `</${list}>`;
  return html;
}

/* ---------- the chat screen ---------- */
/** A per-100 g value as it is for one unit of g grams, to one decimal. */
function perUnit(x, g) { return Math.round((+x || 0) * (+g || 100) / 10) / 10; }
function actionCard(msg, i) {
  const a = msg.actions[i];
  const mealName = a.meal && MEAL[a.meal] ? MEAL[a.meal].label : '';
  const d = a.date ? P.displayDate(a.date) : '';
  const label = a.type === 'remember' ? [`נשמר בזיכרון: ${a.text}`, `Remembered: ${a.text}`]
    : a.type === 'forget' ? [`נמחק מהזיכרון: ${a.text}`, `Forgot: ${a.text}`]
    : a.type === 'log' && a.mode === 'delete' ? [`נמחק מה שנרשם ב${mealName} (${d}): ${a.text.replace(/^נמחק: |^removed: /, '')}`, `Deleted what was logged for ${mealName} (${d}): ${a.text.replace(/^נמחק: |^removed: /, '')}`]
    : a.type === 'log' && a.mode === 'replace' ? [`תוקן ב${mealName} (${d}): ${a.text}`, `Corrected in ${mealName} (${d}): ${a.text}`]
    : a.type === 'log' ? [`נוסף ל${mealName} (${d}): ${a.text}`, `Added to ${mealName} (${d}): ${a.text}`]
    : a.type === 'swap' ? (a.mode === 'delete' ? [`${a.from} נמחק מהיומן: ${a.n} רישומים ב-${a.days} ימים`, `${a.from} was deleted from the diary: ${a.n} entries on ${a.days} days`]
      : [`${a.from} הוחלף ב${a.to}: ${a.n} רישומים ב-${a.days} ימים`, `${a.from} was replaced by ${a.to}: ${a.n} entries on ${a.days} days`])
    : a.type === 'food' ? (a.mode === 'reset' ? [`הערכים של ${a.name} חזרו לערכי האפליקציה (בכל הימים)`, `${a.name} is back to the app's own values (on all days)`]
      : [`הערכים של ${a.name} עודכנו בכל הימים. ${a.gk === 'piece' ? 'יחידה' : 'מנה'} של ${a.g} גרם: ${Math.round(a.k * a.g / 100)} קק״ל · חלבון ${perUnit(a.p, a.g)} · פחמימות ${perUnit(a.c, a.g)} · שומן ${perUnit(a.f, a.g)} (ל-100 גרם: ${Math.round(a.k * 10) / 10} קק״ל)`, `${a.name} now counts on all days as: one ${a.gk === 'piece' ? 'piece' : 'serving'} of ${a.g} g = ${Math.round(a.k * a.g / 100)} kcal · protein ${perUnit(a.p, a.g)} · carbs ${perUnit(a.c, a.g)} · fat ${perUnit(a.f, a.g)} (per 100 g: ${Math.round(a.k * 10) / 10} kcal)`])
    : a.type === 'workout' ? (a.mode === 'delete' ? [`נמחק האימון (${d})`, `Deleted the workout (${d})`] : a.mode === 'replace' ? [`עודכן האימון (${d}): ${a.text}`, `Workout updated (${d}): ${a.text}`] : [`נוסף לאימון (${d}): ${a.text}`, `Added to workout (${d}): ${a.text}`])
    : a.type === 'special' ? (a.mode === 'delete' ? [`בוטל היום המיוחד (${d}): ${a.text}`, `The special day was removed (${d}): ${a.text}`]
      : [`יום מיוחד (${d}${a.n > 1 ? ` ועוד ${a.n - 1} ימים` : ''}): ${a.text}${a.whole ? '. ביום הזה נספרת רק ההערכה' : a.kcal ? '. ההערכה מתווספת למה שנרשם' : ''}`, `Special day (${d}${a.n > 1 ? ` and ${a.n - 1} more ${a.n === 2 ? 'day' : 'days'}` : ''}): ${a.text}${a.whole ? '. This day counts only the estimate' : a.kcal ? '. The estimate is added to what is logged' : ''}`])
    : a.type === 'weight' ? (a.mode === 'delete' ? [`נמחק המשקל (${d}): ${a.prev} ק״ג`, `Deleted the weight (${d}): ${a.prev} kg`] : [`נרשם משקל (${d}): ${a.kg} ק״ג`, `Weight logged (${d}): ${a.kg} kg`])
    : a.mode === 'set' ? (a.ml ? [`המים של ${d} תוקנו ל-${fmtAmount(a.ml)}`, `Water for ${d} corrected to ${fmtAmount(a.ml)}`] : [`נמחקו המים של ${d}`, `Deleted the water of ${d}`])
    : [`נוספו ${fmtAmount(a.ml)} מים (${d})`, `Added ${fmtAmount(a.ml)} of water (${d})`];
  const ic = { remember: 'brain', forget: 'brain', log: 'book', water: 'drop', workout: 'dumbbell', weight: 'scale', food: 'flame', swap: 'book', special: 'star' }[a.type];
  return `<div class="aact ${a.undone ? 'undone' : ''}">${icon(ic, 16)}<span class="grow">${a.type === 'workout' ? gymHtml(tr(label[0], label[1])) : esc(tr(label[0], label[1]))}</span>${a.undone ? `<span class="small">${tr('בוטל', 'Undone')}</span>` : `<button class="linkbtn" data-act="aiUndo" data-id="${msg.id}" data-i="${i}">${tr('ביטול', 'Undo')}</button>`}</div>`;
}
/** Many days changed the same way in one reply show as one card with one undo. */
function actionCards(m) {
  const acts = m.actions || [];
  let h = '';
  for (let i = 0; i < acts.length;) {
    let j = i + 1;
    const a = acts[i];
    while (j < acts.length && acts[j].type === a.type && a.type !== 'remember' && a.type !== 'forget' && a.type !== 'food' && a.type !== 'swap' && a.type !== 'special' && !(a.type !== 'workout' && a.mode) && acts[j].text === a.text && acts[j].mode === a.mode && acts[j].meal === a.meal && acts[j].ml === a.ml && acts[j].kg === a.kg) j++;
    if (j - i >= 3) { h += groupCard(m, i, j); i = j; } else { for (; i < j; i++) h += actionCard(m, i); }
  }
  return h;
}
function groupCard(m, from, to) {
  const acts = m.actions.slice(from, to);
  const a = acts[0];
  const n = acts.length;
  const days = acts.map(x => P.displayDate(x.date).slice(0, 5)).join(', ');
  const what = a.type === 'workout' ? (a.mode === 'delete' ? tr(`נמחק האימון ב-${n} ימים`, `Deleted the workout on ${n} days`) : a.mode === 'replace' ? tr(`עודכן האימון ב-${n} ימים`, `Updated the workout on ${n} days`) : tr(`נוסף לאימון ב-${n} ימים`, `Added to the workout on ${n} days`))
    : a.type === 'log' ? tr(`נוסף ל${MEAL[a.meal] ? MEAL[a.meal].label : ''} ב-${n} ימים`, `Added to ${MEAL[a.meal] ? MEAL[a.meal].label : ''} on ${n} days`)
    : a.type === 'water' ? tr(`נוספו ${fmtAmount(a.ml)} מים ב-${n} ימים`, `Added ${fmtAmount(a.ml)} of water on ${n} days`)
    : tr(`נרשם משקל ב-${n} ימים`, `Weight logged on ${n} days`);
  const ic = { log: 'book', water: 'drop', workout: 'dumbbell', weight: 'scale' }[a.type];
  const undone = acts.every(x => x.undone);
  return `<div class="aact ${undone ? 'undone' : ''}">${icon(ic, 16)}<span class="grow"><b>${esc(what)}</b>${a.text ? `: ${a.type === 'workout' ? gymHtml(a.text) : esc(a.text)}` : ''}<br><span class="small" dir="ltr">${esc(days)}</span></span>${undone ? `<span class="small">${tr('בוטל', 'Undone')}</span>` : `<button class="linkbtn" data-act="aiUndoGroup" data-id="${m.id}" data-from="${from}" data-to="${to}">${tr('ביטול הכל', 'Undo all')}</button>`}</div>`;
}
function bubble(m) {
  const mine = m.role === 'user';
  const body = mine ? `<p>${esc(m.text).replace(/\n/g, '<br>')}</p>` : mdLite(m.text);
  const warn = !mine && !m.error && (m.noop || m.cut) ? `<div class="aact warn">${icon('info', 16)}<span class="grow">${m.cut ? (m.dropped ? tr('החיבור נקטע באמצע התשובה, ויכול להיות שלא הכל נרשם.', 'The connection dropped in the middle of the answer, so not everything may have been logged.') : tr('התשובה נקטעה באמצע, ויכול להיות שלא הכל נרשם.', 'The answer was cut off, so not everything may have been logged.')) : tr('שים לב: בתשובה הזאת לא השתנה שום דבר ביומן.', 'Note: nothing in the diary changed in this answer.')}</span>${AI.busy ? '' : `<button class="linkbtn" data-act="aiRedo" data-cut="${m.cut ? 1 : ''}">${m.cut ? tr('בקש להמשיך', 'Ask to continue') : tr('בקש לבצע', 'Ask to do it')}</button>`}</div>` : '';
  return `<div class="msg ${mine ? 'me' : 'bot'} ${m.error ? 'err' : ''}" data-mid="${m.id}"><div class="bub">${body || waitingHtml(m)}</div>${actionCards(m)}${warn}${m.error ? `<button class="linkbtn" data-act="aiRetry">${icon('undo', 14)} ${tr('נסה שוב', 'Try again')}</button>` : ''}</div>`;
}
function viewChat() {
  const s = aiSet();
  let h = `<section class="topbar chat-top"><h1>${icon('sparkle', 22)} ${tr('העוזר שלי', 'My assistant')}</h1>
    ${s.key ? `<div class="row" style="gap:6px"><button class="iconbtn" data-act="aiMemory" aria-label="${tr('מה אני זוכר', 'What I remember')}">${icon('brain')}</button><button class="iconbtn" data-act="aiChats" aria-label="${tr('שיחות קודמות', 'Previous chats')}">${icon('history')}</button><button class="iconbtn primary" data-act="aiNew" aria-label="${tr('שיחה חדשה', 'New chat')}">${icon('newpage')}</button></div>` : ''}</section>`;
  if (!s.key) return h + aiSetupHtml();
  const msgs = aiDb().messages;
  if (!msgs.length) {
    const sug = LANG === 'en'
      ? ['What did I eat this week?', 'How am I doing with water today?', 'Suggest a dinner based on what I ate today', 'How am I progressing at the gym?', 'Remember that I don’t eat cilantro', 'I just had a toast with cheese']
      : ['מה אכלתי השבוע?', 'איך אני עם המים היום?', 'תציע ארוחת ערב לפי מה שאכלתי היום', 'איך אני מתקדם באימונים?', 'תזכור שאני לא אוהב כוסברה', 'אכלתי עכשיו טוסט עם גבינה'];
    h += `<div class="card chat-hello"><div class="row" style="gap:10px"><span class="qi">${icon('sparkle', 20)}</span><b>${tr('היי! אני מכיר את כל היומן שלך', 'Hi! I know your whole diary')}</b></div>
      <p class="small muted" style="margin:8px 0 0">${tr('אפשר לשאול אותי על מה שאכלת, לבקש רעיונות, או פשוט לספר לי מה אכלת ואני ארשום. מה שתספר לי על עצמך אזכור גם בפעם הבאה.', 'Ask about what you ate, get ideas, or just tell me what you ate and I’ll log it. What you tell me about yourself I’ll remember next time too.')}</p>
      <div class="chips">${sug.map(t => `<button class="chip" data-act="aiSuggest" data-t="${esc(t)}">${esc(t)}</button>`).join('')}</div></div>`;
  }
  h += `<div class="chat" id="chatList">${msgs.map(bubble).join('')}</div>`;
  h += `<form class="chat-input" data-form="chat" autocomplete="off">
    <textarea rows="1" data-on="chatText" placeholder="${tr('כתוב הודעה…', 'Write a message…')}" aria-label="${tr('הודעה', 'Message')}" enterkeyhint="send">${esc(AI.draft || '')}</textarea>
    ${AI.busy ? `<button type="button" class="iconbtn primary" data-act="aiStop" aria-label="${tr('עצור', 'Stop')}">${icon('stop')}</button>` : `<button type="submit" class="iconbtn primary" aria-label="${tr('שליחה', 'Send')}">${icon('send')}</button>`}
  </form>`;
  return h;
}
function aiSetupHtml() {
  return `<section class="card stack">
    <div class="row" style="gap:10px"><span class="qi">${icon('sparkle', 20)}</span><b class="grow">${tr('צ׳אט עם AI על מה שאכלת', 'Chat with AI about what you ate')}</b></div>
    <p class="small muted" style="margin:0">${tr('הצ׳אט משתמש ב-Google Gemini בחינם. צריך פעם אחת מפתח אישי וחינמי:', 'The chat uses Google Gemini for free. You need a personal free key once:')}</p>
    <ol class="steps">
      <li>${tr('פתח את', 'Open')} <a href="https://aistudio.google.com/apikey">aistudio.google.com/apikey</a> ${tr('והתחבר עם חשבון Google', 'and sign in with Google')}</li>
      <li>${tr('לחץ "Create API key" והעתק את המפתח', 'Tap "Create API key" and copy the key')}</li>
      <li>${tr('הדבק אותו כאן ולחץ "חיבור"', 'Paste it here and tap "Connect"')}</li>
    </ol>
    <div class="row" style="gap:8px"><input class="search grow" type="text" data-on="aiKey" placeholder="AQ.… / AIza…" autocomplete="off" autocapitalize="off" spellcheck="false" dir="ltr">
      <button class="btn soft" data-act="aiPasteKey" aria-label="${tr('הדבקת המפתח מהלוח', 'Paste the key from the clipboard')}" title="${tr('הדבקה', 'Paste')}">${icon('paste', 18)}</button></div>
    <button class="btn primary big block" data-act="aiConnect">${icon('check', 20)}${tr('חיבור', 'Connect')}</button>
    <div class="small muted">${tr('השיחות, הזיכרון והמפתח נשמרים רק בטלפון. ההודעות והיומן נשלחים ל-Google כדי לקבל תשובה, ובגרסה החינמית Google עשויה להשתמש בהם לשיפור המוצרים שלה. המפתח לא נכלל בקובץ הגיבוי.', 'Chats, memory and the key stay on your phone. Messages and your diary are sent to Google to get answers, and on the free tier Google may use them to improve its products. The key is not included in backup files.')}</div>
  </section>`;
}
function chatScrollBottom(force) {
  const sc = $('#screen');
  if (!sc) return;
  if (force || sc.scrollHeight - sc.scrollTop - sc.clientHeight < 160) sc.scrollTop = sc.scrollHeight;
}
function waitingHtml(m) { return `<span class="typing"><i></i><i></i><i></i></span>${m.status ? `<span class="aistat">${esc(m.status)}</span>` : ''}`; }
function updateStreamingBubble(msg) {
  const el = document.querySelector(`.msg[data-mid="${msg.id}"] .bub`);
  if (!el) return;
  const shown = stripTags(msg.raw || '');
  el.innerHTML = shown ? mdLite(shown) : waitingHtml(msg);
  chatScrollBottom(false);
}

/* ---------- sending ---------- */
function aiSend(text) {
  text = String(text || '').trim();
  if (!text || AI.busy) return;
  const ai = aiDb();
  ai.messages.push({ id: 'u' + uid(), role: 'user', text, t: new Date().toISOString() });
  AI.draft = '';
  aiRun();
}
/**
 * How much the model thinks before it answers. Less thinking answers much faster, and a food chat rarely needs more.
 * Each model has a first choice and a second one, used (and remembered) if Google refuses the first.
 */
function thinkCfgs(model) {
  if (/^gemini-2\.5/.test(model)) return [{ thinkingBudget: 0 }, null];
  if (/lite/.test(model)) return [null, { thinkingLevel: 'low' }];
  return [{ thinkingLevel: 'low' }, null];
}
function aiGenCfg(model, ti) {
  const g = { maxOutputTokens: 8192 };
  if (/^gemini-[12]\./.test(model)) g.temperature = 0.7; // Gemini 3 and later work best at their own default
  const tc = thinkCfgs(model)[ti];
  if (tc) g.thinkingConfig = tc;
  return g;
}
/* ---------- a question about a photo (the food on a plate, a nutrition label) ---------- */
/** For a photo: as little thinking as the model takes (a photo is read in seconds, not a minute),
 *  and, when asked, a medium image resolution (enough to see food; a label's small print needs the default). */
function aiFastCfg(model, res) {
  const g = { maxOutputTokens: 4096 };
  if (res) g.mediaResolution = res;
  // a model the chat found doesn't take thinking levels (an older one behind a "latest" name): no thinking budget instead
  const noLevels = !/lite/.test(model) && ((aiSet().think || {})[model] === 1);
  if (/^gemini-2\.5/.test(model) || noLevels) g.thinkingConfig = { thinkingBudget: 0 };
  else if (!/^gemini-[12]\./.test(model)) g.thinkingConfig = { thinkingLevel: 'minimal' };
  return g;
}
/** For a careful look at a photo: more thinking, and the photo in full detail. Slower. */
function aiPreciseCfg(model) {
  const g = { maxOutputTokens: 8192 };
  if (/^gemini-2\.5/.test(model) || (aiSet().think || {})[model] === 1) g.thinkingConfig = { thinkingBudget: 2048 };
  else if (!/^gemini-[12]\./.test(model)) { g.thinkingConfig = { thinkingLevel: /lite/.test(model) ? 'low' : 'medium' }; g.mediaResolution = 'MEDIA_RESOLUTION_HIGH'; }
  return g;
}
/**
 * Asks Gemini about a photo (or, without b64, a question in words) and wants JSON back.
 * o.precise: a careful first try (more thinking); the fast ways come after it.
 * First the fast settings; if this model doesn't take them (400), the chat's settings; if the answer isn't
 * what was asked, again without the schema; if Google is busy, at the free limit or too slow, the lighter model.
 * A network failure is tried again when the app is on screen: after the camera, the phone may hold the app's
 * network back for a moment. Nothing is sent before the app is back on screen.
 * o: { b64, mime (of b64; a JPEG unless given, a PDF works too), prompt, schema, res, parse(text) -> result or null, status(text), done(result), fail(why, code) }
 */
function aiPhotoAsk(o) {
  const s = aiSet(), main = s.model || 'gemini-flash-latest';
  const lite = s.fallback && s.fallback !== main ? s.fallback : '';
  const plan = [{ model: main, fast: true, schema: true }, { model: main, fast: false, schema: true }, { model: main, fast: false, schema: false }];
  // precise: first with more thinking and the photo in full detail (slower, better amounts)
  if (o.precise) plan.unshift({ model: main, precise: true, schema: true });
  const slowMs = o.precise ? 60000 : 30000;
  if (lite) plan.push({ model: lite, fast: true, schema: true }, { model: lite, fast: false, schema: false });
  const run = { i: 0, id: null, over: false, net: 0, timers: [], why: '', code: null };
  const later = (fn, ms) => { run.timers.push(setTimeout(fn, ms)); };
  const clear = () => { run.timers.forEach(clearTimeout); run.timers = []; };
  const whenVisible = (fn, ms) => {
    if (!document.hidden) { later(fn, ms); return; }
    const v = () => { if (document.hidden) return; document.removeEventListener('visibilitychange', v); if (!run.over) later(fn, Math.max(ms, 700)); };
    document.addEventListener('visibilitychange', v);
  };
  const stop = () => { run.over = true; clear(); };
  const failAll = () => { if (run.over) return; stop(); o.fail(run.why, run.code); };
  // the next way to ask that passes the test
  const next = (ok) => { let j = run.i + 1; while (j < plan.length && !ok(plan[j])) j++; run.i = j; };
  function attempt() {
    if (run.over) return;
    clear();
    const t = plan[run.i];
    if (!t) { failAll(); return; }
    const gc = Object.assign(t.precise ? aiPreciseCfg(t.model) : t.fast ? aiFastCfg(t.model, o.res) : aiGenCfg(t.model, (s.think || {})[t.model] ? 1 : 0), { responseMimeType: 'application/json' });
    if (t.schema && o.schema) gc.responseSchema = o.schema;
    const parts = [{ text: o.prompt }];
    if (o.b64) parts.unshift({ inline_data: { mime_type: o.mime || 'image/jpeg', data: o.b64 } });
    const body = { contents: [{ role: 'user', parts }], generationConfig: gc };
    let out = '';
    const id = aiStream(t.model, body, {
      chunk(x) { out += x; },
      blocked(fr) { run.why = `${tr('נחסם', 'blocked')} (${fr})`; },
      truncated() { },
      done() {
        if (run.over || run.id !== id) return;
        clear();
        const r = out.trim() ? o.parse(out) : null;
        if (r) { stop(); o.done(r); return; }
        run.code = 'empty';
        run.why = out.trim() ? tr('התשובה לא הובנה', "the answer wasn't understood") : tr('לא התקבלה תשובה', 'no answer came back');
        next(p => !p.schema || p.model !== t.model);
        attempt();
      },
      error(code, body) {
        if (run.over || run.id !== id) return;
        clear();
        run.code = code; run.why = mktGemWhy(code, body);
        if (code === 401 || code === 403) { failAll(); return; }
        if (code === 0 || code === -1) {
          if (run.net < 2) { run.net++; o.status(tr('אין רשת כרגע, מנסה שוב…', 'No network right now, trying again…')); whenVisible(attempt, code === 0 ? 2500 : 1200); return; }
          failAll(); return;
        }
        if (code === 400) { run.i++; attempt(); return; } // settings this model doesn't take: the next way
        next(p => p.model !== t.model); // busy, the free limit, too slow: the lighter model
        if (plan[run.i]) o.status(tr('מנסה עם מודל מהיר יותר…', 'Trying a faster model…'));
        attempt();
      },
    });
    run.id = id;
    later(() => { if (!run.over && run.id === id) o.status(tr('לוקח לו יותר זמן מהרגיל…', 'This is taking longer than usual…')); }, 15000);
    // no answer after a long time: the lighter model, if there is one
    if (plan.slice(run.i + 1).some(p => p.model !== t.model)) {
      later(() => {
        if (run.over || run.id !== id) return;
        aiCancelReq(id);
        run.code = -3; run.why = mktGemWhy(-3);
        next(p => p.model !== t.model);
        o.status(tr('לוקח לו הרבה זמן, עובר למודל מהיר יותר…', 'This is taking long, switching to a faster model…'));
        attempt();
      }, slowMs);
    }
  }
  whenVisible(attempt, o.b64 ? 300 : 0);
  return { cancel() { if (run.over) return; stop(); if (run.id) aiCancelReq(run.id); } };
}
function aiErrText(code, detail) {
  if (detail === 'empty') return tr('לא התקבלה תשובה. נסה שוב.', 'No answer came back. Try again.');
  if (code === 429) return tr('הגעת למגבלת השימוש החינמית לרגע. נסה שוב בעוד דקה.', 'You hit the free usage limit for now. Try again in a minute.');
  if (code === 401 || code === 403 || (code === 400 && /API_KEY|api key|PERMISSION|UNAUTHENTICATED|ACCESS_TOKEN/i.test(detail || ''))) return tr('המפתח לא תקין. אפשר להחליף אותו בהגדרות › צ׳אט AI.', 'The key is not valid. You can replace it in Settings › AI chat.');
  if (code === 0) return tr('אין חיבור לאינטרנט. נסה שוב כשיש רשת.', 'No internet connection. Try again when you are online.');
  if (code === -2 || code === -3) return tr('Google לא ענה בזמן. נסה שוב.', 'Google took too long to answer. Try again.');
  if (code === -1) return tr('החיבור ל-Google נקטע. נסה שוב.', 'The connection to Google dropped. Try again.');
  if (code >= 500) return tr('השרתים של Google עמוסים כרגע. נסה שוב בעוד רגע.', "Google's servers are busy right now. Try again in a moment.");
  return tr(`משהו השתבש (${code}). נסה שוב.`, `Something went wrong (${code}). Try again.`);
}
function aiRun() {
  const ai = aiDb();
  const s = aiSet();
  if (!s.think) s.think = {};
  const bot = { id: 'a' + uid(), role: 'model', text: '', raw: '', t: new Date().toISOString() };
  ai.messages.push(bot);
  AI.busy = true;
  save();
  render(); chatScrollBottom(true);
  const base = {
    systemInstruction: { parts: [{ text: aiSystemPrompt() }] },
    contents: aiContents().filter(c => c.parts[0].text),
  };
  // one answer can take a few requests: again after a dropped connection, with the other thinking setting, or with the other model
  const cm = aiChatModels();
  const run = { model: cm.first, tries: 0, fellBack: false, thinkSwitched: false, got: false, over: false, id: null, ti: 0, timers: [] };
  AI.run = run;
  const clear = () => { run.timers.forEach(clearTimeout); run.timers = []; };
  const later = (fn, ms) => run.timers.push(setTimeout(fn, ms));
  const status = (t) => { bot.status = t; updateStreamingBubble(bot); };
  const canFallBack = () => cm.second && !run.fellBack && run.model !== cm.second;
  const end = () => {
    run.over = true; clear(); AI.busy = false; AI.run = null; delete bot.status;
    save(); if (S.tab === 'chat') { render({ keepScroll: true }); chatScrollBottom(true); }
  };
  const finish = () => {
    if (run.over) return;
    if (!bot.raw.trim()) { bot.error = true; bot.text = run.stopped ? tr('עצרת את התשובה.', 'You stopped the answer.') : aiErrText(0, 'empty'); }
    else {
      applyTags(bot.raw, bot); bot.text = stripTags(bot.raw);
      // the reply says it changed the diary, but no change came with it
      if (!bot.actions.length && s.allowLog && /(רשמתי|עדכנתי|הוספתי|שיניתי|מחקתי|תיקנתי|החלפתי|\bI(?:'ve| have)? (?:logged|updated|added|changed|deleted|replaced)\b)/i.test(bot.text)) bot.noop = true;
    }
    end();
  };
  const fail = (code, detail) => { if (run.over) return; bot.error = true; bot.text = aiErrText(code, detail); end(); };
  // after the app was in the background the phone may have paused the network: wait until it is back on screen
  const whenVisible = (fn, ms) => {
    if (!document.hidden) { later(fn, ms); return; }
    const v = () => { if (document.hidden) return; document.removeEventListener('visibilitychange', v); if (!run.over) later(fn, 500); };
    document.addEventListener('visibilitychange', v);
  };
  const retry = (code, detail) => {
    clear();
    const transient = code <= 0 || code === 408 || code >= 500 || detail === 'empty';
    // no internet: one more try in case the phone was just switching networks; another model won't help
    if (code === 0) {
      if (run.tries < 1) { run.tries++; status(tr('אין רשת כרגע, מנסה שוב…', 'No network right now, trying again…')); whenVisible(start, 3000); return; }
      fail(code, detail); return;
    }
    if (transient && code !== -3 && run.tries < 2) {
      run.tries++;
      status(code >= 500 ? tr('השרתים של Google עמוסים, מנסה שוב…', "Google's servers are busy, trying again…") : tr('החיבור ל-Google נקטע, מנסה שוב…', 'The connection to Google dropped, trying again…'));
      whenVisible(start, 1200 * run.tries);
      return;
    }
    if ((transient || code === 429 || code === 404) && canFallBack()) {
      run.fellBack = true; run.model = cm.second; run.tries = 0;
      status(code === -3 && !cm.fast ? tr('לוקח לו הרבה זמן, עובר למודל מהיר יותר…', 'This is taking long, switching to a faster model…') : tr('מנסה עם מודל אחר…', 'Trying another model…'));
      whenVisible(start, 300);
      return;
    }
    fail(code, detail);
  };
  const handlers = {
    chunk(t) {
      if (run.over) return;
      if (!run.got) { run.got = true; clear(); delete bot.status; }
      bot.raw += t; bot.text = stripTags(bot.raw); updateStreamingBubble(bot);
    },
    blocked() { bot.raw = bot.raw || tr('לא יכולתי לענות על זה.', "I couldn't answer that."); },
    truncated() { bot.cut = true; },
    done() {
      if (run.over) return;
      if (!bot.raw.trim() && !run.stopped) { retry(-1, 'empty'); return; }
      finish();
    },
    error(code, detail) {
      if (run.over) return;
      // the answer stopped in the middle: keep what came
      if (run.got) { bot.cut = true; bot.dropped = true; finish(); return; }
      // this model doesn't take that thinking setting: use the other one from now on
      if (code === 400 && !run.thinkSwitched && /think|thought|signature|budget/i.test(detail || '')) {
        run.thinkSwitched = true; s.think[run.model] = run.ti ? 0 : 1; save(); start(); return;
      }
      retry(code, detail);
    },
  };
  function start() {
    if (run.over) return;
    run.ti = s.think[run.model] ? 1 : 0;
    run.id = aiStream(run.model, Object.assign({ generationConfig: aiGenCfg(run.model, run.ti) }, base), handlers);
    later(() => { if (!run.got && !run.over) status(tr('חושב…', 'Thinking…')); }, 8000);
    if (canFallBack()) later(() => { if (!run.got && !run.over) { aiCancelReq(run.id); retry(-3, 'slow'); } }, AI.slowMs);
  }
  run.stop = () => { if (run.over) return; run.stopped = true; aiCancelReq(run.id); finish(); };
  start();
}

/* ---------- entering the chat: go on with the open conversation, or start a new one ---------- */
function chatWhen(t) {
  const d = t ? new Date(t) : null;
  if (!d || isNaN(d)) return '';
  const iso = isoOf(d);
  return iso === todayISO() ? tr(`היום ב-${pad(d.getHours())}:${pad(d.getMinutes())}`, `today at ${pad(d.getHours())}:${pad(d.getMinutes())}`) : agoText(iso);
}
function chatEnterHtml() {
  const c = curChat();
  const last = c.messages[c.messages.length - 1];
  const when = chatWhen(last && last.t);
  return sheetHead(tr('להמשיך את השיחה?', 'Continue the chat?')) + `<div class="body">
    <div class="chat-prev"><b>${esc(chatTitle(c))}</b>${when ? `<span class="small muted">${tr(`ההודעה האחרונה: ${when}`, `Last message: ${when}`)}</span>` : ''}</div>
    <div class="row wrap" style="gap:8px">
      <button class="btn primary big grow" data-act="aiEnterGoOn">${icon('chat', 20)}${tr('המשך השיחה', 'Continue the chat')}</button>
      <button class="btn big grow" data-act="aiEnterNew">${icon('newpage', 20)}${tr('שיחה חדשה', 'New chat')}</button>
    </div>
    <p class="small muted" style="margin:0">${tr('שיחה חדשה מתחילה מאפס, והשיחה הזו נשארת בכפתור השיחות. את השאלה הזו אפשר לכבות בהגדרות.', 'A new chat starts fresh, and this one stays under the chats button. You can turn this question off in the settings.')}</p>
  </div>`;
}
/** Called when the user moves to the chat tab from another tab. Asks only when there is a conversation to go on with. */
function aiEnterAsk() {
  const s = aiSet();
  if (!s.key || s.askEnter === false || AI.busy || sheetStack.length) return false;
  aiDb();
  if (!curChat().messages.length) return false;
  openSheet('chatenter', chatEnterHtml(), { title: tr('להמשיך את השיחה?', 'Continue the chat?'), onClose: () => { if (S.tab === 'chat') chatScrollBottom(true); } });
  return true;
}

/* ---------- conversations sheet ---------- */
function chatsHtml() {
  const ai = aiDb();
  const cur = curChat();
  const list = ai.chats.filter(c => c.messages.length || c.id === cur.id).slice().reverse();
  return sheetHead(tr('שיחות', 'Chats')) + `<div class="body">
    <button class="btn primary block" data-act="aiNewFromList">${icon('newpage', 18)}${tr('שיחה חדשה', 'New chat')}</button>
    <p class="small muted" style="margin:0">${tr('כל שיחה מתחילה מאפס, אבל העוזר תמיד מכיר את היומן ואת מה שביקשת שיזכור.', 'Each chat starts fresh, but the assistant always knows your diary and what you asked it to remember.')}</p>
    <div class="list">${list.map(c => {
      const n = c.messages.filter(m => m.role === 'user').length;
      const last = c.messages.length ? c.messages[c.messages.length - 1].t : c.t;
      const d = last ? isoOf(new Date(last)) : '';
      return `<div class="li${c.id === cur.id ? ' cur' : ''}"><button class="grow" style="border:none;background:none;text-align:start;padding:0;min-height:48px;color:inherit;font:inherit" data-act="aiOpenChat" data-id="${c.id}"><span class="t">${esc(chatTitle(c))}</span><br><span class="s">${d ? P.displayDate(d) : ''}${n ? ` · ${n} ${plural(n, 'הודעה', 'הודעות', 'message', 'messages')}` : ''}${c.id === cur.id ? ` · ${tr('פתוחה עכשיו', 'open now')}` : ''}</span></button>
        ${c.messages.length ? `<button class="iconbtn plain" data-act="aiDelChat" data-id="${c.id}" aria-label="${tr('מחיקת השיחה', 'Delete chat')}">${icon('trash', 18)}</button>` : ''}</div>`;
    }).join('')}</div>
  </div>`;
}

/* ---------- memory sheet ---------- */
function memoryHtml() {
  const mem = aiDb().memory;
  return sheetHead(tr('מה אני זוכר עליך', 'What I remember about you')) + `<div class="body">
    <p class="small muted" style="margin:0">${tr('את הדברים האלה העוזר יודע בכל שיחה. אפשר למחוק או להוסיף.', 'The assistant knows these in every chat. You can delete or add.')}</p>
    ${mem.length ? `<div class="list">${mem.map(m => `<div class="li"><span class="grow">${esc(m.text)}</span><button class="iconbtn plain" data-act="memDel" data-id="${m.id}" aria-label="${tr('מחיקה', 'Delete')}">${icon('trash', 18)}</button></div>`).join('')}</div>` : `<div class="empty-state">${icon('brain', 36)}<div>${tr('עוד לא נשמר כלום.', 'Nothing saved yet.')}</div></div>`}
    <button class="btn" data-act="memAdd">${icon('plus', 18)}${tr('הוסף משהו לזכור', 'Add something to remember')}</button>
    <div class="row between"><span>${tr('לזכור אוטומטית מהשיחות', 'Remember automatically from chats')}</span>${sw('aiAutoMem', aiSet().autoMemory, tr('זיכרון אוטומטי', 'Automatic memory'))}</div>
  </div>`;
}

/* ---------- settings section ---------- */
function aiSettingsHtml() {
  const s = aiSet(), cm = aiChatModels();
  return `<section class="card stack">
    <h2 class="row">${icon('sparkle', 20)}${tr('צ׳אט AI', 'AI chat')}</h2>
    ${s.key ? `<div class="row between"><span>${tr('מחובר ל-Google Gemini', 'Connected to Google Gemini')}<br><span class="small muted" dir="ltr">${esc(cm.first)} · ${esc(s.key.slice(0, 6))}…${esc(s.key.slice(-4))}</span></span>
        <button class="btn danger" data-act="aiDisconnect">${tr('ניתוק', 'Disconnect')}</button></div>
      ${cm.choice ? `<div class="field"><span id="aiSpeedLbl">${tr('מודל הצ׳אט', 'Chat model')}</span>
        <div class="seg" role="group" aria-labelledby="aiSpeedLbl">${[['fast', tr('מהיר', 'Fast')], ['smart', tr('חכם', 'Smart')]].map(([v, l]) => `<button data-act="aiSpeed" data-v="${v}" aria-pressed="${(cm.fast ? 'fast' : 'smart') === v}">${l}</button>`).join('')}</div>
        <span class="small muted">${cm.fast ? tr('עונה הכי מהר. אם Google עמוס, הוא עובר לבד למודל השני.', 'Answers fastest. If Google is busy it moves to the other model by itself.') : tr('חושב יותר לפני שהוא עונה, ולכן איטי יותר.', 'Thinks more before it answers, so it is slower.')}</span></div>` : ''}
      <div class="row between"><span>${tr('לרשום ולתקן ביומן מה שאני מספר בצ׳אט', 'Log and correct the diary from what I tell the chat')}</span>${sw('aiAllowLog', s.allowLog, tr('רישום מהצ׳אט', 'Logging from chat'))}</div>
      <div class="row between"><span>${tr('לזכור אוטומטית מהשיחות', 'Remember automatically from chats')}</span>${sw('aiAutoMem', s.autoMemory, tr('זיכרון אוטומטי', 'Automatic memory'))}</div>
      <div class="row between"><span>${tr('לשאול בכניסה לצ׳אט אם להמשיך או להתחיל שיחה חדשה', 'Ask when I open the chat: continue or start a new chat')}</span>${sw('aiAskEnter', s.askEnter !== false, tr('שאלה בכניסה לצ׳אט', 'Question when opening the chat'))}</div>
      <button class="btn" data-act="aiMemory">${icon('brain', 18)}${tr(`מה העוזר זוכר (${aiDb().memory.length})`, `What the assistant remembers (${aiDb().memory.length})`)}</button>`
    : `<div class="small muted">${tr('לא מחובר. בלשונית הצ׳אט יש הוראות חיבור חינמי.', 'Not connected. The Chat tab explains the free setup.')}</div><button class="btn soft" data-act="tab" data-id="chat">${icon('sparkle', 18)}${tr('לחיבור', 'Set up')}</button>`}
  </section>`;
}

/* ---------- actions (merged into ACT by app.js) ---------- */
const AI_ACT = {
  async aiConnect() {
    const inp = $('[data-on="aiKey"]');
    // Both key formats work: the new auth keys ("AQ.…") and the older ones ("AIza…")
    const key = ((inp && inp.value) || '').trim().replace(/\s+/g, '').replace(/^["'`]+|["'`]+$/g, '');
    if (!/^[A-Za-z0-9._\-]{20,300}$/.test(key)) { toast(tr('זה לא נראה כמו מפתח. הוא מתחיל בדרך כלל ב-AQ. או ב-AIza', "That doesn't look like a key. It usually starts with AQ. or AIza")); return; }
    const s = aiSet(); const old = s.key; s.key = key;
    toast(tr('בודק את המפתח…', 'Checking the key…'));
    const r = await aiPickModels();
    if (r.error) {
      s.key = old;
      toast(r.error === 'key' ? tr('המפתח לא עובד. בדוק שהעתקת את כולו', "The key doesn't work. Check you copied all of it") : tr('אין חיבור ל-Google. בדוק אינטרנט ונסה שוב', "Can't reach Google. Check the internet and try again"));
      return;
    }
    s.model = r.main; s.fallback = r.lite;
    save(); render(); toast(tr('מחובר! אפשר להתחיל לדבר', 'Connected! You can start chatting'));
  },
  aiPasteKey() {
    let t = '';
    try { t = A && A.readClipboard ? A.readClipboard() : ''; } catch (e) { }
    const inp = $('[data-on="aiKey"]');
    if (t && inp) inp.value = t.trim(); else if (navigator.clipboard) navigator.clipboard.readText().then(v => { if (inp) inp.value = v.trim(); }).catch(() => { });
  },
  aiDisconnect() {
    confirmSheet(tr('ניתוק הצ׳אט', 'Disconnect chat'), tr('המפתח יימחק מהטלפון. השיחות והזיכרון יישארו.', 'The key will be removed from the phone. Chats and memory stay.'), tr('ניתוק', 'Disconnect'), () => { const s = aiSet(); s.key = ''; s.model = ''; s.fallback = ''; save(); render({ keepScroll: true }); });
  },
  aiSuggest(el) { aiSend(el.dataset.t); },
  aiStop() { if (AI.run) AI.run.stop(); else AI.busy = false; },
  aiRetry() {
    const ai = aiDb();
    while (ai.messages.length && ai.messages[ai.messages.length - 1].role !== 'user') ai.messages.pop();
    if (ai.messages.length) aiRun();
  },
  aiUndo(el) {
    const m = aiDb().messages.find(x => x.id === el.dataset.id);
    if (m) { undoAction(m, +el.dataset.i); render({ keepScroll: true }); }
  },
  aiNew() {
    if (AI.busy) AI_ACT.aiStop();
    const made = newChat();
    save(); render();
    if (made) toast(tr('דף חדש. השיחה הקודמת שמורה בכפתור השיחות', 'New page. Your previous chat is saved under the chats button'));
    setTimeout(() => { const t = $('[data-on="chatText"]'); if (t) t.focus(); }, 80);
  },
  aiChats() { openSheet('chats', chatsHtml(), { title: tr('שיחות', 'Chats') }); },
  aiNewFromList() { closeSheet(); AI_ACT.aiNew(); },
  aiOpenChat(el) {
    if (AI.busy) AI_ACT.aiStop();
    const ai = aiDb();
    // an empty page is dropped when you leave it
    const cur = curChat();
    if (!cur.messages.length && cur.id !== el.dataset.id) ai.chats = ai.chats.filter(c => c.id !== cur.id);
    ai.cur = el.dataset.id; AI.draft = '';
    save(); closeSheet(); render(); chatScrollBottom(true);
  },
  aiDelChat(el) {
    const ai = aiDb();
    const i = ai.chats.findIndex(c => c.id === el.dataset.id); if (i < 0) return;
    const [c] = ai.chats.splice(i, 1);
    const wasCur = ai.cur === c.id;
    if (wasCur) ai.cur = null;
    save(); replaceSheetBody('chats', chatsHtml()); render();
    toast(tr('השיחה נמחקה', 'Chat deleted'), { label: tr('ביטול', 'Undo'), fn: () => { ai.chats.splice(i, 0, c); if (wasCur) ai.cur = c.id; save(); if (sheetStack.find(x => x.id === 'chats')) replaceSheetBody('chats', chatsHtml()); render(); } });
  },
  aiRedo(el) {
    aiSend(el.dataset.cut ? tr('התשובה נקטעה. תמשיך בבקשה ותבצע את מה שנשאר, בקצרה.', 'Your answer was cut off. Please continue and do what is left, briefly.') : tr('לא ראיתי שינוי ביומן. תבצע את זה בפועל בבקשה.', "I don't see any change in the diary. Please actually do it."));
  },
  aiUndoGroup(el) {
    const m = aiDb().messages.find(x => x.id === el.dataset.id); if (!m) return;
    // newest first, so a day changed twice goes back to how it was
    for (let i = +el.dataset.to - 1; i >= +el.dataset.from; i--) undoAction(m, i);
    render({ keepScroll: true });
  },
  aiMemory() { openSheet('memory', memoryHtml(), { title: tr('זיכרון', 'Memory'), onClose: () => render({ keepScroll: true }) }); },
  memDel(el) { const ai = aiDb(); ai.memory = ai.memory.filter(x => x.id !== el.dataset.id); save(); replaceSheetBody('memory', memoryHtml()); },
  memAdd() {
    promptSheet(tr('משהו לזכור', 'Something to remember'), tr('למשל: אני צמחוני / לא אוהב כוסברה / מנסה לאכול יותר ירקות', "e.g. I'm vegetarian / I don't like cilantro / trying to eat more vegetables"), '', (v) => {
      if (v) { aiDb().memory.push({ id: 'm' + uid().slice(-6), text: v, t: new Date().toISOString() }); save(); }
      replaceSheetBody('memory', memoryHtml());
    });
  },
  aiAutoMem() { const s = aiSet(); s.autoMemory = !s.autoMemory; save(); if (sheetStack.find(x => x.id === 'memory')) replaceSheetBody('memory', memoryHtml()); else render({ keepScroll: true }); },
  aiAllowLog() { const s = aiSet(); s.allowLog = !s.allowLog; save(); render({ keepScroll: true }); },
  aiSpeed(el) { aiSet().speed = el.dataset.v === 'smart' ? 'smart' : 'fast'; save(); render({ keepScroll: true }); },
  aiEnterGoOn() { closeSheet(); },
  aiEnterNew() { closeSheet(); AI_ACT.aiNew(); },
  aiAskEnter() { const s = aiSet(); s.askEnter = s.askEnter === false; save(); render({ keepScroll: true }); },
};
const AI_ON = {
  chatText(el) {
    AI.draft = el.value;
    el.style.height = 'auto'; el.style.height = Math.min(140, el.scrollHeight) + 'px';
  },
  aiKey() { },
};
