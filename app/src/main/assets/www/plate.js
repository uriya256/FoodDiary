'use strict';
/* =============================================================================
 * A photo of the meal -> what's on the plate, written the way the diary writes food.
 * Gemini looks at the photo (the free key from the chat, and internet) and lists the foods with amounts.
 * The user checks the list, can change it, and adds it to the meal. Foods the app doesn't know get Gemini's
 * typical values per 100 g, so their calories count too. Loaded after market.js, before app.js.
 * ========================================================================== */

const PLATE = { meal: 'lunch', step: 'start', img: '', text: '', vals: {}, dish: {}, reading: false, err: '', note: '', status: '', ask: null, t0: 0, tick: 0, hint: '', precise: false };

function openPlate(meal) {
  Object.assign(PLATE, { meal: meal || ADD.meal || 'lunch', step: 'start', img: '', text: '', vals: {}, dish: {}, reading: false, err: '', note: '', hint: '', precise: false });
  openSheet('plate', plateHtml(), { full: true, title: tr('מה יש בצלחת?', "What's on the plate?"), onClose: plateStop });
}
/** Stops a question that is still on its way (the window closed, or "cancel"). */
function plateStop() {
  if (PLATE.ask) { PLATE.ask.cancel(); PLATE.ask = null; }
  clearInterval(PLATE.tick); PLATE.tick = 0;
  PLATE.reading = false;
}
function plateRefresh() { if (sheetStack.find(s => s.id === 'plate')) replaceSheetBody('plate', plateHtml()); }

function plateHtml() {
  const head = sheetHead(tr('מה יש בצלחת?', "What's on the plate?"));
  const pic = PLATE.img ? `<img class="plateimg" src="data:image/jpeg;base64,${PLATE.img}" alt="${tr('התמונה של הארוחה', 'The photo of the meal')}">` : '';
  if (PLATE.reading) {
    return head + `<div class="body">${pic}
      <div class="row" style="gap:10px"><span class="spin"></span><span class="grow"><span id="plateStat">${esc(PLATE.status || (PLATE.precise ? tr('Gemini בודק את הצלחת לעומק…', 'Gemini is checking the plate carefully…') : tr('Gemini מסתכל על הצלחת…', 'Gemini is looking at the plate…')))}</span> <span class="muted" id="plateSec" dir="ltr">${plateSecText()}</span></span></div>
      <button class="btn block" data-act="plateCancel">${icon('x', 18)}${tr('ביטול', 'Cancel')}</button></div>`;
  }
  if (PLATE.step === 'result') return head + plateResultHtml(pic);
  return head + plateStartHtml(pic);
}

function plateStartHtml(pic) {
  const phone = !!(A && A.photo);
  const meal = MEAL[PLATE.meal] ? MEAL[PLATE.meal].label : '';
  if (!aiSet().key) {
    return `<div class="body">
      <div class="empty-state">${icon('camera', 36)}<b style="color:var(--text)">${tr('צלמו את הצלחת, והאפליקציה תכתוב מה יש בה', 'Take a photo of the plate, and the app writes down what is on it')}</b></div>
      <p class="small muted" style="margin:0">${tr('הזיהוי נעשה ב-Google Gemini, בחינם. צריך פעם אחת מפתח אישי וחינמי, שמגדירים בצ׳אט (אותו מפתח משמש גם לצ׳אט ולקריאת תוויות).', 'Gemini (Google) recognizes the food, for free. You need a free personal key once; you set it up in the chat (the same key works for the chat and for reading labels).')}</p>
      <button class="btn primary big block" data-act="plateToChat">${icon('sparkle', 18)}${tr('להגדרת המפתח בצ׳אט', 'Set up the key in the chat')}</button>
    </div>`;
  }
  return `<div class="body">
    ${pic}
    ${PLATE.err ? `<div class="small warn-t">${esc(PLATE.err)}</div>${PLATE.img ? `<button class="btn primary block" data-act="plateRetry">${icon('undo', 18)}${tr('לנסות שוב עם התמונה הזאת', 'Try again with this photo')}</button>` : ''}` : ''}
    ${PLATE.note ? `<div class="small muted">${esc(PLATE.note)}</div>` : ''}
    ${pic ? '' : `<div class="empty-state">${icon('camera', 36)}<b style="color:var(--text)">${tr(`צלמו את מה שאכלתם ב${meal}`, `Take a photo of your ${meal.toLowerCase()}`)}</b><span class="small muted">${tr('Gemini יכתוב מה יש בצלחת ובערך כמה. לפני ההוספה אפשר לבדוק ולתקן.', "Gemini writes what's on the plate and about how much. You can check and fix it before adding.")}</span></div>`}
    <div class="row" style="gap:8px">
      ${phone ? `<button class="btn grow${PLATE.err && PLATE.img ? '' : ' primary'}" data-act="plateCam">${icon('camera', 18)}${tr('צילום', 'Camera')}</button>` : ''}
      <button class="btn grow${phone || (PLATE.err && PLATE.img) ? '' : ' primary'}" data-act="plateGal">${icon('image', 18)}${phone ? tr('מתמונה קיימת', 'From a photo') : tr('בחירת תמונה', 'Choose a photo')}</button>
    </div>
    <div class="small muted">${tr('כדאי לצלם מלמעלה ובאור טוב, שכל האוכל ייראה. התמונה נשלחת ל-Google לזיהוי (צריך אינטרנט) ולא נשמרת באפליקציה.', 'Best from above in good light, with all the food in view. The photo is sent to Google to recognize the food (needs internet) and is not kept in the app.')}</div>
    <input type="file" accept="image/*" id="plateFile" data-on="plateFile" hidden>
  </div>`;
}

