/* Start page: sign in with a student code, then a list of weeks and the lessons in them. A finished lesson opens in review mode. */
(async function () {
  'use strict';
  const { $, el, read, write, drop } = K;
  if (!$('#join') || !$('#weekTitle') || !$('#content')) { document.body.prepend(el('p', 'card', 'This page is out of date. Reload it (press Ctrl+R, or pull down on a phone) to carry on.')); return; }   // an old copy of the page was kept by the browser
  let CFG;
  try { CFG = await K.json('config.json'); } catch (e) { $('#content').append(el('p', 'card', 'The lessons could not be loaded. Check your internet and reload the page.')); return; }
  const TEST = !CFG.service;
  const lessons = CFG.lessons.slice().sort((a, b) => a.term - b.term || a.week - b.week || a.code.localeCompare(b.code));
  let me = read(sessionStorage, K.WHO) || read(localStorage, K.WHO);
  let remember = !!read(localStorage, K.WHO);
  let view = { week: null };

  const finished = () => new Set([...(me.done || []), ...K.finishedLocal(me.code)]);
  function openId(done) { const next = lessons.find(l => !done.has(l.code)); return next ? next.code : null; }
  const weekId = l => l.term + '.' + l.week;
  function weeks() {
    const out = [];
    lessons.forEach(l => { let w = out.find(x => x.id === weekId(l)); if (!w) out.push(w = { id: weekId(l), term: l.term, week: l.week, lessons: [] }); w.lessons.push(l); });
    return out;
  }
  function keep() { write(sessionStorage, K.WHO, me); if (remember) write(localStorage, K.WHO, me); else drop(localStorage, K.WHO); }
  function notice(text) { $('#notice').textContent = text; $('#notice').hidden = !text; }
  function message(text, busy) { $('#msg').textContent = text; $('#msg').className = busy ? 'busy' : ''; }
  const chev = () => { const s = el('span', '', '›'); s.setAttribute('aria-hidden', 'true'); return s; };

  /* TEST MODE ONLY (does nothing when a results service is connected): to try the review of a finished lesson without doing a whole
     lesson first, open this page with ?testdone=L001,L002 (those lessons are marked finished on this device), ?testdone=all, or
     ?testdone=none (clears them). It only changes this browser's own test data. */
  function applyTestDone() {
    if (!TEST || !me || !me.code) return;
    const raw = new URLSearchParams(location.search).get('testdone');
    if (raw === null) return;
    const want = raw.trim().toUpperCase();
    const codes = want === 'ALL' ? lessons.map(l => l.code) : want === 'NONE' || want === '' ? [] : want.split(/[\s,;]+/).filter(c => lessons.some(l => l.code === c));
    me.done = []; keep();
    K.write(localStorage, K.finishedKey(me.code), codes);
    history.replaceState(null, '', location.pathname);          // so a reload does not repeat it
  }

  function showSignIn(text) {
    $('#join').hidden = false; $('#mine').hidden = true; $('#who').hidden = true;
    $('#hello').textContent = 'Business Studies';
    message(text || '');
    $('#code').focus();
  }

  /* A lesson card: finished lessons open in review mode, the next lesson starts or continues, later lessons stay locked. */
  function lessonCard(l, state, waitFor, isNext) {
    const mine = read(localStorage, 'slk-lesson:' + me.code + ':' + l.code) || {};
    const began = mine.i > 0 && !mine.finished;                 // some of it done, not finished
    const again = state === 'done' && began;                    // finished once, and a new attempt has been started
    const card = el(state === 'locked' ? 'div' : 'a', 'lesson ' + state);
    if (state === 'done' && !again) card.href = 'lesson/?l=' + encodeURIComponent(l.code) + '&review=1';
    else if (state !== 'locked') card.href = 'lesson/?l=' + encodeURIComponent(l.code);
    const badge = el('span', 'badge'); badge.setAttribute('aria-hidden', 'true');
    if (state === 'done') badge.innerHTML = K.ICON.check; else if (state === 'locked') badge.innerHTML = K.ICON.lock; else badge.textContent = l.code;
    const status = state === 'done' ? (again ? 'Finished · new attempt started' : 'Finished') : state === 'locked' ? 'Locked' : began ? 'In progress' : isNext ? 'Up next' : '';
    const top = el('span', 'l-top'); top.append(badge, el('span', 'status', status));
    card.append(top, el('h3', '', l.title), el('p', '', l.about || ''));
    card.append(el('p', 'hint', `${l.minutes || 40} minutes · ${l.questions || ''} questions`.replace(' ·  questions', '') + (l.audio ? '' : ' · text only for now')));
    if (state === 'locked') card.append(el('p', 'why', `Locked. Finish “${waitFor}” first.`));
    else {
      const act = el('span', 'action', state === 'done' ? (again ? 'Open' : 'Review this lesson') : began ? 'Continue' : 'Start lesson');
      act.append(chev()); card.append(act);
    }
    return card;
  }

  function show() {
    applyTestDone();
    $('#join').hidden = true; $('#mine').hidden = false; $('#who').hidden = false;
    $('#whoName').textContent = `${me.name}${me.cls ? ' · ' + me.cls : ''}`;
    $('#hello').textContent = 'Hello, ' + me.name.split(' ')[0];
    const done = finished(), next = openId(done);
    $('#count').textContent = `${lessons.filter(l => done.has(l.code)).length} of ${lessons.length}`;
    $('#fill').style.width = (100 * lessons.filter(l => done.has(l.code)).length / Math.max(lessons.length, 1)) + '%';
    const all = weeks();
    const saved = (read(localStorage, 'slk-view:' + me.code) || {}).week;
    const nextLesson = lessons.find(l => l.code === next);
    if (!view.week || !all.some(w => w.id === view.week)) view.week = (all.some(w => w.id === saved) ? saved : null) || (nextLesson ? weekId(nextLesson) : all[all.length - 1].id);
    const tabs = $('#weeks'); tabs.replaceChildren();
    tabs.setAttribute('aria-orientation', window.matchMedia && matchMedia('(min-width:900px)').matches ? 'vertical' : 'horizontal');
    all.forEach((w, k) => {
      const fin = w.lessons.filter(l => done.has(l.code)).length;
      const state = fin === w.lessons.length ? 'done' : w.lessons.some(l => l.code === next) || fin > 0 ? 'open' : 'locked';
      const b = el('button', 'tab' + (state === 'locked' ? ' locked' : ''));
      b.type = 'button'; b.id = 'tab-' + w.id.replace('.', '-'); b.setAttribute('role', 'tab'); b.setAttribute('aria-selected', String(w.id === view.week));
      b.setAttribute('aria-controls', 'panel'); b.tabIndex = w.id === view.week ? 0 : -1;
      b.append(document.createTextNode(`Week ${w.week}`), el('small', '', `Term ${w.term} · ${fin} of ${w.lessons.length} done`));
      b.addEventListener('click', () => pick(w.id));
      b.addEventListener('keydown', e => {                       // arrow keys move between the weeks
        const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key];
        const to = step ? (k + step + all.length) % all.length : e.key === 'Home' ? 0 : e.key === 'End' ? all.length - 1 : null;
        if (to === null) return;
        e.preventDefault(); pick(all[to].id, true);
      });
      tabs.append(b);
    });
    const w = all.find(x => x.id === view.week), panel = $('#panel'); panel.replaceChildren();
    panel.setAttribute('aria-labelledby', 'tab-' + w.id.replace('.', '-'));
    $('#weekTitle').textContent = `Week ${w.week} · Term ${w.term}`;
    w.lessons.forEach(l => panel.append(lessonCard(l, done.has(l.code) ? 'done' : l.code === next ? 'open' : 'locked', nextLesson && nextLesson.title, l.code === next)));
    if (!w.lessons.length) panel.append(el('p', 'hint', 'No lessons in this week yet.'));
  }
  function pick(id, focus) {
    view.week = id; write(localStorage, 'slk-view:' + me.code, { week: id }); show();
    if (focus) { const t = $('#weeks [aria-selected=true]'); if (t) t.focus(); }
  }

  async function sync() {
    if (TEST) return;
    K.flush(CFG.service, me.code);
    try {
      const answer = await K.call(CFG.service, { action: 'me', code: me.code }, 12000);
      if (answer && answer.ok) { Object.assign(me, { name: answer.name, cls: answer.cls, done: answer.done || [] }); keep(); show(); notice(''); }
      else if (answer && answer.error === 'unknown code') signOut('Your code was not recognised. Ask at your school for a new code.');
    } catch (e) { notice('You are offline. Your lessons are saved on this device and your results will be sent when you are back online.'); }
  }

  function signOut(text) { me = null; drop(sessionStorage, K.WHO); drop(localStorage, K.WHO); showSignIn(text); }
  $('#out').addEventListener('click', () => signOut(''));
  $('#testnote').hidden = !TEST;

  $('#signin').addEventListener('submit', async ev => {
    ev.preventDefault();
    const code = $('#code').value.trim().toUpperCase();
    if (!/^[A-Z0-9]{6}$/.test(code)) return message('Type your code: six letters and numbers.');
    $('#go').disabled = true; message('Checking your code ...', true);
    try {
      if (TEST) { me = { code, name: 'Test student', cls: 'TEST', done: [] }; }
      else {
        const answer = await K.call(CFG.service, { action: 'me', code }, 20000);
        if (!answer || !answer.ok) { message(answer && answer.error === 'unknown code' ? 'That code is not on the class list. Check it and try again, or ask at your school for help.' : 'Could not check your code. Try again.'); return; }
        me = { code, name: answer.name, cls: answer.cls, done: answer.done || [] };
      }
      remember = $('#remember').checked; keep(); message(''); show();
    } catch (e) { message('No connection. Check your internet and try again.'); }
    finally { $('#go').disabled = false; }
  });

  if (me && me.code) { show(); sync(); } else showSignIn('');
})();
