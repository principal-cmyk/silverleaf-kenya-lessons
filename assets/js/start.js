/* Start page: sign in with a student code, then a tab for each week and the lessons in it. */
(async function () {
  'use strict';
  const { $, el, read, write, drop } = K;
  let CFG;
  try { CFG = await K.json('config.json'); } catch (e) { document.body.append(el('p', 'card', 'The lessons could not be loaded. Check your internet and reload the page.')); return; }
  const TEST = !CFG.service;
  const lessons = CFG.lessons.slice().sort((a, b) => a.term - b.term || a.week - b.week || a.code.localeCompare(b.code));
  let me = read(sessionStorage, K.WHO) || read(localStorage, K.WHO);
  let remember = !!read(localStorage, K.WHO);
  let view = { week: null };

  const ICON = {
    done: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M5 13l4.5 4.5L19 7"/></svg>',
    lock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="11" width="14" height="9" rx="2.5"/><path d="M8 11V8a4 4 0 018 0v3"/></svg>'
  };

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

  function showSignIn(text) {
    $('#signin').hidden = false; $('#mine').hidden = true; $('#who').hidden = true;
    $('#hello').textContent = 'Business Studies';
    message(text || '');
    $('#code').focus();
  }

  function lessonCard(l, state, waitFor) {
    const card = el(state === 'locked' ? 'div' : 'a', 'lesson ' + state);
    if (state !== 'locked') card.href = 'lesson/?l=' + encodeURIComponent(l.code);
    const badge = el('span', 'badge'); badge.setAttribute('aria-hidden', 'true');
    if (state === 'done') badge.innerHTML = ICON.done; else if (state === 'locked') badge.innerHTML = ICON.lock; else badge.textContent = l.code;
    const body = el('span');
    const h = el('h3', '', l.title); body.append(h);
    body.append(el('p', '', l.about || ''));
    body.append(el('p', 'hint', `${l.minutes || 40} minutes · ${l.questions || ''} questions`.replace(' ·  questions', '') + (l.audio ? '' : ' · text only for now')));
    if (state === 'locked') body.append(el('p', 'why', `Locked. Finish “${waitFor}” first.`));
    const began = (read(localStorage, 'slk-lesson:' + me.code + ':' + l.code) || {}).i > 0;
    card.append(badge, body, el('span', 'action', state === 'done' ? 'Do it again' : began ? 'Continue' : state === 'open' ? 'Start lesson' : ''));
    return card;
  }

  function show() {
    $('#signin').hidden = true; $('#mine').hidden = false; $('#who').hidden = false;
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
    all.forEach(w => {
      const fin = w.lessons.filter(l => done.has(l.code)).length;
      const state = fin === w.lessons.length ? 'done' : w.lessons.some(l => l.code === next) || fin > 0 ? 'open' : 'locked';
      const b = el('button', 'tab' + (state === 'locked' ? ' locked' : ''));
      b.type = 'button'; b.setAttribute('role', 'tab'); b.setAttribute('aria-selected', String(w.id === view.week));
      b.append(document.createTextNode(`Week ${w.week}`), el('small', '', `Term ${w.term} · ${fin} of ${w.lessons.length} done`));
      b.addEventListener('click', () => { view.week = w.id; write(localStorage, 'slk-view:' + me.code, { week: w.id }); show(); });
      tabs.append(b);
    });
    const w = all.find(x => x.id === view.week), panel = $('#panel'); panel.replaceChildren();
    w.lessons.forEach(l => panel.append(lessonCard(l, done.has(l.code) ? 'done' : l.code === next ? 'open' : 'locked', nextLesson && nextLesson.title)));
    if (!w.lessons.length) panel.append(el('p', 'hint', 'No lessons in this week yet.'));
  }

  async function sync() {
    if (TEST) return;
    K.flush(CFG.service, me.code);
    try {
      const answer = await K.call(CFG.service, { action: 'me', code: me.code }, 12000);
      if (answer && answer.ok) { Object.assign(me, { name: answer.name, cls: answer.cls, done: answer.done || [] }); keep(); show(); notice(''); }
      else if (answer && answer.error === 'unknown code') signOut('Your code was not recognised. Ask your teacher for a new one.');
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
        if (!answer || !answer.ok) { message(answer && answer.error === 'unknown code' ? 'That code is not on the class list. Check it and try again, or ask your teacher.' : 'Could not check your code. Try again.'); return; }
        me = { code, name: answer.name, cls: answer.cls, done: answer.done || [] };
      }
      remember = $('#remember').checked; keep(); message(''); show();
    } catch (e) { message('No connection. Check your internet and try again.'); }
    finally { $('#go').disabled = false; }
  });

  if (me && me.code) { show(); sync(); } else showSignIn('');
})();