function plateResultHtml(pic) {
  const meal = MEAL[PLATE.meal] ? MEAL[PLATE.meal].label : '';
  const rows = Math.min(10, Math.max(3, PLATE.text.split('\n').length + 1));
  return `<div class="body">
    ${pic}
    ${PLATE.note ? `<div class="small muted">${esc(PLATE.note)}</div>` : ''}
    <label class="field"><span>${tr('מה יש בצלחת (מאכל בכל שורה, אפשר לתקן)', "What's on the plate (a food on each line; you can fix it)")}</span>
      <textarea class="note" rows="${rows}" data-on="plateText" autocomplete="off">${esc(PLATE.text)}</textarea></label>
    <div id="plateLive">${plateLiveHtml()}</div>
    <div class="small muted">${tr('המשקלים הם הערכה של Gemini לפי התמונה. אם שקלת משהו או שאתה יודע כמה היה, תקן את המספר בשורה שלו.', "The weights are Gemini's estimate from the photo. If you weighed something or know how much there was, fix the number on its line.")}</div>
    ${PLATE.precise ? '' : `<div class="mktphoto">
      <div class="section-t" style="margin:0">${icon('sparkle', 16)} ${tr('לא נראה מדויק?', "Doesn't look right?")}</div>
      <input class="search" type="text" data-on="plateHint" value="${esc(PLATE.hint)}" placeholder="${tr('פרט שיעזור (לא חובה): צלחת קטנה, מטוגן בשמן…', 'A detail that helps (optional): small plate, fried in oil…')}" autocomplete="off">
      <button class="btn block" data-act="platePrecise">${tr('בדיקה מדויקת יותר (לוקחת יותר זמן)', 'A more careful check (takes longer)')}</button>
    </div>`}
  </div>
  <footer><button class="btn" data-act="plateAgain">${icon('camera', 18)}${tr('צילום אחר', 'Another photo')}</button><button class="btn primary grow" data-act="plateAdd">${icon('plus', 18)}${tr(`הוספה ל${meal}`, `Add to ${meal.toLowerCase()}`)}</button></footer>`;
}

/** The diary items in the text. A line as Gemini wrote it is one food, even when its name has other foods'
 *  names in it ("קציצות דגים ברוטב" is not meatballs + fish); a line the user wrote is read like the add box. */
