/* The lesson player: five stages (Engage, Explore, Explain, Elaborate, Evaluate), narration, evidence, questions and results.
   Moving about: Home, Back and Next buttons, the Left and Right arrow keys, and a list of the lesson's screens.
   A finished lesson opens in REVIEW mode: every screen can be read and every question tried again, but nothing is saved or sent and
   no new attempt starts. "Start this lesson again" is the only way to begin a fresh attempt.
   On a first run a question that the page marks (choice, multi, number, text, order, match, in a check, an "apply it" or the mastery check) gives 3 tries
   a round; the third miss sends the learner back to the explanation, and nobody goes on until the question is answered right (see RETRY below). */
(async function () {
  'use strict';
  const { $, el, read, write, rich } = K;
  const STAGE = { engage: 'Engage', explore: 'Explore', explain: 'Explain', elaborate: 'Elaborate', evaluate: 'Evaluate' };
  const MODE_LABEL = { predict: 'Your prediction', check: 'Check your understanding', apply: 'Apply it', quiz: 'Mastery check', reflect: 'Think about it' };
  const MEDIA = new Set(['figure', 'gallery', 'video', 'clip', 'link', 'book']);          // shown beside the text on a wide screen
  const REFLECT_THANKS = 'Your honest answer helps you see what to learn next.';
  /* The retry rule. tries: tries in one round. wait: seconds after the send-back before the question can be tried again. auto: ms before the player
     goes back to the explanation by itself. guided: after this many trips back the answer is shown on the card (so a wrong key can never trap anyone).
     tap: ms in which a second tap on "Check my answer" counts as the same try. */
  const RETRY = { tries: 3, wait: 10, auto: 2500, guided: 2, tap: 600 };
  const RETRY_MODES = new Set(['check', 'apply', 'quiz']), RETRY_KINDS = new Set(['choice', 'multi', 'number', 'text', 'order', 'match']);
  const main = $('#main');
  const fail = text => { main.replaceChildren(el('p', 'card', text)); };
  if (!$('#rail') || !$('#tNext') || !$('#again')) { fail('This page is out of date. Reload it (press Ctrl+R, or pull down on a phone) to carry on.'); return; }   // an old copy of the page was kept by the browser
  const params = new URLSearchParams(location.search);
  const CODE = (params.get('l') || '').toUpperCase();
  const WANT_REVIEW = params.get('review') === '1';

  const me = read(sessionStorage, K.WHO) || read(localStorage, K.WHO);
  if (!me || !me.code) { location.replace('../'); return; }
  let CFG, L, T = {};
  try { CFG = await K.json('../config.json'); } catch (e) { return fail('The lesson could not be loaded. Check your internet and reload the page.'); }
  const TEST = !CFG.service;
  const meta = CFG.lessons.find(l => l.code === CODE);
  if (!meta) return fail('This lesson was not found. Go back to your lessons and choose one.');
  const doneSet = new Set([...(me.done || []), ...K.finishedLocal(me.code)]);
  if (!TEST) {                                                // lessons open one by one (guidance for students, not security)
    const order = CFG.lessons.slice().sort((a, b) => a.term - b.term || a.week - b.week || a.code.localeCompare(b.code));
    const next = order.find(l => !doneSet.has(l.code));
    if (!doneSet.has(CODE) && (!next || next.code !== CODE)) { location.replace('../'); return; }
  }
  try { L = await K.json(`../lessons/${CODE}/lesson.json`); } catch (e) { return fail('This lesson is not ready yet. Go back to your lessons.'); }
  if (meta.audio) { try { T = await K.json(`../lessons/${CODE}/audio/timings.json`); } catch (e) { T = {}; } }
  document.title = `${L.code} ${L.title} · Silverleaf Kenya`;

  /* ---------- the lesson as a list of screens and questions */
  const SCREENS = [], QS = [];
  L.stages.forEach(st => st.screens.forEach(sc => SCREENS.push(Object.assign({}, sc, { stage: st.id }))));
  SCREENS.forEach((sc, i) => (sc.questions || []).forEach(q => QS.push({ q, sc, stage: sc.stage, i })));
  const NS = SCREENS.length;
  const QBY = Object.fromEntries(QS.map(x => [x.q.id, x]));
  const SBY = Object.fromEntries(SCREENS.map((s, i) => [s.id, i]));
  const firstOf = {}, lastOf = {};
  SCREENS.forEach((s, i) => { if (!(s.stage in firstOf)) firstOf[s.stage] = i; lastOf[s.stage] = i; });
  const screenName = sc => sc.title || (sc.type === 'results' ? 'Your results' : sc.id);

  /* ---------- saved state (answers survive a reload) */
  const KEY = `slk-lesson:${me.code}:${CODE}`;
  const fresh = () => { const now = Date.now(); return { v: 1, n: NS, i: -1, max: -1, ans: {}, judged: {}, startedAt: new Date(now).toISOString(), attempt: `${me.code}|${CODE}|${now}`, secs: 0, stagesDone: {}, finished: false, sent: '' }; };
  let S = read(localStorage, KEY);
  if (!S || S.v !== 1 || S.n !== NS) S = fresh();
  let REVIEW = false;                                          // true while a finished lesson is only being looked at again: nothing is saved or sent
  let HERE = -1;                                               // the screen on show (-1 = the start screen); a saved lesson still remembers its own S.i
  const completed = () => doneSet.has(CODE) || !!S.finished;   // finished before (on this or another device) or just now
  const save = () => { if (!REVIEW) write(localStorage, KEY, S); };
  setInterval(() => { if (!REVIEW && !document.hidden && S.i >= 0 && !S.finished) { S.secs++; if (S.secs % 15 === 0) save(); } }, 1000);
  addEventListener('pagehide', save);
  K.flush(CFG.service, me.code);

  /* ---------- audio: one player for the whole lesson */
  const audio = new Audio(); audio.preload = 'auto';
  Reader.init({ base: window.BASE || '../', audio, voiceOn: () => !!(cur && cur.hasAudio) });     // the in-page reader (articles, books, pictures); the voice keeps playing while it is open
  let capsOn = read(localStorage, 'slk-caps') !== false;
  let cur = null;                                              // what is on screen: {sc, revealNodes, spans, hasAudio}
  let gateEl = null;                                           // the "answer every question" message of the screen on show

  const fmt = n => (typeof n === 'number' ? n.toLocaleString('en-KE', { maximumFractionDigits: 2 }) : String(n));
  const shownText = item => (typeof item === 'string' ? item : item[0]);
  const announce = text => { const a = $('#announce'); a.textContent = ''; setTimeout(() => { a.textContent = text; }, 40); };
  const calm = () => window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const pos = () => HERE;                                      // the screen on show (-1 = start screen)

  /* ---------- where the learner may go
     First run: Back is always allowed (earlier screens are read-only); a screen is open only if it has been reached, and Next stays locked
     until the questions on the screen are done, so a gate can never be skipped. Review: every screen is open. */
  const locked = sc => !REVIEW && !resolved(sc);
  const reachable = j => j === -1 || REVIEW || j <= S.max;
  function goTo(j, opt) {
    if (!Number.isInteger(j) || j < -1 || j >= NS) return false;
    if (!reachable(j)) { announce('That screen opens when you finish the one before it.'); return false; }
    const i = pos();
    if (!REVIEW && j > i) for (let k = Math.max(i, 0); k < j; k++) if (!resolved(SCREENS[k])) return nudge(false);
    if (j === -1) { startScreen(opt); return true; }
    show(j, opt); return true;
  }
  function goBack() { const i = pos(); return i < 0 ? false : goTo(i - 1); }
  function goNext(fromTop) {
    const i = pos();
    if (i < 0) return startOrContinue();
    if (i >= NS - 1) return false;
    const sc = SCREENS[i];
    if (locked(sc)) return nudge(fromTop);
    if (!REVIEW && i === lastOf[sc.stage]) stageDone(sc.stage);
    show(i + 1); return true;
  }
  function startOrContinue() {
    if (REVIEW) return goTo(0);
    if (completed()) { announce('Choose "Review this lesson" or "Start this lesson again" to carry on.'); return false; }
    if (S.i >= 0 && S.max >= 0) show(S.i); else show(0);
    return true;
  }
  function nudge(fromTop) {                                    // Next is locked: say why, in words and on the page
    const sc = SCREENS[pos()];
    announce(sc && sc.type === 'revisit' ? 'Choose how each prediction turned out to continue.' : 'Answer every question to continue.');
    if (gateEl) {
      gateEl.classList.remove('nudge'); void gateEl.offsetWidth; gateEl.classList.add('nudge');
      if (fromTop) gateEl.scrollIntoView({ block: 'center', behavior: calm() ? 'auto' : 'smooth' });
    }
    return false;
  }
  function stageDone(stage) {
    if (REVIEW || S.stagesDone[stage]) return;
    S.stagesDone[stage] = true; save(); post('progress');
  }
  function enterReview(target) {                               // a finished lesson: look at it again, nothing is saved or sent
    if (!completed()) return false;
    stopAudio(); REVIEW = true; HERE = -1;
    if (typeof target === 'number') show(target); else startScreen();
    return true;
  }
  function restart() {                                         // a fresh attempt, as before
    stopAudio(); REVIEW = false; HERE = -1;
    S = fresh(); save();
    try { history.replaceState(null, '', location.pathname + '?l=' + encodeURIComponent(CODE)); } catch (e) { /* none */ }
    show(0);
  }
  function askRestart(host, back) {                            // asks first, on the page (no pop-up box)
    let box = host.querySelector('.confirm');
    if (box) { box.querySelector('button').focus(); return; }
    box = el('div', 'confirm'); box.setAttribute('role', 'group'); box.setAttribute('aria-label', 'Start this lesson again?');
    const msg = el('p', '', completed() ? 'Start this lesson again? This begins a new attempt with new answers. Your earlier results stay saved.' : 'Start this lesson again? Your answers in this attempt will be cleared.');
    msg.id = 'confirm-msg';
    const yes = el('button', 'btn primary small', 'Yes, start again'), no = el('button', 'btn ghost small', 'No, keep what I have');
    yes.type = 'button'; no.type = 'button'; yes.setAttribute('aria-describedby', 'confirm-msg');
    yes.addEventListener('click', restart);
    no.addEventListener('click', () => { box.remove(); if (back) back.focus(); });
    box.append(msg, yes, no); host.append(box); yes.focus();
  }

  /* ---------- the top bar, the screens list and the stage chips */
  const rail = $('#rail'), railItems = [];
  function railButton(j, label, n) {
    const b = el('button', 'ritem'); b.type = 'button';
    const st = el('span', 'ri-s'), sr = el('span', 'sr');
    b.append(el('span', 'ri-n', n === '' ? '' : String(n)), el('span', 'ri-t', label), st, sr);
    b.addEventListener('click', () => { goTo(j); closeRail(false); });
    railItems.push({ j, b, st, sr });
    return b;
  }
  function buildRail() {
    rail.replaceChildren(); railItems.length = 0;
    rail.append(el('p', 'rail-title', 'Lesson screens'));
    const ol = el('ol'), first = el('li'); first.append(railButton(-1, 'About this lesson', '')); ol.append(first);
    L.stages.forEach(st => {
      const li = el('li'), sub = el('ol');
      li.append(el('span', 'rstage', `${STAGE[st.id]} · ${L.minutes[st.id]} min`));
      SCREENS.forEach((sc, j) => { if (sc.stage !== st.id) return; const x = el('li'); x.append(railButton(j, screenName(sc), j + 1)); sub.append(x); });
      li.append(sub); ol.append(li);
    });
    rail.append(ol);
  }
  function keepInView(b) {                                     // scroll the list itself (not the page) so the current screen shows
    if (!rail.getClientRects().length) return;
    const r = rail.getBoundingClientRect(), x = b.getBoundingClientRect();
    if (x.top < r.top + 36) rail.scrollTop -= (r.top + 36 - x.top);
    else if (x.bottom > r.bottom - 12) rail.scrollTop += (x.bottom - r.bottom + 12);
  }
  function markRail(i) {
    let here = null;
    railItems.forEach(it => {
      const ok = reachable(it.j), now = it.j === i, passed = !now && it.j >= 0 && (REVIEW || it.j < S.max);
      it.b.classList.toggle('now', now); it.b.classList.toggle('lock', !ok);
      if (now) it.b.setAttribute('aria-current', 'step'); else it.b.removeAttribute('aria-current');
      if (ok) it.b.removeAttribute('aria-disabled'); else it.b.setAttribute('aria-disabled', 'true');
      it.st.innerHTML = !ok ? K.ICON.lock : passed ? K.ICON.check : '';
      it.sr.textContent = now ? ', you are here' : !ok ? ', opens after you finish the screen before it' : passed ? ', finished' : '';
      it.b.tabIndex = -1;
      if (now) here = it.b;
    });
    if (!here) here = railItems[0].b;
    here.tabIndex = 0; keepInView(here);
  }
  rail.addEventListener('keydown', e => {                      // Up, Down, Home and End move through the list
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return;
    const list = railItems.filter(it => !it.b.hasAttribute('aria-disabled')).map(it => it.b), at = list.indexOf(document.activeElement);
    if (at < 0) return;
    e.preventDefault();
    const to = e.key === 'Home' ? 0 : e.key === 'End' ? list.length - 1 : Math.max(0, Math.min(list.length - 1, at + (e.key === 'ArrowDown' ? 1 : -1)));
    railItems.forEach(it => { it.b.tabIndex = -1; }); list[to].tabIndex = 0; list[to].focus(); keepInView(list[to]);
  });
  const railBtn = $('#here');                                  // on a phone the list opens from the top bar
  /* On a wide screen the list stays out of the way: it slides in when the cursor touches the left edge (or the tab there) and
     slides out when the cursor leaves. A click, a tap or the keyboard "pins" it open until the learner picks a screen, presses Escape or clicks elsewhere. */
  const wide = window.matchMedia ? matchMedia('(min-width:1000px)') : { matches: false, addEventListener() {} };
  const edge = el('div', 'rail-edge'), tab = el('button', 'rail-tab');
  tab.type = 'button'; tab.setAttribute('aria-controls', 'rail'); tab.setAttribute('aria-expanded', 'false');
  tab.append(el('span', 'rt-t', 'Lesson screens')); edge.setAttribute('aria-hidden', 'true');
  rail.before(edge, tab);
  let pinned = false, wait = 0;
  const isOpen = () => rail.classList.contains('open');
  function setRail(on, focus) {
    clearTimeout(wait);
    rail.classList.toggle('open', on); railBtn.setAttribute('aria-expanded', String(on)); tab.setAttribute('aria-expanded', String(on));
    if (!on) { pinned = false; return; }
    const t = railItems.find(it => it.b.tabIndex === 0); if (t) { keepInView(t.b); if (focus) t.b.focus(); }
  }
  const openRail = on => setRail(on, true);
  function closeRail(refocus) {
    if (!isOpen()) return;
    const inside = rail.contains(document.activeElement);
    setRail(false);
    if (refocus && inside) (wide.matches ? tab : railBtn).focus();
  }
  const later = (fn, ms) => { clearTimeout(wait); wait = setTimeout(fn, ms); };
  const byMouse = e => e.pointerType === 'mouse' && wide.matches;
  [edge, tab].forEach(n => {
    n.addEventListener('pointerenter', e => { if (!byMouse(e)) return; if (isOpen()) clearTimeout(wait); else later(() => setRail(true, false), 120); });
    n.addEventListener('pointerleave', e => {
      if (!byMouse(e) || (e.relatedTarget && rail.contains(e.relatedTarget))) return;
      if (!isOpen()) clearTimeout(wait); else if (!pinned) later(() => setRail(false), 350);
    });
  });
  rail.addEventListener('pointerenter', e => { if (byMouse(e)) clearTimeout(wait); });
  rail.addEventListener('pointerleave', e => { if (byMouse(e) && isOpen() && !pinned && !(e.relatedTarget && tab.contains(e.relatedTarget))) later(() => setRail(false), 350); });
  tab.addEventListener('click', () => { if (isOpen() && pinned) closeRail(false); else { setRail(true, true); pinned = true; } });
  railBtn.addEventListener('click', () => openRail(!isOpen()));
  document.addEventListener('pointerdown', e => { if (wide.matches && isOpen() && !rail.contains(e.target) && !tab.contains(e.target)) closeRail(false); });
  const leaves = e => { if (wide.matches && isOpen() && e.relatedTarget && !rail.contains(e.relatedTarget) && e.relatedTarget !== tab) closeRail(false); };
  rail.addEventListener('focusout', leaves); tab.addEventListener('focusout', leaves);
  wide.addEventListener('change', () => closeRail(false));
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && isOpen()) { e.preventDefault(); closeRail(true); } });

  const setOff = (b, off) => b.setAttribute('aria-disabled', off ? 'true' : 'false');
  function syncNav(i) {                                        // the top bar buttons follow the same rules as the ones under the screen
    const sc = i >= 0 ? SCREENS[i] : null;
    setOff($('#tBack'), i < 0);
    setOff($('#tNext'), i < 0 ? !(REVIEW || !completed()) : !(i < NS - 1 && !locked(sc)));
  }
  $('#tBack').addEventListener('click', () => { goBack(); });
  $('#tNext').addEventListener('click', () => { goNext(true); });
  $('#again').addEventListener('click', () => askRestart($('#reviewbar .wrap'), $('#again')));

  function chrome(i) {
    const sc = i >= 0 ? SCREENS[i] : null;
    const title = `${L.code} · ${L.title}`, where = (REVIEW ? 'Review · ' : '') + (i < 0 ? 'About this lesson' : `Screen ${i + 1} of ${NS}`);
    $('#ttl').textContent = title; $('#ttl2').textContent = title;
    $('#pos').textContent = where; $('#pos2').textContent = where;
    $('#person').textContent = me.name;
    const ul = $('#stages'); ul.hidden = false; ul.replaceChildren();
    L.stages.forEach(st => {
      const now = !!sc && sc.stage === st.id;
      const li = el('li', 'chip' + (now ? ' now' : REVIEW || S.stagesDone[st.id] ? ' done' : ''));
      li.append(STAGE[st.id], el('small', '', L.minutes[st.id] + ' min'));
      if (now) li.setAttribute('aria-current', 'step');
      ul.append(li);
    });
    $('#meter').hidden = false;
    $('#meterfill').style.width = (i < 0 ? 0 : Math.round(100 * i / Math.max(NS - 1, 1))) + '%';
    $('#reviewbar').hidden = !REVIEW;
    document.body.classList.toggle('is-review', REVIEW);
    markRail(i); syncNav(i);
  }

  const button = (cls, text, label, fn) => { const b = el('button', cls, text); b.type = 'button'; if (label) b.setAttribute('aria-label', label); b.addEventListener('click', fn); return b; };
  const focusTitle = h => { h.tabIndex = -1; h.focus({ preventScroll: true }); };

  /* ---------- start screen */
  function startScreen(opt) {
    opt = opt || {};
    stopAudio(); cur = null; gateEl = null;
    HERE = -1;
    chrome(-1);
    const card = el('section', 'card screen start'); card.id = 'screen';
    const h2 = el('h2', '', L.title);
    card.append(el('div', 'stagebanner', `Lesson ${L.code} · Term ${L.term} · Week ${L.week}`), h2);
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

    if (REVIEW) {                                              // reviewing: start from the first screen, or go to the results
      const nav = el('div', 'nav');
      nav.append(button('btn ghost', 'See my results', null, () => goTo(NS - 1)), button('btn primary', 'Review from the first screen ›', 'Review from the first screen', () => goTo(0)));
      card.append(nav);
    } else if (completed()) {                                  // finished: review it (nothing new is sent) or begin a new attempt
      const choices = el('div', 'choices');
      const going = S.i >= 0 && S.max >= 0 && !S.finished;    // a new attempt was started and not finished
      if (going) {
        const c = el('div', 'choice main'); c.append(el('h3', '', 'Carry on with your new attempt'), el('p', '', 'You started this lesson again. Carry on where you stopped.'));
        c.append(button('btn primary', 'Continue where I stopped', null, () => show(S.i))); choices.append(c);
      }
      const rv = el('div', 'choice' + (going ? '' : ' main'));
      rv.append(el('h3', '', 'Review this lesson'), el('p', '', 'Review: your results are already saved. Look at every screen and try the questions again. Nothing new is sent.'));
      rv.append(button('btn ' + (going ? '' : 'primary'), 'Review this lesson ›', 'Review this lesson', () => enterReview(0)));
      const ag = el('div', 'choice'); ag.append(el('h3', '', 'Start this lesson again'), el('p', '', 'Begin a new attempt with new answers. Your results are sent again when you finish.'));
      const agb = button('btn ghost', 'Start this lesson again', null, () => askRestart(ag, agb)); ag.append(agb);
      choices.append(rv, ag); card.append(choices);
    } else {
      const nav = el('div', 'nav');
      if (S.i >= 0 && S.max >= 0) {
        const again = button('btn ghost', 'Start this lesson again', null, () => askRestart(nav, again));
        nav.append(again, button('btn primary', 'Continue where I stopped', null, () => show(S.i)));
      } else nav.append(el('span'), button('btn primary', 'Start the lesson', null, () => show(0)));
      card.append(nav);
    }
    main.replaceChildren(card);
    scrollTo(0, 0);
    if (opt.focus !== false) focusTitle(h2);
  }

  /* ---------- blocks (what the student sees) */
  function imgSrc(src) { return `../lessons/${CODE}/${src}`; }
  function figure(f) {
    const fig = el('figure', 'b-fig');
    const img = el('img'); img.src = imgSrc(f.src); img.alt = f.alt || ''; img.loading = 'lazy'; img.decoding = 'async';
    fig.append(img);
    if (f.caption || f.credit) {
      const c = el('figcaption'); if (f.caption) c.append(rich(f.caption));
      if (f.credit) {
        const cr = el('span', 'credit');
        if (f.link) { const a = el('a', '', f.credit); a.href = f.link; a.target = '_blank'; a.rel = 'noopener noreferrer'; Reader.link(a, { type: 'picture', src: img.src, alt: f.alt || '', caption: f.caption || '', credit: f.credit, url: f.link }); cr.append(a); }
        else cr.textContent = f.credit;
        c.append(cr);
      }
      fig.append(c);
    }
    return fig;
  }
  const mmss = s => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  function factFile(facts, label) {
    const d = el('details'); d.append(el('summary', '', label || 'Fact file: use this if the page will not open'));
    const ul = el('ul'); facts.forEach(f => ul.append(el('li', '', f))); d.append(ul); return d;
  }
  /* A simulation (a page of our own in assets/sims/): a card in the lesson, and the simulation opens in the reader panel with the tasks beside or above it.
     The lesson, its voice and its answers carry on exactly where they were.
     b: {sim, title, intro, tasks[], tab?, kicker?, button?, note?, tasksLabel?}   tab = the tab of the simulation that opens first (its #tabs button's data-m). */
  function simNode(b) {
    const root = window.BASE || '../', url = root + 'assets/sims/' + b.sim + '.html' + (b.tab ? '#t=' + encodeURIComponent(b.tab) : '');
    const n = el('div', 'src sim');
    const img = el('img', 'sim-thumb'); img.src = root + 'assets/sims/' + b.sim + '.jpg'; img.alt = ''; img.loading = 'lazy'; img.decoding = 'async';
    img.addEventListener('error', () => { img.remove(); n.classList.add('nopic'); });
    const body = el('div', 'sim-body');
    body.append(el('div', 'meta', b.kicker || 'Try it yourself · Simulation'), el('h3', '', b.title));
    if (b.intro) { const p = el('p', 'sim-intro'); p.append(rich(b.intro)); body.append(p); }
    const go = el('button', 'btn primary small', b.button || 'Open the simulation'); go.type = 'button';
    go.addEventListener('click', () => Reader.open({ type: 'sim', kindLabel: 'Simulation', title: b.title, url, tasks: b.tasks, tasksLabel: b.tasksLabel }, go));
    body.append(go, el('p', 'hint', b.note || 'It opens inside the lesson. Press "Back to the lesson" when you have finished.'));
    n.append(img, body);
    return n;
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
      case 'video': n = Reader.videoNode(b); break;
      case 'clip': n = Reader.clipNode(b); break;
      case 'sim': n = simNode(b); break;
      case 'link': {
        n = el('div', 'src'); n.append(el('div', 'meta', `${b.outlet} · ${b.date}`), el('h3', '', b.title));
        const a = el('a', 'btn small', 'Open the article'); a.href = b.url; a.target = '_blank'; a.rel = 'noopener noreferrer'; Reader.link(a, { type: 'article', url: b.url, title: b.title, outlet: b.outlet, date: b.date, look: b.look, facts: b.facts }); n.append(a);
        const look = el('div', 'look'); look.append(el('b', '', 'Find: '), rich(b.look)); n.append(look);
        n.append(factFile(b.facts)); break;
      }
      case 'book': {
        n = el('div', 'src book'); n.append(el('div', 'meta', /\bnotes\b/i.test(b.title || '') ? 'Notes stop' : 'Textbook stop'), el('h3', '', b.title), el('p', '', b.where));
        if (b.url) { const a = el('a', 'btn small', 'Open the book page'); a.href = b.url; a.target = '_blank'; a.rel = 'noopener noreferrer'; Reader.link(a, { type: 'book', url: b.url, title: b.title, where: b.where, look: b.look, facts: b.facts, factsLabel: 'No book with you? Use this fact file' }); n.append(a); }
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

  /* ---------- the retry rule: which questions, and where "back to the explanation" is */
  const retryOn = q => RETRY_MODES.has(q.mode) && RETRY_KINDS.has(q.kind) && keyed(q);
  function backTarget(x) {                                     // x: {q, i}. The screen that explains the answer: the question's own review link (this screen or an earlier one), else the nearest screen at or before it that has content
    const r = SBY[x.q.review];
    if (r !== undefined && r <= x.i) return r;
    for (let k = x.i; k >= 0; k--) if ((SCREENS[k].blocks || []).length) return k;
    for (let k = x.i; k >= 0; k--) if ((SCREENS[k].narration || []).length) return k;
    return x.i;
  }
  const shorten = (t, n) => { const s = String(t || '').replace(/\*\*/g, '').replace(/\s+/g, ' ').trim(); if (s.length <= n) return s; const cut = s.slice(0, n), sp = cut.lastIndexOf(' '); return (sp > n * 0.6 ? cut.slice(0, sp) : cut).replace(/[\s,;:.\-\u2013]+$/, '') + '\u2026'; };
  const plain = t => String(t === undefined || t === null ? '' : t).replace(/\*\*/g, '').replace(/[.\s]+$/, '');
  const focusFirst = node => { const f = node.querySelector('input:not([disabled]),select:not([disabled]),textarea:not([disabled]),.chipbtn:not([disabled])'); if (f) f.focus(); };
  const sentBack = id => { const a = S.ans[id]; return !!a && a.redo === true && !a.done; };            // the learner was sent back from this question and it is still waiting to be tried again
  const owing = i => (REVIEW ? null : QS.find(x => x.i !== i && retryOn(x.q) && sentBack(x.q.id) && backTarget(x) === i) || null);     // the question (if any) that sent the learner back to screen i

  /* ---------- one question
     'run' (first run): answers are saved. 'review' (finished lesson): the saved answer, the right answer and the reason are shown, the
     question may be tried again as practice, and nothing is saved or sent. */
  function questionNode(item, refresh, view) {
    const q = item.q;
    if (view === 'review') return recapNode(q);
    const wrap = el('section', 'q ' + q.mode); wrap.dataset.qid = q.id;
    liveQuestion(wrap, q, S.ans[q.id] || (S.ans[q.id] = { done: false, tries: 0 }), refresh, { persist: true });
    return wrap;
  }
  function makeControl(q, onInput) {
    switch (q.kind) {
      case 'choice': case 'multi': return choiceControl(q, q.kind === 'multi', onInput);
      case 'number': case 'text': return textControl(q, onInput);
      case 'order': return orderControl(q, onInput);
      case 'match': return matchControl(q, onInput);
      default: return openControl(q, onInput);
    }
  }
  function sayInto(fb, q, cls, label, text, readAgain) {
    fb.replaceChildren();
    const d = el('div', 'fb ' + cls); d.append(el('b', '', label + ' '));
    if (text) d.append(rich(text));
    if (readAgain && q.review && SBY[q.review] !== undefined) {
      const r = el('button', 'btn small ghost', 'Read again: ' + screenName(SCREENS[SBY[q.review]])); r.type = 'button'; r.style.marginLeft = '8px';
      r.addEventListener('click', () => goTo(SBY[q.review])); d.append(document.createElement('br'), r);
    }
    fb.append(d);
  }
  function liveQuestion(wrap, q, st, refresh, o) {             // o: {persist, practice, again, back}
    const mode = o.practice && q.mode === 'quiz' ? 'check' : q.mode;
    const rule = !!o.persist && !o.practice && retryOn(q);     // the retry rule applies: a first run, and a question the page marks
    const item = QBY[q.id], aim = rule ? backTarget(item) : -1, own = aim === item.i, aimName = rule ? screenName(SCREENS[aim]) : '';
    wrap.append(el('div', 'qn', MODE_LABEL[q.mode] || ''));
    if (o.practice) wrap.append(el('div', 'practice-tag', 'Practice: this try is not saved'));
    const prompt = el('p', 'prompt'); prompt.append(rich(q.prompt)); wrap.append(prompt);
    const fb = el('div'); fb.setAttribute('aria-live', 'polite');
    const bar = el('div', 'row'), rrow = el('div', 'row retry-row'); rrow.hidden = true;     // rrow: the buttons that belong to the "sent back" states
    const submit = el('button', 'btn primary', q.kind === 'open' ? 'Show the model answer, then mark myself' : mode === 'predict' ? 'Lock in my prediction' : mode === 'quiz' ? 'Save my answer' : mode === 'reflect' ? 'Save' : 'Check my answer');
    submit.type = 'button'; submit.disabled = true;
    let ctl;
    const onInput = () => { submit.disabled = st.done || ctl.get() === null; };
    ctl = makeControl(q, onInput);
    wrap.append(ctl.node, bar, fb, rrow); bar.append(submit);
    const say = (cls, label, text, readAgain) => sayInto(fb, q, cls, label, text, readAgain);

    function finish(res, score, max, ok) {
      Object.assign(st, { done: true, res, score, max, ok });
      if (o.persist) save();
      if (rule) { halt(); rrow.hidden = true; }
      ctl.lock(); submit.hidden = true; final(); refresh();
      if (o.practice) practiceButtons();
    }
    function final() {
      if (q.kind === 'open') { ctl.showModel(st, q, true); }
      const res = st.res;
      if (rule && st.ok === true) say('ok', st.rounds > 0 ? 'Correct. Now you have it.' : res === 'second' || st.total > 1 ? 'Correct this time.' : 'Correct.', mode === 'quiz' ? '' : q.why);     // right, under the retry rule
      else if (mode === 'predict') say('saved', 'Locked in.', 'You will test it against the evidence soon.');
      else if (mode === 'reflect') say('saved', 'Thank you.', REFLECT_THANKS);
      else if (mode === 'quiz') say('saved', 'Answer saved.', q.kind === 'open' ? `You gave yourself ${st.score} of ${st.max}.` : '');
      else if (q.kind === 'open') say('saved', `You gave yourself ${st.score} of ${st.max}.`, q.why || '');
      else if (res === 'first') say('ok', 'Correct.', q.why);
      else if (res === 'second') say('ok', 'Correct this time.', q.why);
      else say('show', 'The answer is: ' + String(answerText(q)).replace(/[.\s]+$/, '') + '.', q.why, true);
      if ((mode === 'check' || mode === 'apply') && q.kind !== 'open') ctl.reveal(q, res !== 'shown' ? true : false);
    }
    function practiceButtons() {
      bar.append(button('btn small ghost', 'Try again', null, o.again), button('btn small ghost', 'Show the saved answer', null, o.back));
    }

    /* ---- the retry rule: up to 3 tries a round. The third miss does not finish the question: the learner goes back to the explanation, and the
       question comes back (after a short wait) until it is answered right. All of it is kept in st (tries, total, rounds, redo, redoAt, t1, wrong),
       so a reload, or a trip to another screen, loses nothing. */
    let phase = 'ask', tick = 0, auto = 0, tapped = 0, lastTry = '';     // phase: 'ask' | 'sending' (the third-try message) | 'redo' (sent back: wait, then try again). tapped, lastTry: when and what the last try was
    const left = () => RETRY.tries - (st.tries || 0);
    const guided = () => (st.rounds || 0) >= RETRY.guided;      // the safety net: from the third round the answer is on the card, and there is no limit
    const secs = () => Math.max(0, Math.min(RETRY.wait, Math.ceil(((st.redoAt || 0) + RETRY.wait * 1000 - Date.now()) / 1000)));
    const HOW = { choice: 'Choose it to carry on.', multi: 'Tick them to carry on.', number: 'Type it to carry on.', text: 'Type it to carry on.', order: 'Put the items in that order to carry on.', match: 'Match them like that to carry on.' };
    const halt = () => { clearInterval(tick); clearTimeout(auto); };
    const guide = lead => { say('show', lead + 'The answer is: ' + plain(answerText(q)) + '.', [q.why, HOW[q.kind]].filter(Boolean).join(' ')); ctl.reveal(q, true); };
    const missNote = () => {                                   // after a miss: how many tries are left (and the hint, except in the mastery check)
      if (guided()) return guide('Not quite. ');
      say('hint', 'Not quite.', 'Try again. You have ' + left() + (left() === 1 ? ' try' : ' tries') + ' left.' + (mode !== 'quiz' && q.hint ? ' Hint: ' + q.hint : ''));
    };
    function attempt(v, m) {                                   // one try
      const n = (st.tries || 0) + 1;
      if (!st.t1 && !st.total && !st.tries) st.t1 = { score: m.score, max: m.max, ok: m.ok, val: v };     // the very first try ever: in the mastery check it alone sets the score
      st.total = (st.total || st.tries || 0) + 1; st.tries = n;
      if (m.ok) return won(n, m);
      st.wrong = (st.wrong || []).concat([v]);
      ctl.miss(v);
      if (!guided() && n >= RETRY.tries) return sendBack();
      missNote(); save(); onInput();
      if (document.activeElement === submit) focusFirst(ctl.node);
    }
    function won(n, m) {                                       // the right answer, and how it is recorded (the words and the fields are the old ones)
      const t = st.t1 || m;
      if (mode === 'quiz') return finish(t.ok ? 'right' : t.score > 0 ? 'partial' : 'wrong', t.score, t.max, true);      // the first try sets the score
      if ((st.rounds || 0) > 0) return finish('shown', 0, 1, true);                                                      // right, but only after the explanation again
      return finish(n === 1 ? 'first' : 'second', n === 1 ? 1 : 0.5, 1, true);
    }
    function sendBack() {                                      // the third miss: the question is not finished; back to the explanation, then the question again
      Object.assign(st, { redo: true, redoAt: Date.now(), rounds: (st.rounds || 0) + 1 });
      save(); phase = 'sending'; draw();
    }
    function goThere() {                                       // to the explanation: another screen, or up to the top of this one
      clearTimeout(auto); phase = 'redo';
      if (own) {
        draw(); scrollTo({ top: 0, behavior: calm() ? 'auto' : 'smooth' });
        const h = $('#screen h2'); if (h) focusTitle(h);
      } else if (!goTo(aim, { voice: true })) draw();
    }
    function reopen() {                                        // "Try the question again": a new round
      if (!st.redo || secs() > 0) return;
      Object.assign(st, { redo: false, tries: 0, wrong: [] }); save();
      phase = 'ask'; ctl.reset(); draw();
      if (guided()) guide(''); else say('saved', 'You have ' + RETRY.tries + ' tries.', '');
      onInput(); focusFirst(ctl.node);
    }
    function draw() {                                          // the card in the state it is in: asking, or sent back
      halt();
      const sent = !!st.redo && !st.done;
      ctl.node.hidden = sent; bar.hidden = sent; rrow.replaceChildren(); rrow.hidden = !sent;
      if (!sent) return;
      if (phase === 'sending') {                               // the third try has just been missed: say so, then go back by itself
        say('show', 'That was your third try.', `Let's go back to "${aimName}" and look at it again. Then you can try this question again.`);
        const go = button('btn primary small', 'Go there now', null, goThere); rrow.append(go); go.focus();
        auto = setTimeout(() => { if (phase === 'sending' && st.redo && !st.done && wrap.isConnected && HERE === item.i) goThere(); }, RETRY.auto);
        return;
      }
      say('show', 'Read or listen to ' + (own ? 'the explanation above' : `"${aimName}"`) + ' again.', 'Then try the question again.');
      const go = button('btn primary', 'Try the question again', null, reopen), note = el('span', 'retry-count');
      note.setAttribute('aria-hidden', 'true'); rrow.append(go, note);                 // the count is for the eyes; a screen reader is told once, when the wait is over
      if (!own) rrow.append(button('btn small ghost', 'Read again: ' + aimName, null, () => goTo(aim)));
      const waited = secs() > 0;
      const paint = () => {
        const s = secs(); go.disabled = s > 0;
        if (s > 0) { note.textContent = 'You can try again in ' + s + ' s'; return; }
        clearInterval(tick);
        if (waited) { note.textContent = 'You can try again now'; announce('You can try again now'); }
      };
      paint(); if (waited) tick = setInterval(() => { if (!wrap.isConnected) clearInterval(tick); else paint(); }, 250);
    }

    submit.addEventListener('click', () => {
      const v = ctl.get(); if (v === null || st.done) return;
      if (rule && (st.redo || (Date.now() - tapped < RETRY.tap && JSON.stringify(v) === lastTry))) return;       // sent back: nothing to check. The same answer twice in a moment is a double tap: one try.
      st.val = v;
      if (q.kind === 'open') {
        if (!ctl.modelShown()) { ctl.showModel(st, q, false, (score) => finish('saved', score, q.marks || 1, null), o.practice ? 'Done' : 'Save my marks'); submit.hidden = true; if (o.persist) save(); return; }
        return;
      }
      const m = mark(q, v);
      if (mode === 'predict') return finish('saved', 0, 0, keyed(q) ? m.ok : null);
      if (mode === 'reflect') return finish('saved', 0, 0, null);
      if (rule) { tapped = Date.now(); lastTry = JSON.stringify(v); return attempt(v, m); }
      if (mode === 'quiz') return finish(m.ok ? 'right' : m.score > 0 ? 'partial' : 'wrong', m.score, m.max, m.ok);
      st.tries++;
      if (m.ok) return finish(st.tries === 1 ? 'first' : 'second', st.tries === 1 ? 1 : 0.5, 1, true);
      if (st.tries === 1 && q.hint) { say('hint', 'Not quite.', 'Hint: ' + q.hint + ' Try again.'); ctl.miss(v); if (o.persist) save(); onInput(); return; }
      finish('shown', 0, 1, false);
    });

    if (st.done) { ctl.set(st.val); ctl.lock(); submit.hidden = true; final(); }
    else if (rule && st.redo) { phase = 'redo'; draw(); }       // sent back before a reload (or before the learner went to another screen)
    else if (rule && (guided() || st.tries > 0)) { ctl.strike(st.wrong); if (st.tries > 0) missNote(); else guide(''); onInput(); }       // in the middle of a round: the struck-out options come back
    else if (st.val !== undefined && st.tries === 0 && q.kind === 'open') { ctl.set(st.val); onInput(); }
    else if (!rule && st.tries === 1 && q.hint) { say('hint', 'Not quite.', 'Hint: ' + q.hint + ' Try again.'); onInput(); }
  }
  function recapNode(q) {                                      // review: the saved answer, the right answer and why, and a way to try again
    const wrap = el('section', 'q recap ' + q.mode);
    const canTry = q.mode !== 'predict' && q.mode !== 'reflect';
    const showSaved = () => { wrap.replaceChildren(); recap(wrap, q, canTry ? tryAgain : null); };
    const tryAgain = () => {
      wrap.replaceChildren();
      liveQuestion(wrap, q, { done: false, tries: 0 }, () => {}, {
        persist: false, practice: true, again: tryAgain,
        back: () => { showSaved(); const t = wrap.querySelector('.rq-actions button'); if (t) t.focus(); }
      });
      const first = wrap.querySelector('input:not([disabled]),textarea,select,.chipbtn'); if (first) first.focus();
    };
    showSaved();
    return wrap;
  }
  function recap(wrap, q, tryFn) {
    const saved = S.finished ? S.ans[q.id] : null;             // only this device's finished attempt has saved answers
    const st = saved && saved.done ? saved : null;
    const val = !st ? undefined : q.mode === 'quiz' && st.t1 && st.t1.val !== undefined ? st.t1.val : st.val, has = val !== undefined;      // the mastery check counts the first try, so that is the answer shown
    wrap.append(el('div', 'qn', MODE_LABEL[q.mode] || ''));
    const prompt = el('p', 'prompt'); prompt.append(rich(q.prompt)); wrap.append(prompt);
    const ctl = makeControl(q, () => {});
    if (has) ctl.set(val);
    ctl.lock();
    if (q.kind === 'open' && !has) ctl.node.querySelector('textarea').hidden = true;
    if (has || q.kind === 'choice' || q.kind === 'multi' || q.kind === 'open') wrap.append(ctl.node);
    const fb = el('div'); fb.setAttribute('aria-live', 'polite'); wrap.append(fb);
    if (q.mode === 'reflect') sayInto(fb, q, 'saved', st ? 'Thank you.' : 'No saved answer.', st ? REFLECT_THANKS : 'Your answer to this question is not on this device.');
    else if (q.mode === 'predict') {
      sayInto(fb, q, 'saved', 'What the evidence shows:', q.reveal || '');
      if (has && keyed(q)) { const ok = mark(q, st.val).ok; fb.firstChild.append(el('div', 'hint', ok ? 'Your prediction was supported by the evidence.' : 'The evidence did not support your prediction this time.')); }
      if (q.kind !== 'open') ctl.reveal(q, true);
    } else if (q.kind === 'open') {
      ctl.showModel(st || {}, q, true);
      sayInto(fb, q, 'saved', st ? `You gave yourself ${st.score} of ${st.max}.` : 'This is the model answer.', q.why || '');
    } else {
      const good = !!st && (st.res === 'first' || st.res === 'second' || st.res === 'right');
      if (good) sayInto(fb, q, 'ok', st.res === 'second' ? 'Correct this time.' : 'Correct.', q.why);
      else sayInto(fb, q, 'show', (st && st.res === 'shown' && st.ok === true ? 'You needed the explanation again for this one. ' : '') + (st && st.res === 'partial' ? `You scored ${st.score} of ${st.max}. ` : '') + 'The answer is: ' + String(answerText(q)).replace(/[.\s]+$/, '') + '.', q.why, true);
      ctl.reveal(q, good);
    }
    if (tryFn) { const act = el('div', 'rq-actions'); act.append(button('btn small ghost', 'Try this question again', null, tryFn)); wrap.append(act); }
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
      reveal: (qq, good) => { const right = Array.isArray(qq.a) ? qq.a : [qq.a]; inputs.forEach(([x, l]) => { if (right.includes(+x.value)) l.classList.add('right'); else if (x.checked) l.classList.add('wrong'); }); },
      reset: () => inputs.forEach(([x, l]) => { x.checked = false; x.disabled = false; l.classList.remove('on', 'wrong', 'right'); }),                                       // a new round: every option free and unselected
      strike: list => { if (!multi) (list || []).forEach(v => inputs.forEach(([x, l]) => { if (+x.value === v) { l.classList.add('wrong'); l.classList.remove('on'); x.checked = false; x.disabled = true; } })); }     // the wrong options of this round, after a reload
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
    return { node: row, get: () => (inp.value.trim() ? inp.value.trim() : null), set: v => { inp.value = v === null || v === undefined ? '' : v; }, lock: () => { inp.disabled = true; }, miss: () => { inp.select(); }, reveal: () => {}, reset: () => { inp.value = ''; inp.disabled = false; }, strike: () => {} };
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
      miss: () => { chosen.length = 0; btns.forEach(b => { b.disabled = false; }); draw(); }, reveal: () => {},
      reset: () => { chosen.length = 0; btns.forEach(b => { b.disabled = false; }); draw(); }, strike: () => {}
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
      miss: () => {}, reveal: () => {}, reset: () => sels.forEach(s => { s.value = ''; s.disabled = false; }), strike: () => {}
    };
  }
  function openControl(q, onInput) {
    const node = el('div'), ta = el('textarea'); ta.rows = 5; ta.placeholder = 'Write your answer here ...'; ta.setAttribute('aria-label', q.prompt);
    const model = el('div'); let shown = false;
    ta.addEventListener('input', onInput); node.append(ta, model);
    return {
      node, get: () => (ta.value.trim().length >= 3 ? ta.value.trim() : null), set: v => { ta.value = v || ''; }, lock: () => { ta.disabled = true; }, miss: () => {}, reveal: () => {},
      modelShown: () => shown,
      showModel(st, qq, readonly, onSave, saveLabel) {
        shown = true; model.replaceChildren(); ta.disabled = true;
        const m = el('div', 'model'); m.append(el('b', '', 'Model answer: '), rich(qq.model)); model.append(m);
        const marks = el('div', 'marks'); marks.append(el('b', '', 'Mark your own answer. Tick each point you made:'));
        const boxes = qq.points.map((p, i) => { const lab = el('label'), cb = el('input'); cb.type = 'checkbox'; cb.checked = !!(st.self && st.self[i]); cb.disabled = readonly; lab.append(cb, el('span', '', p)); marks.append(lab); return cb; });
        model.append(marks);
        if (!readonly) { const b = el('button', 'btn primary', saveLabel || 'Save my marks'); b.type = 'button'; b.addEventListener('click', () => { st.self = boxes.map(c => c.checked); onSave(boxes.filter(c => c.checked).length); }); model.append(b); }
      }
    };
  }

  /* ---------- gating */
  function resolved(sc) {
    if (sc.type === 'ask') return (sc.questions || []).every(q => (S.ans[q.id] || {}).done);
    if (sc.type === 'revisit') return (sc.from || []).every(id => S.judged[id]);
    return true;
  }

  /* ---------- a screen */
  function backBanner(x, hasAudio) {                           // under the heading of the screen a missed question sent the learner back to: what happened, and the way back to the question
    const b = el('section', 'retry-banner'); b.setAttribute('role', 'region'); b.setAttribute('aria-label', 'A question is waiting for you');
    b.append(el('p', '', `You are here again because of a question you missed: "${shorten(x.q.prompt, 90)}". Read this part again${hasAudio ? ', or press Play to hear it' : ''}. When you are ready, go back to your question.`));
    b.append(button('btn primary small', 'Back to my question', null, () => goTo(x.i, { toQuestion: x.q.id })));
    return b;
  }
  function show(i, opt) {                                      // opt: {focus: false (leave the focus), voice: true (start the voice on a screen read before), toQuestion: the id of a question to scroll to}
    opt = opt || {};
    stopAudio();
    const prevMax = S.max;
    HERE = i;
    if (!REVIEW) { S.i = i; S.max = Math.max(S.max, i); save(); }
    const sc = SCREENS[i];
    chrome(i);
    if (sc.type === 'results') return results(sc);
    const replay = REVIEW || i < prevMax || (i === prevMax && resolved(sc));      // read before: the voice does not start by itself
    const card = el('section', 'card screen'); card.id = 'screen'; card.dataset.type = sc.type;
    if (i === firstOf[sc.stage]) card.append(el('div', 'stagebanner', `${STAGE[sc.stage]} · ${L.minutes[sc.stage]} minutes`));
    const h2 = el('h2', '', sc.title); card.append(h2);
    const narr = (sc.narration || []).map(shownText);
    const hasAudio = !!T[sc.id] && narr.length > 0, autoplay = hasAudio && !replay;
    const owed = owing(i);                                     // a missed question sent the learner here: say so, and offer the way back (worked out from the saved state, so it also shows after a reload)
    if (owed) card.append(backBanner(owed, hasAudio));
    const grid = el('div', 'screen-grid blocks'), revealNodes = [];
    let rows = 0, aside = null;
    const put = n => { grid.append(n); rows++; return n; };

    const nav = el('div', 'nav'), gate = el('p', 'gatemsg', sc.type === 'revisit' ? 'Choose how each prediction turned out to continue.' : 'Answer every question to continue.');
    const nextStage = SCREENS[i + 1] && SCREENS[i + 1].stage !== sc.stage ? SCREENS[i + 1].stage : null;
    const last = SCREENS[i + 1] && SCREENS[i + 1].type === 'results';
    const back = button('btn ghost', '‹ Back', 'Back to the previous screen', () => goBack());
    const next = button('btn primary', last ? 'See my results ›' : nextStage ? `Continue to ${STAGE[nextStage]} ›` : 'Next ›', last ? 'See my results' : nextStage ? `Continue to ${STAGE[nextStage]}` : 'Next screen', () => goNext());
    const refresh = () => { const lock = locked(sc); next.disabled = lock; gate.hidden = !lock; syncNav(i); };

    if (narr.length) {
      const caps = el('p', hasAudio ? 'caps' : 'caps plain'); const spans = narr.map(t => { const s = el('span', '', t + ' '); caps.append(s); return s; });
      caps.hidden = hasAudio && !capsOn;
      if (hasAudio) { if (!autoplay) caps.classList.add('still'); put(voiceBar(sc, caps, spans, revealNodes)); }
      put(caps);
      cur = { sc, revealNodes, spans, hasAudio };
    } else cur = { sc, revealNodes, spans: [], hasAudio: false };

    (sc.blocks || []).forEach(b => {
      const n = blockNode(b);
      if (MEDIA.has(b.kind)) {                                 // pictures, videos and sources go together, beside the text on a wide screen
        if (!aside) { aside = el('div', 'col-aside'); aside.setAttribute('role', 'group'); aside.setAttribute('aria-label', 'Pictures and sources'); grid.append(aside); }
        aside.append(n);
      } else put(n);
    });
    grid.querySelectorAll('[data-at]').forEach(n => { if (autoplay && +n.dataset.at > 0) { n.hidden = true; revealNodes.push(n); } });

    if (sc.type === 'ask') (sc.questions || []).forEach(q => put(questionNode(QBY[q.id], refresh, REVIEW ? 'review' : 'run')));
    if (sc.type === 'revisit') revisitView(sc, put, refresh, REVIEW || i < S.max);
    if (aside && rows) {                                       // two columns on a wide screen: the text column keeps its rows, the pictures span them
      grid.classList.add('has-aside');
      grid.style.gridTemplateRows = Array(rows - 1).fill('auto').concat('minmax(0,1fr)').join(' ');
      aside.style.gridRow = `1 / span ${rows}`;
    }
    card.append(grid);

    nav.append(back, next, gate); card.append(nav);
    const tip = el('p', 'hint keytip'); tip.append('Tip: press the ', el('kbd', '', '←'), ' and ', el('kbd', '', '→'), ' arrow keys to go back and forward.'); card.append(tip);
    gateEl = gate;
    refresh();
    main.replaceChildren(card);
    scrollTo(0, 0);
    if (opt.focus !== false) focusTitle(h2);
    if (opt.toQuestion) { const w = card.querySelector(`[data-qid="${opt.toQuestion}"]`); if (w) w.scrollIntoView({ block: 'center', behavior: calm() ? 'auto' : 'smooth' }); }     // back to the question that was missed
    if (autoplay) playScreen(sc, true); else { if (hasAudio) playScreen(sc, !!opt.voice); revealNow(); }
  }

  function revisitView(sc, put, refresh, readOnly) {
    (sc.from || []).forEach(id => {
      const item = QBY[id]; if (!item) return;
      const q = item.q, st = (REVIEW && !S.finished ? null : S.ans[id]) || {};
      const box = el('div', 'pred'); box.append(el('b', '', q.prompt));
      box.append(el('div', '', 'You predicted: ' + (valueText(q, st.val) || (REVIEW ? '(no saved answer on this device)' : '(no answer)'))));
      box.append(el('div', '', 'The evidence shows: ' + q.reveal));
      let auto = null;
      if (keyed(q) && st.val !== undefined) auto = mark(q, st.val).ok;
      if (auto !== null) box.append(el('div', 'res ' + (auto ? 'yes' : 'no'), auto ? 'Your prediction was supported by the evidence.' : 'The evidence did not support your prediction this time.'));
      if (readOnly) {                                          // an earlier screen, or a review: what was chosen is shown, not changed
        const said = { right: 'I was right', partly: 'Partly right', wrong: 'I was wrong' }[(REVIEW && !S.finished) ? '' : S.judged[id]];
        if (said) box.append(el('div', 'hint', 'How it turned out for you: ' + said));
      } else {
        const j = el('div', 'judge');
        [['right', 'I was right'], ['partly', 'Partly right'], ['wrong', 'I was wrong']].forEach(([v, t]) => {
          const b = el('button', 'btn small' + (S.judged[id] === v ? ' primary' : ' ghost'), t); b.type = 'button';
          b.addEventListener('click', () => { S.judged[id] = v; save(); j.querySelectorAll('button').forEach(x => { x.className = 'btn small ghost'; }); b.className = 'btn small primary'; refresh(); });
          j.append(b);
        });
        box.append(el('div', 'hint', 'How did it turn out for you?'), j);
      }
      put(box);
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
    audio.onplay = () => { btn.textContent = 'Pause'; caps.classList.remove('still'); };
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
  /* The voice starts by itself only when a screen is reached for the first time. On a screen read before (Back, the screens list, review)
     the player is only made ready: the learner presses Play, and moving to another screen always stops the sound first. */
  function playScreen(sc, autoplay) {
    audio.preload = autoplay ? 'auto' : 'none';
    audio.src = `../lessons/${CODE}/audio/${sc.id}.m4a`;
    if (!autoplay) { const b = $('#pp'); if (b) b.textContent = 'Play'; return; }
    const mine = sc.id;
    const p = audio.play();
    if (p && p.catch) p.catch(err => { if (err && err.name === 'AbortError') return; if (cur && cur.sc.id === mine) { const b = $('#pp'); if (b) b.textContent = 'Play'; } });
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
    if (REVIEW) return 'review';                                   // a review never sends anything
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
  const sentText = s => s === 'sent' ? 'Your results have been sent and saved.' : s === 'test' ? 'Test mode: results are not sent anywhere.' : 'Your results are saved on this device and will be sent when you open your lessons online.';

  function results() {
    stopAudio(); cur = null; gateEl = null;
    const m = summarize();
    const noDetail = REVIEW && !(S.finished && m.answered > 0);    // finished on another device: the details of the answers are not here
    const card = el('section', 'card screen'); card.id = 'screen';
    const h2 = el('h2', '', L.title);
    card.append(el('div', 'stagebanner', 'Your results'), h2);
    if (noDetail) card.append(el('p', '', 'Your results for this lesson are already saved. The details of your answers are not on this device.'));
    else {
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
          if (q.review && SBY[q.review] !== undefined) { const r = el('button', 'btn small ghost', 'Read again: ' + screenName(SCREENS[SBY[q.review]])); r.type = 'button'; r.addEventListener('click', () => goTo(SBY[q.review])); li.append(r); }
          ul.append(li);
        });
        card.append(ul);
      } else card.append(el('p', '', 'You answered every mastery question correctly. Well done.'));
    }
    card.append(el('h3', '', 'Key words'));
    const dl = el('ul'); L.vocab.forEach(v => { const li = el('li'); li.append(el('b', '', v.word + ': '), rich(v.meaning)); dl.append(li); }); card.append(dl);
    const sendNote = el('p', 'sendstate'); sendNote.id = 'sendstate'; card.append(sendNote);
    const nav = el('div', 'nav');
    const done = el('a', 'btn primary', 'Back to my lessons ›'); done.href = '../'; done.setAttribute('aria-label', 'Back to my lessons');
    if (noDetail) nav.append(el('span'), done);
    else nav.append(button('btn ghost', 'Print or save my report', null, () => { buildReport(m); print(); }), done);
    card.append(nav);
    main.replaceChildren(card);
    scrollTo(0, 0);
    if (REVIEW) { sendNote.textContent = S.sent ? sentText(S.sent) : ''; focusTitle(h2); return; }   // review: nothing is changed or sent
    if (!S.finished) {
      S.finished = true; S.stagesDone.evaluate = true;
      const fin = K.finishedLocal(me.code); if (!fin.includes(CODE)) { fin.push(CODE); K.write(localStorage, K.finishedKey(me.code), fin); }
      save();
    }
    sendNote.textContent = S.sent ? sentText(S.sent) : 'Sending your results ...';
    if (!S.sent || S.sent === 'waiting') post('finish');
    focusTitle(h2);
  }

  function buildReport(m) {
    const r = $('#report'); r.replaceChildren();
    r.append(el('h1', '', `${L.code} · ${L.title}`));
    r.append(el('p', '', `${me.name}${me.cls ? ' · class ' + me.cls : ''} · ${new Date().toLocaleDateString('en-KE', { day: 'numeric', month: 'long', year: 'numeric' })} · Grade 10 Business Studies`));
    r.append(el('p', '', `Mastery check: ${m.ev.score} of ${m.ev.max} (${m.ev.pct}%). Level: ${m.level.code} ${m.level.name}. Predictions supported: ${m.pred.right} of ${m.pred.total}. Time: ${m.minutes} minutes.`));
    r.append(el('h2', '', 'Mastery check, question by question'));
    const t = el('table'), h = el('tr'); ['Question', 'Your first answer', 'Correct answer', 'Result'].forEach(x => h.append(el('th', '', x))); t.append(h);     // the result is for the first try, so the first answer is the one shown
    QS.filter(x => x.q.mode === 'quiz').forEach(({ q }) => {
      const a = S.ans[q.id] || {}, tr = el('tr'), first = a.t1 && a.t1.val !== undefined ? a.t1.val : a.val;
      [q.prompt.replace(/\*\*/g, ''), q.kind === 'open' ? String(a.val || '') : valueText(q, first), q.kind === 'open' ? q.model : answerText(q), a.res === 'right' ? 'Right' : a.res === 'partial' ? 'Partly' : q.kind === 'open' ? `${a.score}/${a.max}` : 'Wrong'].forEach(x => tr.append(el('td', '', x)));
      t.append(tr);
    });
    r.append(t);
    r.append(el('h2', '', 'Key words'));
    const ul = el('ul'); L.vocab.forEach(v => ul.append(el('li', '', `${v.word}: ${v.meaning}`))); r.append(ul);
  }

  /* ---------- the Left and Right arrow keys: Back and Next, but never while the learner is typing or using a control that needs the arrows */
  const TYPES_WITH_ARROWS = new Set(['text', 'search', 'tel', 'url', 'email', 'password', 'number', 'date', 'datetime-local', 'month', 'time', 'week', 'color', 'range', 'radio']);
  function needsArrows(t) {
    if (!t || t === document.body || t === document.documentElement) return false;
    if (t.isContentEditable) return true;
    if (t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.tagName === 'VIDEO') return true;        // a video's own arrow keys skip back and forward: they must not turn the page
    if (t.tagName === 'INPUT') return TYPES_WITH_ARROWS.has(String(t.type || 'text').toLowerCase());
    if (t.closest && t.closest('[role=slider],[role=spinbutton],[role=listbox],[role=combobox],[role=radiogroup],[role=radio],[role=tablist],[role=tab],[role=menu],[role=menuitem],[role=tree],[role=grid],[role=textbox],[role=searchbox],[role=scrollbar]')) return true;
    if (t.scrollWidth > t.clientWidth + 2 && /auto|scroll/.test(getComputedStyle(t).overflowX)) return true;     // a wide table that the arrows scroll
    return false;
  }
  addEventListener('keydown', e => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    if (e.defaultPrevented || e.repeat || e.isComposing || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    if (Reader.isOpen() || document.querySelector('.src.video.theatre')) return;      // the reader panel or the larger video view is open: the lesson behind it stays where it is
    if (needsArrows(e.target)) return;
    e.preventDefault();
    if (e.key === 'ArrowRight') goNext(); else goBack();
  });

  /* ---------- go */
  window.addEventListener('online', () => K.flush(CFG.service, me.code));
  if (S.finished && S.i < 0) S.i = SCREENS.length - 1;
  buildRail();
  if (WANT_REVIEW && completed()) REVIEW = true;
  startScreen({ focus: false });
  /* For testing: S (the saved state, always the current one), SCREENS, show(i) (shows screen i with no gate checks, as before), summarize(), TEST.
     Added: go(i) (the gated move the buttons and keys use), next(), back(), review (true while reviewing), enterReview(i), restart(). */
  window.__lesson = { get S() { return S; }, SCREENS, show, summarize, TEST, go: goTo, next: goNext, back: goBack, get review() { return REVIEW; }, enterReview, restart };
})();
