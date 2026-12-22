/* The lesson player: five stages (Engage, Explore, Explain, Elaborate, Evaluate), narration, evidence, questions and results. */
(async function () {
  'use strict';
  const { $, el, read, write, drop, rich } = K;
  const STAGE = { engage: 'Engage', explore: 'Explore', explain: 'Explain', elaborate: 'Elaborate', evaluate: 'Evaluate' };
  const MODE_LABEL = { predict: 'Your prediction', check: 'Check your understanding', apply: 'Apply it', quiz: 'Mastery check', reflect: 'Think about it' };
  const main = $('#main');
  const fail = text => { main.replaceChildren(el('p', 'card', text)); };
  const CODE = (new URLSearchParams(location.search).get('l') || '').toUpperCase();

  const me = read(sessionStorage, K.WHO) || read(localStorage, K.WHO);
  if (!me || !me.code) { location.replace('../'); return; }
  let CFG, L, T = {};
  try { CFG = await K.json('../config.json'); } catch (e) { return fail('The lesson could not be loaded. Check your internet and reload the page.'); }
  const TEST = !CFG.service;
  const meta = CFG.lessons.find(l => l.code === CODE);
  if (!meta) return fail('This lesson was not found. Go back to your lessons and choose one.');
  if (!TEST) {                                                // lessons open one by one (guidance for students, not security)
    const done = new Set([...(me.done || []), ...K.finishedLocal(me.code)]);
    const order = CFG.lessons.slice().sort((a, b) => a.term - b.term || a.week - b.week || a.code.localeCompare(b.code));
    const next = order.find(l => !done.has(l.code));
    if (!done.has(CODE) && (!next || next.code !== CODE)) { location.replace('../'); return; }
  }
  try { L = await K.json(`../lessons/${CODE}/lesson.json`); } catch (e) { return fail('This lesson is not ready yet. Go back to your lessons.'); }
  if (meta.audio) { try { T = await K.json(`../lessons/${CODE}/audio/timings.json`); } catch (e) { T = {}; } }
  document.title = `${L.code} ${L.title} · Silverleaf Kenya`;

  /* ---------- the lesson as a list of screens and questions */
  const SCREENS = [], QS = [];
  L.stages.forEach(st => st.screens.forEach(sc => SCREENS.push(Object.assign({}, sc, { stage: st.id }))));
  SCREENS.forEach((sc, i) => (sc.questions || []).forEach(q => QS.push({ q, sc, stage: sc.stage, i })));
  const QBY = Object.fromEntries(QS.map(x => [x.q.id, x]));
  const SBY = Object.fromEntries(SCREENS.map((s, i) => [s.id, i]));
  const firstOf = {}, lastOf = {};
  SCREENS.forEach((s, i) => { if (!(s.stage in firstOf)) firstOf[s.stage] = i; lastOf[s.stage] = i; });

  /* ---------- saved state (answers survive a reload) */
  const KEY = `slk-lesson:${me.code}:${CODE}`;
  const fresh = () => { const now = Date.now(); return { v: 1, n: SCREENS.length, i: -1, max: -1, ans: {}, judged: {}, startedAt: new Date(now).toISOString(), attempt: `${me.code}|${CODE}|${now}`, secs: 0, stagesDone: {}, finished: false, sent: '' }; };
  let S = read(localStorage, KEY);
  if (!S || S.v !== 1 || S.n !== SCREENS.length) S = fresh();
  const save = () => write(localStorage, KEY, S);
  setInterval(() => { if (!document.hidden && S.i >= 0 && !S.finished) { S.secs++; if (S.secs % 15 === 0) save(); } }, 1000);
  addEventListener('pagehide', save);
  K.flush(CFG.service, me.code);

  /* ---------- audio: one player for the whole lesson */
  const audio = new Audio(); audio.preload = 'auto';
  let capsOn = read(localStorage, 'slk-caps') !== false;
  let cur = null;                                              // what is on screen: {sc, revealNodes, capSpans, hasAudio}

  const fmt = n => (typeof n === 'number' ? n.toLocaleString('en-KE', { maximumFractionDigits: 2 }) : String(n));
  const shownText = item => (typeof item === 'string' ? item : item[0]);

  /* ---------- the bar and the stage chips */
  function chrome(sc) {
    $('#ttl').textContent = `${L.code} · ${L.title}`;
    $('#person').textContent = me.name;
    const ul = $('#stages'); ul.hidden = false; ul.replaceChildren();
    L.stages.forEach(st => {
      const li = el('li', 'chip' + (sc && sc.stage === st.id ? ' now' : S.stagesDone[st.id] ? ' done' : ''));
      li.append(STAGE[st.id], el('small', '', L.minutes[st.id] + ' min'));
      if (sc && sc.stage === st.id) li.setAttribute('aria-current', 'step');
      ul.append(li);
    });
    $('#meter').hidden = false;
    $('#meterfill').style.width = (S.i < 0 ? 0 : Math.round(100 * S.i / Math.max(SCREENS.length - 1, 1))) + '%';
  }

  /* ---------- start screen */
  function startScreen() {
    S.i = S.i < 0 ? -1 : S.i;
    chrome(null);
    stopAudio();
    const card = el('section', 'card screen');
    card.append(el('div', 'stagebanner', `Lesson ${L.code} · Term ${L.term} · Week ${L.week}`), el('h2', '', L.title));
    card.append(el('p', 'muted', `Strand ${L.strand} · Sub-strand ${L.substrand} · 40 minutes in 5 stages`));
    const know = el('div'); know.append(el('h3', '', 'You will know that ...'));
    const ul1 = el('ul'); L.knows.forEach(k => ul1.append(el('li', '', k.text))); know.append(ul1);
    const abilities = el('div'); abilities.append(el('h3', '', 'You will be able to ...'));
    const ul2 = el('ul'); L.shows.forEach(k => ul2.append(el('li', '', k.text))); abilities.append(ul2);
    card.append(know, abilities);
    const need = el('div'); need.append(el('h3', '', 'What you need for this lesson'));
    const ul3 = el('ul');
    const voiced = !!meta.audio;                               // headphones are only needed when the lesson has a voice
    const needs = L.need.filter(n => voiced || !/headphone|earphone/i.test(n.item));
    needs.forEach(n => { const li = el('li'); li.append(rich(n.item)); if (n.optional) li.append(el('span', 'tag', 'optional')); if (n.why) li.append(el('span', 'hint', ' ' + n.why)); ul3.append(li); });
    need.append(ul3); if (needs.length) card.append(need);
    card.append(el('p', 'hint', voiced ? 'This lesson is read to you by an AI copy of a human voice. Use headphones in a quiet place. You can read along with the words on the screen.' : 'This lesson has no voice yet. Read each screen carefully, then answer the questions.'));
    const nav = el('div', 'nav');
    if (S.i >= 0 && S.max >= 0) {
      const go = el('button', 'btn primary', 'Continue where I stopped'); go.type = 'button'; go.addEventListener('click', () => show(S.i));
      const again = el('button', 'btn ghost', 'Start again'); again.type = 'button';
      again.addEventListener('click', () => { if (confirm('Start this lesson again? Your answers in this attempt will be cleared.')) { S = fresh(); save(); show(0); } });
      nav.append(again, go);
    } else {
      const go = el('button', 'btn primary', 'Start the lesson'); go.type = 'button'; go.addEventListener('click', () => { S.max = Math.max(S.max, 0); show(0); });
      nav.append(el('span'), go);
    }
    card.append(nav);
    main.replaceChildren(card);
    scrollTo(0, 0);
  }

  /* ---------- blocks (what the student sees) */
  function imgSrc(src) { return `../lessons/${CODE}/${src}`; }
  function figure(f) {
    const fig = el('figure', 'b-fig');
    const img = el('img'); img.src = imgSrc(f.src); img.alt = f.alt || ''; img.loading = 'lazy'; img.decoding = 'async';
    fig.append(img);
    if (f.caption || f.credit) {
      const c = el('figcaption'); if (f.caption) c.append(rich(f.caption));
      if (f.credit) { const cr = el('span', 'credit'); if (f.link) { const a = el('a', '', f.credit); a.href = f.link; a.target = '_blank'; a.rel = 'noopener noreferrer'; cr.append(a); } else cr.textContent = f.credit; c.append(cr); }
      fig.append(c);
    }
    return fig;
  }
  const mmss = s => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  function factFile(facts, label) {
    const d = el('details'); d.append(el('summary', '', label || 'Fact file: use this if the page will not open'));
    const ul = el('ul'); facts.forEach(f => ul.append(el('li', '', f))); d.append(ul); return d;
  }
  function blockNode(b) {
    let n;
    switch (b.kind) {
      case 'text': n = el('p', 'b-text'); n.append(rich(b.text)); break;
      case 'points': case 'steps': {
        n = el(b.kind === 'points' ? 'ul' : 'ol', 'b-' + b.kind);
        b.items.forEach((t, i) => { const li = el('li'); li.append(rich(t)); const at = Array.isArray(b.at) ? b.at[i] : null; if (at !== null && at !== undefined) li.dataset.at = at; n.append(li); });
        break;
      }
      case 'formula': n = el('div', 'b-formula', b.text); break;
      case 'callout': n = el('div', 'b-callout ' + (b.tone || 'key')); if (b.title) n.append(el('b', '', b.title)); if (b.text) n.append(rich(b.text)); break;
      case 'scenario': n = el('div', 'b-scenario'); if (b.title) n.append(el('b', '', b.title)); n.append(rich(b.text));
        if (!/made up|made-up|invented|practice|hypothetical|imagine/i.test((b.title || '') + ' ' + (b.text || ''))) n.append(el('p', 'hint', 'This situation is made up for practice.'));
        break;
      case 'compare': {
        n = el('div', 'b-compare');
        ['left', 'right'].forEach(side => { const d = el('div'); d.append(el('h4', '', b[side].title)); const ul = el('ul'); b[side].items.forEach(t => { const li = el('li'); li.append(rich(t)); ul.append(li); }); d.append(ul); n.append(d); });
        break;
      }
      case 'cards': {
        n = el('div', 'b-cards');
        b.items.forEach((c, i) => { const d = el('div'); d.append(el('h4', '', c.title)); const p = el('p'); p.append(rich(c.text || '')); d.append(p); const at = Array.isArray(b.at) ? b.at[i] : null; if (at !== null && at !== undefined) d.dataset.at = at; n.append(d); });
        break;
      }
      case 'timeline': {
        n = el('ul', 'b-timeline');
        b.items.forEach((t, i) => { const li = el('li'); li.append(el('b', '', t.when + ' '), rich(t.text)); const at = Array.isArray(b.at) ? b.at[i] : null; if (at !== null && at !== undefined) li.dataset.at = at; n.append(li); });
        break;
      }
      case 'table': {
        n = el('div', 'b-table'); const t = el('table');
        if (b.caption) { const vis = el('div', 'tcap', b.caption); vis.setAttribute('aria-hidden', 'true'); n.append(vis); t.append(el('caption', 'sr', b.caption)); }
        const hr = el('tr'); b.head.forEach(h => { const th = el('th', '', h); th.scope = 'col'; hr.append(th); }); const th = el('thead'); th.append(hr); t.append(th);
        const tb = el('tbody'); b.rows.forEach(r => { const tr = el('tr'); r.forEach(c => { const td = el('td'); td.append(rich(c)); tr.append(td); }); tb.append(tr); }); t.append(tb);
        const scroller = el('div', 'tscroll'); scroller.tabIndex = 0; scroller.setAttribute('role', 'region'); scroller.setAttribute('aria-label', b.caption || 'Table'); scroller.append(t); n.append(scroller);
        const swipe = el('p', 'swipe hint', 'Swipe sideways to see every column ›'); swipe.hidden = true; n.append(swipe);
        const wide = () => { swipe.hidden = !(scroller.scrollWidth > scroller.clientWidth + 2); };
        if (window.ResizeObserver) { const ro = new ResizeObserver(wide); ro.observe(scroller); ro.observe(t); } else requestAnimationFrame(wide);
        break;
      }
      case 'figure': n = figure(b); break;
      case 'gallery': n = el('div', 'b-gallery'); b.items.forEach(f => n.append(figure(f))); break;
      case 'video': {
        n = el('div', 'src video');
        n.append(el('div', 'meta', `Video · ${b.channel}`), el('h3', '', b.title), el('p', 'hint', `Watch from ${mmss(b.start)} to ${mmss(b.end)}.`));
        const box = el('div', 'video'); const f = el('iframe');
        f.src = `https://www.youtube-nocookie.com/embed/${b.id}?start=${b.start}&end=${b.end}&rel=0&modestbranding=1&playsinline=1`;
        f.title = b.title; f.loading = 'lazy'; f.allowFullscreen = true; f.referrerPolicy = 'strict-origin-when-cross-origin';
        f.setAttribute('allow', 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture');
        box.append(f); n.append(box);
        const look = el('div', 'look'); look.append(el('b', '', 'Look and listen for: '), rich(b.look)); n.append(look);
        const a = el('a', '', 'Open on YouTube ↗'); a.href = `https://www.youtube.com/watch?v=${b.id}&t=${b.start}s`; a.target = '_blank'; a.rel = 'noopener noreferrer';
        const p = el('p', 'hint'); p.append(a); n.append(p);
        break;
      }
      case 'link': {
        n = el('div', 'src'); n.append(el('div', 'meta', `${b.outlet} · ${b.date}`), el('h3', '', b.title));
        const a = el('a', 'btn small', 'Open the article ↗'); a.href = b.url; a.target = '_blank'; a.rel = 'noopener noreferrer'; n.append(a);
        const look = el('div', 'look'); look.append(el('b', '', 'Find: '), rich(b.look)); n.append(look);
        n.append(factFile(b.facts)); break;
      }
      case 'book': {
        n = el('div', 'src book'); n.append(el('div', 'meta', 'Textbook stop'), el('h3', '', b.title), el('p', '', b.where));
        if (b.url) { const a = el('a', 'btn small', 'Open the book page ↗'); a.href = b.url; a.target = '_blank'; a.rel = 'noopener noreferrer'; n.append(a); }
        const look = el('div', 'look'); look.append(el('b', '', 'Find: '), rich(b.look)); n.append(look);
        n.append(factFile(b.facts, 'No book with you? Use this fact file')); break;
      }
      default: n = el('p', 'hint', '');
    }
    if (b.at !== undefined && !Array.isArray(b.at)) n.dataset.at = b.at;
    return n;
  }

  /* ---------- marking */
  function parseNum(s) {
    if (typeof s === 'number') return s;
    const t = String(s).toLowerCase().replace(/ksh\.?|kes|shillings?|\bsh\.?|\/=|[,\s%]/g, '').replace(/\u2212/g, '-');
    const n = Number(t);
    return t !== '' && isFinite(n) ? n : null;
  }
  function mark(q, v) {
    let ok = false, score = 0, max = 1;
    switch (q.kind) {
      case 'choice': ok = v === q.a; break;
      case 'multi': ok = [...q.a].sort().join() === [...v].sort().join(); break;
      case 'number': { const n = parseNum(v); ok = n !== null && Math.abs(n - q.a) <= (q.tol || 0) + 1e-9; break; }
      case 'text': { try { ok = new RegExp(q.a, 'i').test(String(v).trim().replace(/\s+/g, ' ')); } catch (e) { ok = false; } break; }
      case 'order': ok = v.length === q.items.length && v.every((x, i) => x === q.items[i]); break;
      case 'match': { const right = q.pairs.filter((p, i) => v[i] === p[1]).length; max = q.pairs.length; score = right; ok = right === max; break; }
      default: break;
    }
    if (q.kind !== 'match') score = ok ? 1 : 0;
    return { ok, score, max };
  }
  const keyed = q => q.a !== undefined || q.kind === 'order' || q.kind === 'match';       // the question has a right answer to compare with
  function answerText(q) {
    switch (q.kind) {
      case 'choice': return String(q.options[q.a]);
      case 'multi': return q.a.map(i => q.options[i]).join(' · ');
      case 'number': return fmt(q.a) + (q.unit ? ' ' + q.unit : '');
      case 'text': return q.eg;
      case 'order': return q.items.join(' → ');
      case 'match': return q.pairs.map(p => `${p[0]} → ${p[1]}`).join('; ');
      default: return q.model || '';
    }
  }
  function valueText(q, v) {
    if (v === null || v === undefined) return '';
    switch (q.kind) {
      case 'choice': return String(q.options[v]);
      case 'multi': return v.map(i => q.options[i]).join(' · ');
      case 'order': return v.join(' → ');
      case 'match': return q.pairs.map((p, i) => `${p[0]} → ${v[i] || '?'}`).join('; ');
      default: return String(v);
    }
  }

  /* ---------- one question */
  function questionNode(item, refresh) {
    const q = item.q;
    const st = S.ans[q.id] || (S.ans[q.id] = { done: false, tries: 0 });
    const wrap = el('section', 'q ' + q.mode);
    wrap.append(el('div', 'qn', MODE_LABEL[q.mode] || ''));
    const prompt = el('p', 'prompt'); prompt.append(rich(q.prompt)); wrap.append(prompt);
    const fb = el('div'); fb.setAttribute('aria-live', 'polite');
    const bar = el('div', 'row');
    let ctl;
    const submit = el('button', 'btn primary', q.kind === 'open' ? 'Show the model answer, then mark myself' : q.mode === 'predict' ? 'Lock in my prediction' : q.mode === 'quiz' ? 'Save my answer' : q.mode === 'reflect' ? 'Save' : 'Check my answer');
    submit.type = 'button'; submit.disabled = true;
    const onInput = () => { submit.disabled = st.done || ctl.get() === null; };

    switch (q.kind) {
      case 'choice': case 'multi': ctl = choiceControl(q, q.kind === 'multi', onInput); break;
      case 'number': case 'text': ctl = textControl(q, onInput); break;
      case 'order': ctl = orderControl(q, onInput); break;
      case 'match': ctl = matchControl(q, onInput); break;
      default: ctl = openControl(q, onInput); break;
    }
    wrap.append(ctl.node, bar, fb); bar.append(submit);

    function say(cls, label, text, review) {
      fb.replaceChildren();
      const d = el('div', 'fb ' + cls); d.append(el('b', '', label + ' '));
      if (text) d.append(rich(text));
      if (review && q.review && SBY[q.review] !== undefined) {
        const r = el('button', 'btn small ghost', 'Review: ' + SCREENS[SBY[q.review]].title); r.type = 'button'; r.style.marginLeft = '8px';
        r.addEventListener('click', () => show(SBY[q.review])); d.append(document.createElement('br'), r);
      }
      fb.append(d);
    }
    function finish(res, score, max, ok) {
      Object.assign(st, { done: true, res, score, max, ok });
      save(); ctl.lock(); submit.hidden = true; final(); refresh();
    }
    function final() {
      if (q.kind === 'open') { ctl.showModel(st, q, true); }
      const mode = q.mode, res = st.res;
      if (mode === 'predict') say('saved', 'Locked in.', 'You will test it against the evidence soon.');
      else if (mode === 'reflect') say('saved', 'Thank you.', 'Your honest answer helps your teacher.');
      else if (mode === 'quiz') say('saved', 'Answer saved.', q.kind === 'open' ? `You gave yourself ${st.score} of ${st.max}.` : '');
      else if (q.kind === 'open') say('saved', `You gave yourself ${st.score} of ${st.max}.`, q.why || '');
      else if (res === 'first') say('ok', 'Correct.', q.why);
      else if (res === 'second') say('ok', 'Correct this time.', q.why);
      else say('show', 'The answer is: ' + String(answerText(q)).replace(/[.\s]+$/, '') + '.', q.why, true);
      if ((mode === 'check' || mode === 'apply') && q.kind !== 'open') ctl.reveal(q, res !== 'shown' ? true : false);
    }
    submit.addEventListener('click', () => {
      const v = ctl.get(); if (v === null || st.done) return;
      st.val = v;
      if (q.kind === 'open') {
        if (!ctl.modelShown()) { ctl.showModel(st, q, false, (score) => finish('saved', score, q.marks || 1, null)); submit.hidden = true; save(); return; }
        return;
      }
      const m = mark(q, v);
      if (q.mode === 'predict') return finish('saved', 0, 0, keyed(q) ? m.ok : null);
      if (q.mode === 'reflect') return finish('saved', 0, 0, null);
      if (q.mode === 'quiz') return finish(m.ok ? 'right' : m.score > 0 ? 'partial' : 'wrong', m.score, m.max, m.ok);
      st.tries++;
      if (m.ok) return finish(st.tries === 1 ? 'first' : 'second', st.tries === 1 ? 1 : 0.5, 1, true);
      if (st.tries === 1 && q.hint) { say('hint', 'Not quite.', 'Hint: ' + q.hint + ' Try again.'); ctl.miss(v); save(); onInput(); return; }
      finish('shown', 0, 1, false);
    });

    if (st.done) { ctl.set(st.val); ctl.lock(); submit.hidden = true; final(); }
    else if (st.val !== undefined && st.tries === 0 && q.kind === 'open') { ctl.set(st.val); onInput(); }
    else if (st.tries === 1 && q.hint) { say('hint', 'Not quite.', 'Hint: ' + q.hint + ' Try again.'); onInput(); }
    return wrap;
  }

  function choiceControl(q, multi, onInput) {
    const box = el('div', 'opts'), inputs = [];
    q.options.forEach((t, i) => {
      const lab = el('label', 'opt'), inp = el('input'), span = el('span');
      inp.type = multi ? 'checkbox' : 'radio'; inp.name = q.id; inp.value = i; span.append(rich(t));
      lab.append(inp, span); inputs.push([inp, lab]); box.append(lab);
      inp.addEventListener('change', () => { inputs.forEach(([x, l]) => l.classList.toggle('on', x.checked)); onInput(); });
    });
    return {
      node: box,
      get: () => { const v = inputs.filter(([x]) => x.checked).map(([x]) => +x.value); return multi ? (v.length ? v : null) : (v.length ? v[0] : null); },
      set: v => { const a = Array.isArray(v) ? v : [v]; inputs.forEach(([x, l]) => { x.checked = a.includes(+x.value); l.classList.toggle('on', x.checked); }); },
      lock: () => inputs.forEach(([x]) => { x.disabled = true; }),
      miss: v => { const a = Array.isArray(v) ? v : [v]; if (!multi) inputs.forEach(([x, l]) => { if (a.includes(+x.value)) { l.classList.add('wrong'); l.classList.remove('on'); x.checked = false; x.disabled = true; } }); else inputs.forEach(([x, l]) => { x.checked = false; l.classList.remove('on'); }); },
      reveal: (qq, good) => { const right = Array.isArray(qq.a) ? qq.a : [qq.a]; inputs.forEach(([x, l]) => { if (right.includes(+x.value)) l.classList.add('right'); else if (x.checked) l.classList.add('wrong'); }); }
    };
  }
  function textControl(q, onInput) {
    const row = el('div', 'numwrap'), inp = el('input');
    inp.type = 'text'; inp.autocomplete = 'off'; inp.autocapitalize = 'off'; inp.spellcheck = false;
    if (q.kind === 'number') { inp.inputMode = 'decimal'; inp.placeholder = 'Type a number'; } else inp.placeholder = 'Type your answer';
    inp.setAttribute('aria-label', q.prompt);
    row.append(inp); if (q.unit) row.append(el('span', '', q.unit));
    if (q.kind === 'text') row.style.maxWidth = '420px';
    inp.addEventListener('input', onInput);
    return { node: row, get: () => (inp.value.trim() ? inp.value.trim() : null), set: v => { inp.value = v === null || v === undefined ? '' : v; }, lock: () => { inp.disabled = true; }, miss: () => { inp.select(); }, reveal: () => {} };
  }
  function orderControl(q, onInput) {
    const node = el('div'), pool = el('div', 'pool'), picked = el('div', 'picked'), btns = new Map(), chosen = [];
    K.shuffle(q.items, me.code + q.id).forEach(t => {
      const b = el('button', 'chipbtn', t); b.type = 'button'; btns.set(t, b); pool.append(b);
      b.addEventListener('click', () => { chosen.push(t); b.disabled = true; draw(); onInput(); });
    });
    function draw() {
      picked.replaceChildren();
      if (!chosen.length) picked.append(el('span', 'hint', 'Tap the items in the right order. Tap one here to take it back.'));
      chosen.forEach(t => { const b = el('button', 'chipbtn', t); b.type = 'button'; b.addEventListener('click', () => { if (locked) return; chosen.splice(chosen.indexOf(t), 1); btns.get(t).disabled = false; draw(); onInput(); }); picked.append(b); });
    }
    let locked = false; draw();
    node.append(pool, picked);
    return {
      node, get: () => (chosen.length === q.items.length ? chosen.slice() : null),
      set: v => { chosen.length = 0; (v || []).forEach(t => { chosen.push(t); if (btns.get(t)) btns.get(t).disabled = true; }); draw(); },
      lock: () => { locked = true; btns.forEach(b => { b.disabled = true; }); },
      miss: () => { chosen.length = 0; btns.forEach(b => { b.disabled = false; }); draw(); }, reveal: () => {}
    };
  }
  function matchControl(q, onInput) {
    const node = el('div'), sels = [], rights = K.shuffle(q.pairs.map(p => p[1]), me.code + q.id);
    q.pairs.forEach((p, i) => {
      const row = el('div', 'matchrow'), sel = el('select');
      row.append(el('span', '', p[0]));
      const o0 = el('option', '', 'Choose ...'); o0.value = ''; sel.append(o0);
      rights.forEach(r => { const o = el('option', '', r); o.value = r; sel.append(o); });
      sel.setAttribute('aria-label', p[0]); sel.addEventListener('change', onInput); sels.push(sel); row.append(sel); node.append(row);
    });
    return {
      node, get: () => (sels.every(s => s.value) ? sels.map(s => s.value) : null),
      set: v => { (v || []).forEach((x, i) => { sels[i].value = x; }); }, lock: () => sels.forEach(s => { s.disabled = true; }),
      miss: () => {}, reveal: () => {}
    };
  }
  function openControl(q, onInput) {
    const node = el('div'), ta = el('textarea'); ta.rows = 5; ta.placeholder = 'Write your answer here ...'; ta.setAttribute('aria-label', q.prompt);
    const model = el('div'); let shown = false;
    ta.addEventListener('input', onInput); node.append(ta, model);
    return {
      node, get: () => (ta.value.trim().length >= 3 ? ta.value.trim() : null), set: v => { ta.value = v || ''; }, lock: () => { ta.disabled = true; }, miss: () => {}, reveal: () => {},
      modelShown: () => shown,
      showModel(st, qq, readonly, onSave) {
        shown = true; model.replaceChildren(); ta.disabled = true;
        const m = el('div', 'model'); m.append(el('b', '', 'Model answer: '), rich(qq.model)); model.append(m);
        const marks = el('div', 'marks'); marks.append(el('b', '', 'Mark your own answer. Tick each point you made:'));
        const boxes = qq.points.map((p, i) => { const lab = el('label'), cb = el('input'); cb.type = 'checkbox'; cb.checked = !!(st.self && st.self[i]); cb.disabled = readonly; lab.append(cb, el('span', '', p)); marks.append(lab); return cb; });
        model.append(marks);
        if (!readonly) { const b = el('button', 'btn primary', 'Save my marks'); b.type = 'button'; b.addEventListener('click', () => { st.self = boxes.map(c => c.checked); onSave(boxes.filter(c => c.checked).length); }); model.append(b); }
      }
    };
  }

  /* ---------- gating and moving between screens */
  function resolved(sc) {
    if (sc.type === 'ask') return (sc.questions || []).every(q => (S.ans[q.id] || {}).done);
    if (sc.type === 'revisit') return (sc.from || []).every(id => S.judged[id]);
    return true;
  }
  function stageDone(stage) {
    if (S.stagesDone[stage]) return;
    S.stagesDone[stage] = true; save(); post('progress');
  }
  function go(i) { if (i < 0) return startScreen(); show(Math.min(i, S.max)); }

  /* ---------- a screen */
  function show(i) {
    stopAudio();
    S.i = i; S.max = Math.max(S.max, i); save();
    const sc = SCREENS[i];
    chrome(sc);
    if (sc.type === 'results') return results(sc);
    const card = el('section', 'card screen'); card.id = 'screen';
    if (i === firstOf[sc.stage]) card.append(el('div', 'stagebanner', `${STAGE[sc.stage]} · ${L.minutes[sc.stage]} minutes`));
    card.append(el('h2', '', sc.title));
    const narr = (sc.narration || []).map(shownText);
    const hasAudio = !!T[sc.id] && narr.length > 0;
    const blocks = el('div', 'blocks'), revealNodes = [];
    const refresh = () => { next.disabled = !resolved(sc); gate.hidden = resolved(sc); };

    if (narr.length) {
      const caps = el('p', hasAudio ? 'caps' : 'caps plain'); const spans = narr.map((t, k) => { const s = el('span', '', t + ' '); caps.append(s); return s; });
      caps.hidden = hasAudio && !capsOn;
      if (hasAudio) card.append(voiceBar(sc, caps, spans, revealNodes)); 
      card.append(caps);
      cur = { sc, revealNodes, spans, hasAudio };
    } else cur = { sc, revealNodes, spans: [], hasAudio: false };

    (sc.blocks || []).forEach(b => blocks.append(blockNode(b)));
    blocks.querySelectorAll('[data-at]').forEach(n => { if (hasAudio && +n.dataset.at > 0) { n.hidden = true; revealNodes.push(n); } });
    card.append(blocks);

    if (sc.type === 'ask') (sc.questions || []).forEach(q => card.append(questionNode(QBY[q.id], refresh)));
    if (sc.type === 'revisit') revisitView(sc, card, refresh);

    const nav = el('div', 'nav'), gate = el('p', 'gatemsg', sc.type === 'revisit' ? 'Choose how each prediction turned out to continue.' : 'Answer every question to continue.');
    const back = el('button', 'btn ghost', '‹ Back'); back.type = 'button'; back.disabled = i === 0; back.addEventListener('click', () => go(i - 1));
    const nextStage = SCREENS[i + 1] && SCREENS[i + 1].stage !== sc.stage ? SCREENS[i + 1].stage : null;
    const last = SCREENS[i + 1] && SCREENS[i + 1].type === 'results';
    const next = el('button', 'btn primary', last ? 'See my results ›' : nextStage ? `Continue to ${STAGE[nextStage]} ›` : 'Next ›'); next.type = 'button';
    next.addEventListener('click', () => { if (!resolved(sc)) return; if (i === lastOf[sc.stage]) stageDone(sc.stage); show(i + 1); });
    nav.append(back, next, gate); card.append(nav);
    refresh();
    main.replaceChildren(card);
    scrollTo(0, 0);
    if (hasAudio) playScreen(sc);
    else revealNow();
  }

  function revisitView(sc, card, refresh) {
    (sc.from || []).forEach(id => {
      const item = QBY[id]; if (!item) return;
      const q = item.q, st = S.ans[id] || {};
      const box = el('div', 'pred'); box.append(el('b', '', q.prompt));
      box.append(el('div', '', 'You predicted: ' + (valueText(q, st.val) || '(no answer)')));
      box.append(el('div', '', 'The evidence shows: ' + q.reveal));
      let auto = null;
      if (keyed(q) && st.val !== undefined) auto = mark(q, st.val).ok;
      if (auto !== null) box.append(el('div', 'res ' + (auto ? 'yes' : 'no'), auto ? 'Your prediction was supported by the evidence.' : 'The evidence did not support your prediction this time.'));
      const j = el('div', 'judge');
      [['right', 'I was right'], ['partly', 'Partly right'], ['wrong', 'I was wrong']].forEach(([v, t]) => {
        const b = el('button', 'btn small' + (S.judged[id] === v ? ' primary' : ' ghost'), t); b.type = 'button';
        b.addEventListener('click', () => { S.judged[id] = v; save(); j.querySelectorAll('button').forEach(x => { x.className = 'btn small ghost'; }); b.className = 'btn small primary'; refresh(); });
        j.append(b);
      });
      box.append(el('div', 'hint', 'How did it turn out for you?'), j);
      card.append(box);
    });
  }

  /* ---------- narration: play, follow, reveal */
  function voiceBar(sc, caps, spans, revealNodes) {
    const bar = el('div', 'voice'), btn = el('button', 'btn small', 'Pause'); btn.type = 'button'; btn.id = 'pp';
    const track = el('div', 'track'); const fill = el('i'); track.append(fill);
    const dur = el('span', 'dur', '0:00');
    const lab = el('label', 'row'); lab.style.cssText = 'margin:0;font-weight:500;gap:6px'; const cb = el('input'); cb.type = 'checkbox'; cb.checked = capsOn; cb.style.width = 'auto';
    lab.append(cb, document.createTextNode('Read along'));
    cb.addEventListener('change', () => { capsOn = cb.checked; write(localStorage, 'slk-caps', capsOn); caps.hidden = !capsOn; });
    btn.addEventListener('click', () => { if (audio.ended || audio.currentTime === 0 && audio.paused) { audio.currentTime = 0; audio.play().catch(() => {}); } else if (audio.paused) audio.play().catch(() => {}); else audio.pause(); });
    audio.onplay = () => { btn.textContent = 'Pause'; };
    audio.onpause = () => { if (!audio.ended) btn.textContent = 'Play'; };
    audio.onended = () => { btn.textContent = 'Replay'; revealNow(); spans.forEach(s => { s.className = 'past'; }); fill.style.width = '100%'; };
    audio.ontimeupdate = () => {
      const t = audio.currentTime, starts = (T[sc.id] || {}).s || []; let idx = 0;
      for (let k = 0; k < starts.length; k++) if (t >= starts[k] - 0.05) idx = k;
      spans.forEach((s, k) => { s.className = k < idx ? 'past' : k === idx ? 'on' : ''; });
      revealUpTo(idx);
      const d = audio.duration || (T[sc.id] || {}).d || 0; fill.style.width = d ? Math.min(100, 100 * t / d) + '%' : '0';
      dur.textContent = `${mmss(Math.floor(t))} / ${mmss(Math.floor(d))}`;
    };
    const skip = el('button', 'btn small ghost', 'Show everything'); skip.type = 'button'; skip.addEventListener('click', () => { revealNow(); });
    bar.append(btn, track, dur, lab, skip);
    return bar;
  }
  function revealUpTo(idx) { if (!cur) return; cur.revealNodes.forEach(n => { if (n.hidden && +n.dataset.at <= idx) { n.hidden = false; n.classList.add('rev'); } }); }
  function revealNow() { revealUpTo(1e9); }
  function playScreen(sc) {
    audio.src = `../lessons/${CODE}/audio/${sc.id}.m4a`;
    const p = audio.play();
    if (p && p.catch) p.catch(() => { const b = $('#pp'); if (b) b.textContent = 'Play'; });
    const mine = sc.id;
    setTimeout(() => { if (cur && cur.sc.id === mine && audio.paused && audio.currentTime === 0) revealNow(); }, 4000);   // sound blocked: show everything anyway
  }
  function stopAudio() { try { audio.pause(); audio.onended = audio.ontimeupdate = audio.onplay = audio.onpause = null; } catch (e) { /* none */ } }

  /* ---------- summary, posting and results */
  function summarize() {
    const stages = {}; Object.keys(STAGE).forEach(s => { stages[s] = { n: 0, first: 0, second: 0, shown: 0, saved: 0 }; });
    const pred = { right: 0, total: 0 }, ev = { score: 0, max: 0 }, ela = { score: 0, max: 0 };
    const tagsMiss = new Set(), questions = [], written = [], missed = [];
    let answered = 0;
    QS.forEach(({ q, stage }) => {
      const a = S.ans[q.id]; if (!a || !a.done) return;
      answered++;
      if (q.mode === 'predict') {                                  // the student's own verdict wins; the automatic comparison is the fallback
        const j = S.judged[q.id]; pred.total++;
        if (j ? j === 'right' : a.ok === true) pred.right++;
        questions.push({ id: q.id, stage, title: (q.prompt || '').replace(/\*\*/g, '').slice(0, 90), result: j || (a.ok === true ? 'right' : a.ok === false ? 'wrong' : 'saved') });
        return;
      }
      if (q.mode === 'reflect') return;
      const s = stages[stage]; s.n++;
      if (q.mode === 'quiz') { ev.score += a.score; ev.max += a.max; if (a.score < a.max) { tagsMiss.add(q.tag); missed.push(q.id); } }
      else if (q.mode === 'apply') { ela.score += a.score; ela.max += a.max; }
      if (q.mode !== 'quiz') { if (a.res === 'first') s.first++; else if (a.res === 'second') s.second++; else if (a.res === 'shown') s.shown++; else s.saved++; }
      questions.push({ id: q.id, stage, title: (q.prompt || '').replace(/\*\*/g, '').slice(0, 90), result: q.mode === 'quiz' ? (a.score >= a.max ? 'right' : a.score > 0 ? 'partly' : 'wrong') : a.res });     // marks decide, so a self-marked written answer with full marks is "right"
      if (q.kind === 'open') written.push({ q: (q.prompt || '').slice(0, 160), a: String(a.val || '').slice(0, 500), m: String(q.model || '').slice(0, 300), self: `${a.score}/${a.max}` });
    });
    const pct = ev.max ? Math.round(100 * ev.score / ev.max) : 0, level = K.levelFor(pct);
    return { stages, pred, ev: Object.assign(ev, { pct }), ela, level, missed, tags: [...tagsMiss].filter(Boolean).sort(), questions, written, answered, total: QS.length, minutes: Math.round(S.secs / 6) / 10 };
  }
  async function post(type) {
    const m = summarize();
    const payload = {
      type, attempt: S.attempt, lesson: CODE, name: me.name, cls: me.cls, code: me.code, startedAt: S.startedAt,
      stage: (SCREENS[Math.max(S.i, 0)] || {}).stage || 'engage', answered: m.answered, total: m.total, minutes: m.minutes,
      predictions: m.pred, stages: m.stages, elaborate: m.ela, evaluate: m.ev, level: m.level.code, levelName: m.level.name, missed: m.tags
    };
    if (type === 'finish') { payload.questions = m.questions; payload.written = m.written; }
    const state = await K.send(CFG.service, me.code, payload);
    if (type === 'finish') { S.sent = state; save(); const n = $('#sendstate'); if (n) n.textContent = sentText(state); }
    return state;
  }
  const sentText = s => s === 'sent' ? 'Your results have been sent to your teacher.' : s === 'test' ? 'Test mode: results are not sent anywhere.' : 'Your results are saved on this device and will be sent to your teacher when you open your lessons online.';

  function results() {
    stopAudio(); cur = null;
    const m = summarize();
    const card = el('section', 'card screen');
    card.append(el('div', 'stagebanner', 'Your results'), el('h2', '', L.title));
    const lb = el('div', 'levelbox ' + m.level.code);
    const l1 = el('div'); l1.append(el('div', 'big', `${m.ev.score} / ${m.ev.max}`), el('div', 'muted', `Mastery check · ${m.ev.pct}%`));
    const l2 = el('div'); l2.append(el('div', 'lv', `${m.level.code}: ${m.level.name}`), el('div', 'muted', m.level.code === 'EE' || m.level.code === 'ME' ? 'You have shown that you can use this knowledge.' : 'Review the points below, then try the lesson again to improve.'));
    lb.append(l1, l2); card.append(lb);
    const stat = el('div', 'stat');
    const tile = (label, value) => { const d = el('div'); d.append(el('b', '', value), el('span', 'muted', label)); stat.append(d); };
    tile('Predictions supported', `${m.pred.right} of ${m.pred.total}`);
    ['explore', 'explain'].forEach(s => { const x = m.stages[s]; tile(`${STAGE[s]} checks right first time`, `${x.first} of ${x.n}`); });
    tile('Elaborate (apply it)', `${fmt(m.ela.score)} of ${m.ela.max}`);
    tile('Time', `${m.minutes} min`);
    card.append(stat);

    if (m.missed.length) {
      card.append(el('h3', '', 'What to review'));
      const ul = el('ul', 'review');
      m.missed.forEach(id => {
        const { q } = QBY[id], li = el('li'); li.append(rich(q.prompt)); li.append(document.createElement('br'));
        li.append(el('span', 'muted', 'Answer: ' + String(q.kind === 'open' ? q.model : answerText(q)).replace(/[.\s]+$/, '') + '. '));
        if (q.why) li.append(el('span', 'muted', q.why + ' '));
        if (q.review && SBY[q.review] !== undefined) { const r = el('button', 'btn small ghost', 'Review: ' + SCREENS[SBY[q.review]].title); r.type = 'button'; r.addEventListener('click', () => show(SBY[q.review])); li.append(r); }
        ul.append(li);
      });
      card.append(ul);
    } else card.append(el('p', '', 'You answered every mastery question correctly. Well done.'));
    card.append(el('h3', '', 'Key words'));
    const dl = el('ul'); L.vocab.forEach(v => { const li = el('li'); li.append(el('b', '', v.word + ': '), rich(v.meaning)); dl.append(li); }); card.append(dl);
    const sendNote = el('p', 'sendstate'); sendNote.id = 'sendstate'; card.append(sendNote);
    const nav = el('div', 'nav');
    const pr = el('button', 'btn ghost', 'Print or save my report'); pr.type = 'button'; pr.addEventListener('click', () => { buildReport(m); print(); });
    const done = el('a', 'btn primary', 'Back to my lessons ›'); done.href = '../';
    nav.append(pr, done); card.append(nav);
    main.replaceChildren(card);
    scrollTo(0, 0);
    if (!S.finished) {
      S.finished = true; S.stagesDone.evaluate = true;
      const fin = K.finishedLocal(me.code); if (!fin.includes(CODE)) { fin.push(CODE); K.write(localStorage, K.finishedKey(me.code), fin); }
      save();
    }
    $('#sendstate').textContent = S.sent ? sentText(S.sent) : 'Sending your results ...';
    if (!S.sent || S.sent === 'waiting') post('finish');
  }

  function buildReport(m) {
    const r = $('#report'); r.replaceChildren();
    r.append(el('h1', '', `${L.code} · ${L.title}`));
    r.append(el('p', '', `${me.name}${me.cls ? ' · class ' + me.cls : ''} · ${new Date().toLocaleDateString('en-KE', { day: 'numeric', month: 'long', year: 'numeric' })} · Grade 10 Business Studies`));
    r.append(el('p', '', `Mastery check: ${m.ev.score} of ${m.ev.max} (${m.ev.pct}%). Level: ${m.level.code} ${m.level.name}. Predictions supported: ${m.pred.right} of ${m.pred.total}. Time: ${m.minutes} minutes.`));
    r.append(el('h2', '', 'Mastery check, question by question'));
    const t = el('table'), h = el('tr'); ['Question', 'Your answer', 'Correct answer', 'Result'].forEach(x => h.append(el('th', '', x))); t.append(h);
    QS.filter(x => x.q.mode === 'quiz').forEach(({ q }) => {
      const a = S.ans[q.id] || {}, tr = el('tr');
      [q.prompt.replace(/\*\*/g, ''), q.kind === 'open' ? String(a.val || '') : valueText(q, a.val), q.kind === 'open' ? q.model : answerText(q), a.res === 'right' ? 'Right' : a.res === 'partial' ? 'Partly' : q.kind === 'open' ? `${a.score}/${a.max}` : 'Wrong'].forEach(x => tr.append(el('td', '', x)));
      t.append(tr);
    });
    r.append(t);
    r.append(el('h2', '', 'Key words'));
    const ul = el('ul'); L.vocab.forEach(v => ul.append(el('li', '', `${v.word}: ${v.meaning}`))); r.append(ul);
  }

  /* ---------- go */
  window.addEventListener('online', () => K.flush(CFG.service, me.code));
  if (S.finished && S.i < 0) S.i = SCREENS.length - 1;
  startScreen();
  window.__lesson = { S, SCREENS, show, summarize, TEST };      // for testing
})();