function plateItems(text) {
  const out = [];
  for (const raw of String(text || '').split('\n')) {
    const line = raw.trim();
    if (!line) continue;
    const parsed = P.parseItems(line, lex());
    const dish = PLATE.dish[line];
    if (dish && parsed.length > 1) out.push({ name: dish, qty: parsed[0].qty, unit: parsed[0].unit, with: [], note: '' });
    else out.push(...parsed);
  }
  return out;
}
/** What will be added, and about how many calories (with Gemini's values for foods the app doesn't know). */
function plateLiveHtml() {
  const items = plateItems(PLATE.text);
  if (!items.length) return `<div class="small muted">${tr('אין עדיין מה להוסיף.', 'Nothing to add yet.')}</div>`;
  const show = typeof nutOn === 'function' && nutOn();
  const user = plateUser(items);
  const sum = { k: 0, p: 0, c: 0, f: 0 };
  const chips = items.map(it => {
    const n = show ? NU.itemNut(it, (t) => (user[t] && !plateKnown(t) ? { name: t, cat: catOf(t) } : resolveFood(t)), user) : null;
    if (n) { sum.k += n.k; sum.p += n.p; sum.c += n.c; sum.f += n.f; }
    const k = n && !n.unknown ? ` · ${kc(Math.round(n.k))}` : '';
    return `<span class="chip sel">${esc(P.formatItem(it))}${k}</span>`;
  }).join('');
  const r = (x) => Math.round(x);
  return `<div class="preview"><span class="small muted">${tr('יתווסף:', 'Will be added:')}</span><div class="chips">${chips}</div>
    ${show && sum.k > 0 ? `<div class="small" style="font-weight:600">${tr(`בערך ${kc(r(sum.k))} קלוריות`, `About ${kc(r(sum.k))} calories`)} <span class="muted" style="font-weight:400">· ${tr('חלבון', 'Protein')} ${r(sum.p)} · ${tr('פחמימות', 'Carbs')} ${r(sum.c)} · ${tr('שומן', 'Fat')} ${r(sum.f)} ${tr('ג׳', 'g')}</span></div>` : ''}</div>`;
}
/** db.nut with Gemini's values for the foods the app doesn't know yet. */
function plateUser(items) {
  const user = Object.assign({}, db.nut || {});
  for (const it of items) {
    const v = PLATE.vals[nk(it.name)];
    if (v && !plateKnown(it.name)) user[it.name] = v;
  }
  return user;
}
/** Whether the app has values for the whole name: the user's own, or a food of the built-in table.
 *  (Not just a food inside the name: "קציצות דגים ברוטב" is not "קציצות".) */
function plateKnown(name) {
  if (db.nut && db.nut[name]) return true;
  const c = lex().aliases[nk(name)];
  return !!(c && (NU.NUT[c] || NU.NUT[NU.NUT_EN[c]] || (db.nut && db.nut[c])));
}

/* ---------- Gemini ---------- */
const PLATE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    items: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          name: { type: 'STRING' }, qty: { type: 'NUMBER', nullable: true }, unit: { type: 'STRING', nullable: true }, grams: { type: 'NUMBER', nullable: true },
          k: { type: 'NUMBER', nullable: true }, p: { type: 'NUMBER', nullable: true }, c: { type: 'NUMBER', nullable: true }, f: { type: 'NUMBER', nullable: true },
        },
        required: ['name', 'grams'],
      },
    },
    note: { type: 'STRING' },
  },
  required: ['items'],
};
/** The app's own food names in the user's language, so Gemini writes foods the app already knows. */
function plateNames() {
  const en = LANG === 'en';
  return Object.keys(BASE.dict).filter(n => en ? /^[a-z]/i.test(n) : /^[א-ת]/.test(n));
}
function platePrompt(hint) {
  const en = LANG === 'en';
  const units = en ? 'slices, cups, tablespoons, teaspoons, pieces, bowls, eggs, cans, bottles' : FD.UNIT_LIST.filter(u => u !== 'גרם').join(', ');
  return [
    `This is a photo of a meal. List every food and drink in it, the way the person would write it in a food diary, ${en ? 'in English' : 'in Hebrew'}.`,
    `name: when one of these foods fits, write exactly its name: ${plateNames().join(', ')}.`,
    'Otherwise a short, common name. A mixed dish is one food (shakshuka, a tuna sandwich, a slice of pizza); foods that lie separately on the plate are separate foods (schnitzel, rice, salad).',
    `qty and unit: how much there is. Things that are counted: the count, with unit null for whole items (1 schnitzel, 2 eggs, 1 apple) or one of these units: ${units}. Foods that are not counted (rice, pasta, salad, meat, cooked dishes, spreads on bread): the weight in grams, unit "${en ? 'g' : 'גרם'}". Estimate from the plate, the cutlery and usual portion sizes.`,
    'grams: for every food, your best estimate of how many grams of it are on the plate (the edible part, as served). Work it out from the size of the food against the plate (a dinner plate is about 27 cm across, a side plate about 20 cm), the cutlery, a glass or a hand, and from how thick or how high the food lies. Do not round to "typical portion" numbers when the photo shows more or less.',
    'k, p, c, f: kcal, protein, carbohydrates and fat in grams per 100 g of that food as served, from standard food composition tables. For fried, breaded or sautéed food the values include the oil it took in.',
    `Do not list the plate, cutlery, napkins or decorations; sauces and oil only when you can see them. If there is no food in the photo, return an empty list and say in note${en ? '' : ' (in Hebrew)'} what the photo shows.`,
  ].concat(hint ? [`The person who ate it adds: "${String(hint).replace(/["\n]/g, ' ').slice(0, 200)}". Take it into account.`] : []).join('\n');
}
/** Gemini's foods -> lines the diary understands ("150 גרם אורז"), the lines that are one dish, and the values
 *  per 100 g (with the weight of one piece or serving) for foods the app may not know. */
function plateFromAnswer(v) {
  if (Array.isArray(v)) v = { items: v };
  if (!v || typeof v !== 'object') return null;
  const list = v.items || v.foods || v.food || [];
  if (!Array.isArray(list)) return null;
  const lines = [], vals = {}, dish = {};
  const gram = /^(g|gr|gram|grams|גר|גר׳|גרם|גרמים)$/i;
  for (const x of list) {
    if (!x || typeof x !== 'object') continue;
    const name = String(x.name || '').replace(/\s+/g, ' ').trim();
    if (!name) continue;
    const q = mktNum(x.qty);
    let unit = String(x.unit || '').trim();
    if (gram.test(unit)) unit = LANG === 'en' ? 'g' : 'גרם';
    let line = name;
    if (q != null && q > 0) {
      const qs = P.fmtQty(Math.round(q * 4) / 4 || q);
      line = unit ? `${qs} ${unit} ${name}` : (q === 1 ? name : `${qs} ${name}`);
    }
    // written the app's way when it is one food the app reads ("2 פרוסות לחם כוסמין"); else as it is, one dish
    let parsed = P.parseItems(line, lex());
    const g0 = mktNum(x.grams);
    // the weight seen in the photo counts, not the app's usual piece: when they differ by more than a quarter
    // (a big schnitzel, a small pita), the food is written in grams
    if (g0 > 0 && !gram.test(unit) && parsed.length === 1 && plateKnown(parsed[0].name)) {
      const appG = NU.itemNut(parsed[0], resolveFood, db.nut || {}).g;
      if (appG > 0 && Math.abs(appG - g0) / g0 > 0.25) {
        line = `${Math.max(5, Math.round(g0 / 5) * 5)} ${LANG === 'en' ? 'g' : 'גרם'} ${name}`;
        parsed = P.parseItems(line, lex());
      }
    }
    if (parsed.length === 1) line = P.formatItem(parsed[0]);
    else if (parsed.length > 1) dish[line] = name;
    lines.push(line);
    const k = mktNum(x.k);
    if (k != null && k > 0 && k < 950) {
      const o = { k: Math.round(k), p: mktNum(x.p) || 0, c: mktNum(x.c) || 0, f: mktNum(x.f) || 0 };
      // the weight of one: of a piece when counted ("2 קציצות", 160 g -> 80), of the serving when not
      const g = mktNum(x.grams);
      if (g > 0 && !unit) o.g = Math.round(q > 0 ? g / q : g);
      vals[nk(name)] = o;
      if (parsed.length === 1 && parsed[0].name !== name) vals[nk(parsed[0].name)] = o;
    }
  }
  return { lines, vals, dish, note: typeof v.note === 'string' ? v.note.trim() : '' };
}

/** Seconds since the photo was sent, after the first few. */
function plateSecText() {
  const sec = PLATE.t0 ? Math.round((Date.now() - PLATE.t0) / 1000) : 0;
  return sec >= 3 ? tr(`${sec} שנ׳`, `${sec}s`) : '';
}
/** The answer, read: the lines and values, or null if it isn't the list that was asked for. */
function plateParse(text) {
  let v = null;
  try { v = JSON.parse(text.slice(text.search(/[[{]/), Math.max(text.lastIndexOf('}'), text.lastIndexOf(']')) + 1)); } catch (e) { v = null; }
  return plateFromAnswer(v);
}
/** A photo of the meal arrived (base64 JPEG). */
window.onFoodPhoto = (b64, status) => {
  const pend = photoTaken('food');
  if (status === 'cancel') return;
  if (!sheetStack.find(s => s.id === 'plate')) {
    // the app was closed while the camera was open: the window opens again, for the same day and meal
    if (!pend || !b64) return;
    while (sheetStack.length) closeSheet();
    if (pend.date && pend.date !== S.date) { S.date = pend.date; render(); }
    openPlate(pend.meal);
  }
  if (!b64) {
    PLATE.err = status === 'nocamera' ? tr('לא הצלחתי לפתוח את המצלמה', "Couldn't open the camera") : tr('לא הצלחתי לפתוח את התמונה', "Couldn't open the photo");
    plateRefresh();
    return;
  }
  PLATE.hint = '';
  plateAsk(b64, false);
};
/** Sends the photo. precise: a careful check (more thinking, full detail, the user's hint), slower. */
function plateAsk(b64, precise) {
  plateStop();
  Object.assign(PLATE, { img: b64, step: 'start', text: '', vals: {}, dish: {}, err: '', note: '', status: '', reading: true, t0: Date.now(), precise: !!precise });
  plateRefresh();
  PLATE.tick = setInterval(() => {
    const e = $('#plateSec');
    if (!e || !PLATE.reading) { clearInterval(PLATE.tick); PLATE.tick = 0; return; }
    e.textContent = plateSecText();
  }, 1000);
  PLATE.ask = aiPhotoAsk({
    b64, prompt: platePrompt(precise ? PLATE.hint : ''), schema: PLATE_SCHEMA, res: 'MEDIA_RESOLUTION_MEDIUM', precise: !!precise,
    parse: plateParse,
    status(t) { PLATE.status = t; const e = $('#plateStat'); if (e) e.textContent = t; },
    done(r) {
      PLATE.ask = null; plateStop();
      if (!sheetStack.find(x => x.id === 'plate')) return;
      PLATE.note = r.note;
      if (!r.lines.length) {
        PLATE.err = tr('לא זיהיתי אוכל בתמונה. אפשר לצלם שוב, קרוב יותר ובאור טוב.', "I didn't find food in the photo. Try again, closer and in good light.");
        plateRefresh();
        return;
      }
      Object.assign(PLATE, { text: r.lines.join('\n'), vals: r.vals, dish: r.dish, step: 'result' });
      plateRefresh();
    },
    fail(why) {
      PLATE.ask = null; plateStop();
      if (!sheetStack.find(x => x.id === 'plate')) return;
      PLATE.err = tr('Gemini לא הצליח לזהות את התמונה', "Gemini couldn't recognize the photo") + (why ? ` (${why})` : '');
      plateRefresh();
    },
  });
}
/** A photo chosen in the browser / the Windows app: made smaller first. */
function plateReadFile(file) {
  if (!file) return;
  const img = new Image();
  const url = URL.createObjectURL(file);
  img.onload = () => {
    const sc = Math.min(1, 1024 / Math.max(img.width, img.height));
    const cv = document.createElement('canvas');
    cv.width = Math.round(img.width * sc); cv.height = Math.round(img.height * sc);
    cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
    URL.revokeObjectURL(url);
    window.onFoodPhoto(cv.toDataURL('image/jpeg', 0.8).split(',')[1], 'ok');
  };
  img.onerror = () => { URL.revokeObjectURL(url); window.onFoodPhoto(null, 'error'); };
  img.src = url;
}

const PLATE_ACT = {
  openPlate() { const inp = $('#sheets [data-on="addText"]'); if (inp) ADD.text = inp.value; openPlate(ADD.meal); },
  plateCam() { if (A && A.photo) { photoPending('food', { meal: PLATE.meal }); A.photo('food', 'camera'); } else { const f = $('#plateFile'); if (f) { f.setAttribute('capture', 'environment'); f.click(); } } },
  plateGal() { if (A && A.photo) { photoPending('food', { meal: PLATE.meal }); A.photo('food', 'gallery'); } else { const f = $('#plateFile'); if (f) { f.removeAttribute('capture'); f.click(); } } },
  plateAgain() { plateStop(); Object.assign(PLATE, { step: 'start', img: '', text: '', vals: {}, dish: {}, err: '', note: '' }); plateRefresh(); },
  plateCancel() { plateStop(); PLATE.err = ''; plateRefresh(); },
  plateRetry() { if (PLATE.img) plateAsk(PLATE.img, PLATE.precise); },
  platePrecise() { const h = $('#sheets [data-on="plateHint"]'); if (h) PLATE.hint = h.value.trim(); if (PLATE.img) plateAsk(PLATE.img, true); },
  plateToChat() { while (sheetStack.length) closeSheet(); S.tab = 'chat'; render({ anim: true }); },
  plateAdd() {
    const box = $('#sheets [data-on="plateText"]');
    if (box) PLATE.text = box.value;
    const items = plateItems(PLATE.text);
    if (!items.length) { toast(tr('אין מה להוסיף', 'Nothing to add')); return; }
    // foods the app doesn't know: Gemini's typical values, so they count (the user can change them later)
    let learned = false;
    for (const it of items) {
      const v = PLATE.vals[nk(it.name)];
      if (v && !plateKnown(it.name)) { db.nut = db.nut || {}; db.nut[it.name] = Object.assign({ gk: 'serving', ai: true }, v); learned = true; }
    }
    if (learned && typeof nutInvalidate === 'function') nutInvalidate();
    const meal = PLATE.meal;
    closeSheet();
    addItemsToMeal(S.date, meal, items);
    if (sheetStack.find(s => s.id === 'add')) { ADD.meal = meal; replaceSheetBody('add', addSheetHtml()); }
    else render({ keepScroll: true });
  },
};
const PLATE_ON = {
  plateText(el) { PLATE.text = el.value; const l = $('#plateLive'); if (l) l.innerHTML = plateLiveHtml(); },
  plateHint(el) { PLATE.hint = el.value; },
};
const PLATE_FILE_ON = {
  plateFile(el) { const f = el.files && el.files[0]; el.value = ''; plateReadFile(f); },
};

/* =============================================================================
 * Values for foods the app doesn't know. Without this such a food is counted by a rough guess from its
 * category (or not at all). With a Gemini key the app asks once for the food's typical values per 100 g and
 * the weight of one serving, keeps them like values the user typed (marked ai), and counts by them from then on.
 * ========================================================================== */
const NUTAI = { busy: false, tried: new Set() };
const NUTAI_SCHEMA = {
  type: 'OBJECT',
  properties: {
    items: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: { name: { type: 'STRING' }, k: { type: 'NUMBER', nullable: true }, p: { type: 'NUMBER', nullable: true }, c: { type: 'NUMBER', nullable: true }, f: { type: 'NUMBER', nullable: true }, g: { type: 'NUMBER', nullable: true } },
        required: ['name', 'k'],
      },
    },
  },
  required: ['items'],
};
function nutAiOn() { return !!aiSet().key && nutOn() && nutSet().ai !== false; }
/** Whether a food is counted by a rough guess (its category) or not at all. */
function nutAiNeeds(name) {
  if (db.nut && db.nut[name]) return false;
  const r = resolveFood(name);
  if (!r) return true;
  const n = NU.nutFor(r.name, r.cat, db.nut || {});
  return !n || n.src === 'cat';
}
/** The foods of these items (and what comes "with" them) that have no real values yet. */
function nutAiNames(items) {
  const out = [];
  for (const it of items || []) for (const nm of [it.name].concat(it.with || [])) {
    const name = String(nm || '').trim();
    if (name && !it.amb && !out.includes(name) && nutAiNeeds(name)) out.push(name);
  }
  return out;
}
/** Asks Gemini for the values of these foods and keeps them. cb(how many were filled, why not). */
function nutAiFill(names, cb) {
  names = names.filter(n => !NUTAI.tried.has(n)).slice(0, 20);
  if (!names.length || NUTAI.busy) { if (cb) cb(0, ''); return; }
  NUTAI.busy = true;
  names.forEach(n => NUTAI.tried.add(n));
  const prompt = [
    'For each food name below (as a person wrote it in a food diary, mostly Israeli food, in Hebrew or English) give its typical nutrition values per 100 g as it is eaten (cooked or prepared), from standard food composition tables:',
    'k = kcal, p = protein g, c = carbohydrates g, f = fat g, and g = the weight in grams of one piece or one usual serving of it.',
    'name: exactly as written below. If a name is not a food or you do not know it, give k = null.',
    names.map(n => '- ' + n).join('\n'),
  ].join('\n');
  aiPhotoAsk({
    prompt, schema: NUTAI_SCHEMA,
    parse(out) {
      let v = null;
      try { v = JSON.parse(out.slice(out.search(/[[{]/), Math.max(out.lastIndexOf('}'), out.lastIndexOf(']')) + 1)); } catch (e) { return null; }
      const list = Array.isArray(v) ? v : v && v.items;
      return Array.isArray(list) ? list : null;
    },
    status() { },
    done(list) {
      NUTAI.busy = false;
      let filled = 0;
      for (const x of list) {
        const name = names.find(n => nk(n) === nk(String((x && x.name) || '')));
        const k = x && mktNum(x.k);
        if (!name || !(k > 0 && k < 950) || !nutAiNeeds(name)) continue;
        const e = { k: Math.round(k), p: mktNum(x.p) || 0, c: mktNum(x.c) || 0, f: mktNum(x.f) || 0, gk: 'serving', ai: true };
        const g = mktNum(x.g);
        if (g >= 1 && g <= 1500) e.g = Math.round(g);
        db.nut = db.nut || {};
        db.nut[name] = e;
        filled++;
      }
      if (filled) { nutInvalidate(); save(); render({ keepScroll: true }); if (sheetStack.find(s => s.id === 'nutday')) replaceSheetBody('nutday', nutDayHtml()); }
      if (cb) cb(filled, '');
    },
    fail(why) { NUTAI.busy = false; names.forEach(n => NUTAI.tried.delete(n)); if (cb) cb(0, why); },
  });
}
/** After foods were added: the ones without real values are completed quietly. */
function nutAiAuto(items) {
  if (!nutAiOn()) return;
  const names = nutAiNames(items);
  if (names.length) nutAiFill(names, (n) => { if (n) toast(tr(`הערכים של ${names.slice(0, 2).join(', ')}${names.length > 2 ? '…' : ''} הושלמו עם Gemini`, `Values for ${names.slice(0, 2).join(', ')}${names.length > 2 ? '…' : ''} were filled in with Gemini`)); });
}
const NUTAI_ACT = {
  /** In the day's breakdown: complete every food of the day that is a rough guess or has no values. */
  nutAiDay(el) {
    const day = getDay(S.date, false);
    const names = nutAiNames(day ? MEALS.flatMap(m => day.meals[m] || []) : []);
    names.forEach(n => NUTAI.tried.delete(n));
    if (!names.length) return;
    el.disabled = true; el.innerHTML = `<span class="spin"></span>${tr('Gemini משלים ערכים…', 'Gemini is filling in values…')}`;
    nutAiFill(names, (n, why) => {
      if (!n) { toast(tr('Gemini לא הצליח להשלים ערכים', "Gemini couldn't fill in the values") + (why ? ` (${why})` : '')); if (sheetStack.find(s => s.id === 'nutday')) replaceSheetBody('nutday', nutDayHtml()); }
      else toast(tr(`הושלמו ערכים של ${n} מאכלים`, `Filled in values for ${n} foods`));
    });
  },
  nutAi() { const n = nutSet(); n.ai = n.ai === false; save(); render({ keepScroll: true }); },
};
Object.assign(PLATE_ACT, NUTAI_ACT);
