(function () {
  'use strict';

  /* ------------------------------------------------------------------
     Delivery: Jiří sends the reservation himself from his own e-mail app.
     ------------------------------------------------------------------ */
  var TO = ['lenkova.veronika99', 'gmail.com'].join('@');
  var STORE_KEY = 'londyn-termin-v2';
  var TEST = /[?&]test\b/.test(location.search);

  var REDUCED = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  var DRUM = 'ABCDEFGHIJKLMNOPRSTUVZ0123456789';
  var HALF = 46; // ms per half of one flap fall

  var root = document.documentElement;
  var form = document.getElementById('ticket-form');
  var flights = Array.prototype.slice.call(form.querySelectorAll('.flight'));
  var radios = flights.map(function (f) { return f.querySelector('input[name="termin"]'); });
  var note = document.getElementById('note');
  var hint = document.getElementById('hint');
  var chosenDates = Array.prototype.slice.call(document.querySelectorAll('[data-chosen-date]'));
  var chosenDetails = Array.prototype.slice.call(document.querySelectorAll('[data-chosen-detail]'));
  var mailAgain = document.getElementById('mail-again');
  var mailTo = document.getElementById('mail-to');
  var copyBtn = document.getElementById('copy');
  var doneBtn = document.getElementById('sent-done');
  var changeBtns = Array.prototype.slice.call(document.querySelectorAll('.change'));
  var mailingHeading = document.querySelector('.mailing h2');
  var doneHeading = document.querySelector('.done h2');

  /* ------------------------------------------------------------------
     Split-flap engine
     ------------------------------------------------------------------ */
  function wait(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

  function part(cls) {
    var outer = document.createElement('span');
    outer.className = cls;
    var inner = document.createElement('span');
    outer.appendChild(inner);
    return { el: outer, t: inner };
  }

  function makeCell(ch) {
    var rootEl = document.createElement('span');
    rootEl.className = 'cell';
    var top = part('half top'), bot = part('half bot');
    var lt = part('leaf top'), lb = part('leaf bot');
    rootEl.appendChild(top.el); rootEl.appendChild(bot.el);
    rootEl.appendChild(lt.el); rootEl.appendChild(lb.el);
    var c = { el: rootEl, top: top, bot: bot, lt: lt, lb: lb, ch: ch, chain: Promise.resolve(), token: 0, anims: [] };
    setAll(c, ch);
    return c;
  }

  function setAll(c, ch) {
    for (var i = 0; i < c.anims.length; i++) { try { c.anims[i].cancel(); } catch (e) {} }
    c.anims = [];
    c.top.t.textContent = ch; c.bot.t.textContent = ch;
    c.lt.t.textContent = ch; c.lb.t.textContent = ch;
    c.lb.el.style.transform = '';
    c.ch = ch;
  }

  function randChar(c) {
    var ch;
    do { ch = DRUM.charAt(Math.floor(Math.random() * DRUM.length)); } while (ch === c.ch);
    return ch;
  }

  function flipOnce(c, next) {
    var prev = c.ch;
    if (prev === next) return Promise.resolve();
    if (REDUCED || typeof c.lt.el.animate !== 'function') { setAll(c, next); return Promise.resolve(); }
    c.top.t.textContent = next;
    c.lt.t.textContent = prev;
    c.lb.t.textContent = next;
    c.lb.el.style.transform = 'rotateX(90deg)';
    var fall = c.lt.el.animate(
      [{ transform: 'rotateX(0deg)' }, { transform: 'rotateX(-90deg)' }],
      { duration: HALF, easing: 'cubic-bezier(0.55, 0, 1, 0.45)', fill: 'forwards' }
    );
    c.anims.push(fall);
    return fall.finished.then(function () {
      var land = c.lb.el.animate(
        [{ transform: 'rotateX(90deg)' }, { transform: 'rotateX(0deg)' }],
        { duration: HALF * 1.25, easing: 'cubic-bezier(0.2, 0.9, 0.3, 1.25)', fill: 'forwards' }
      );
      c.anims.push(land);
      return land.finished;
    }).then(function () { setAll(c, next); }, function () { setAll(c, next); });
  }

  function settle(c, target, steps, delay) {
    var token = ++c.token;
    if (REDUCED) { c.chain = c.chain.then(function () { if (c.token === token) setAll(c, target); }); return c.chain; }
    var p = c.chain.then(function () { if (c.token === token && delay) return wait(delay); });
    for (var i = 0; i < steps; i++) {
      p = p.then(function () { if (c.token === token) return flipOnce(c, randChar(c)); });
    }
    p = p.then(function () { if (c.token === token) return flipOnce(c, target); });
    c.chain = p.catch(function () { setAll(c, target); });
    return c.chain;
  }

  function cellsOf(node) { return node._cells; }

  function build(node, initial) {
    var n = parseInt(getComputedStyle(node).getPropertyValue('--n'), 10) || node.textContent.length;
    var text = pad(node.textContent, n);
    node.textContent = '';
    node._cells = [];
    node._text = text;
    for (var i = 0; i < n; i++) {
      var c = makeCell(initial != null ? initial.charAt(i) || ' ' : text.charAt(i));
      node.appendChild(c.el);
      node._cells.push(c);
    }
    return text;
  }

  function pad(s, n) {
    s = (s || '').toUpperCase();
    while (s.length < n) s += ' ';
    return s.slice(0, n);
  }

  // opts: { base, stagger, min, max, force }
  function show(node, text, opts) {
    opts = opts || {};
    var cells = cellsOf(node);
    text = pad(text, cells.length);
    node._text = text;
    var jobs = [];
    for (var i = 0; i < cells.length; i++) {
      var ch = text.charAt(i);
      if (cells[i].ch === ch && !opts.force) continue;
      var min = opts.min == null ? 2 : opts.min, max = opts.max == null ? 5 : opts.max;
      var steps = min + Math.floor(Math.random() * (max - min + 1));
      jobs.push(settle(cells[i], ch, steps, (opts.base || 0) + i * (opts.stagger == null ? 30 : opts.stagger)));
    }
    return Promise.all(jobs);
  }

  function spin(node) {
    if (REDUCED) { show(node, '--------'); return; }
    node._spinning = true;
    cellsOf(node).forEach(function (c, i) {
      var token = ++c.token;
      function loop() {
        if (!node._spinning || c.token !== token) return;
        c.chain = c.chain.then(function () {
          if (node._spinning && c.token === token) return flipOnce(c, randChar(c));
        }).then(function () { setTimeout(loop, 30 + Math.random() * 90); });
      }
      setTimeout(loop, i * 40);
    });
  }

  function stopSpin(node) { node._spinning = false; }

  /* ------------------------------------------------------------------
     Board setup
     ------------------------------------------------------------------ */
  var dateFlaps = flights.map(function (f) { return f.querySelector('.date'); });
  var statusFlaps = flights.map(function (f) { return f.querySelector('.status'); });
  var dateTexts = dateFlaps.map(function (node) { return build(node, REDUCED ? null : '??.??-??.??'); });
  statusFlaps.forEach(function (node) { build(node); });

  var clock = document.querySelector('.clock');
  function now() {
    var d = new Date();
    return ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2);
  }
  build(clock, REDUCED ? null : '');
  show(clock, now(), { base: 200, stagger: 60, min: 2, max: 4 });
  setInterval(function () {
    if (clock._text !== now()) show(clock, now(), { min: 0, max: 0, stagger: 0 });
  }, 1000);


  /* ------------------------------------------------------------------
     State: choose -> mailing (e-mail app opened) -> done
     ------------------------------------------------------------------ */
  function setState(s) { root.setAttribute('data-state', s); }
  function state() { return root.getAttribute('data-state'); }

  function checkedIndex() {
    for (var i = 0; i < radios.length; i++) if (radios[i].checked) return i;
    return -1;
  }

  function setHint(short) {
    hint.classList.remove('is-nudged');
    hint.textContent = '';
    if (!short) { hint.textContent = 'Najprv zvoľ jeden z letov.'; return; }
    hint.appendChild(document.createTextNode('Vybraný let: '));
    var s = document.createElement('strong');
    s.textContent = short;
    hint.appendChild(s);
    hint.appendChild(document.createTextNode(' Otvorí sa ti e-mail, stačí ho odoslať.'));
  }

  function showChosen(idx) {
    chosenDates.forEach(function (n) { n.textContent = radios[idx].getAttribute('data-date'); });
    chosenDetails.forEach(function (n) { n.textContent = radios[idx].getAttribute('data-detail'); });
  }

  function lockRadios(locked) {
    radios.forEach(function (r) { r.disabled = locked && !r.checked; });
  }

  function markOn(idx) {
    flights.forEach(function (f, i) { f.classList.toggle('is-on', i === idx); });
  }

  var lastPicked = -1;

  function pick(idx, animate) {
    if (idx === lastPicked) return;
    if (lastPicked > -1) show(statusFlaps[lastPicked], '', { stagger: 25, min: 1, max: 2 });
    markOn(idx);
    lastPicked = idx;
    if (animate) show(dateFlaps[idx], dateTexts[idx], { force: true, stagger: 18, min: 1, max: 2 });
    show(statusFlaps[idx], 'NÁSTUP', { base: animate ? 120 : 0, stagger: 40, min: 3, max: 6 });
    root.setAttribute('data-picked', radios[idx].value);
    setHint(radios[idx].getAttribute('data-short'));
  }

  function clearOthers(idx) {
    flights.forEach(function (f, i) {
      if (i === idx) return;
      show(dateFlaps[i], '', { base: 80 * Math.abs(i - idx), stagger: 22, min: 1, max: 3 });
      show(statusFlaps[i], '', { min: 0, max: 1 });
    });
  }

  function restoreOthers(idx) {
    flights.forEach(function (f, i) {
      if (i === idx) return;
      show(dateFlaps[i], dateTexts[i], { base: 80 * Math.abs(i - idx), stagger: 26, min: 2, max: 4 });
    });
  }

  /* ------------------------------------------------------------------
     The reservation e-mail
     ------------------------------------------------------------------ */
  function message(idx) {
    var r = radios[idx];
    var odkaz = (note.value || '').trim();
    var subject = (TEST ? '[TEST] ' : '') + 'Londýn: rezervácia termínu ' + r.getAttribute('data-short');
    var body = 'Ahoj,\n\nvyberám si let do Londýna v termíne:\n' + r.getAttribute('data-label') + '\n' +
      (odkaz ? '\n' + odkaz + '\n' : '') + '\nJiří';
    return { subject: subject, body: body };
  }

  function mailto(idx) {
    var m = message(idx);
    return 'mailto:' + TO + '?subject=' + encodeURIComponent(m.subject) + '&body=' + encodeURIComponent(m.body);
  }

  function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(text);
    return new Promise(function (resolve, reject) {
      var ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try { document.execCommand('copy') ? resolve() : reject(); } catch (e) { reject(e); }
      document.body.removeChild(ta);
    });
  }

  /* ------------------------------------------------------------------
     Persistence
     ------------------------------------------------------------------ */
  function save(data) {
    if (TEST) return;
    try { localStorage.setItem(STORE_KEY, JSON.stringify(data)); } catch (e) {}
  }
  function load() {
    try { var raw = localStorage.getItem(STORE_KEY); return raw ? JSON.parse(raw) : null; } catch (e) { return null; }
  }
  function clearSaved() {
    try { localStorage.removeItem(STORE_KEY); } catch (e) {}
  }

  function reveal(heading) {
    heading.setAttribute('tabindex', '-1');
    try { heading.focus({ preventScroll: true }); } catch (e) { heading.focus(); }
    var r = heading.getBoundingClientRect();
    if (r.top < 0 || r.bottom > window.innerHeight) {
      heading.scrollIntoView({ behavior: REDUCED ? 'auto' : 'smooth', block: 'center' });
    }
  }

  /* ------------------------------------------------------------------
     Events
     ------------------------------------------------------------------ */
  form.addEventListener('change', function (e) {
    if (e.target && e.target.name === 'termin' && state() === 'choose') {
      pick(radios.indexOf(e.target), true);
    }
  });

  form.addEventListener('submit', function (e) {
    e.preventDefault();
    var idx = checkedIndex();
    if (idx < 0) {
      // No flight picked yet: point at the board instead of doing nothing.
      hint.textContent = 'Najprv zvoľ jeden zo štyroch letov na tabuli.';
      hint.classList.add('is-nudged');
      radios[0].focus({ preventScroll: true });
      flights[0].closest('.board').scrollIntoView({ behavior: REDUCED ? 'auto' : 'smooth', block: 'start' });
      statusFlaps.forEach(function (node, i) {
        show(node, 'VYBER', { base: i * 90, stagger: 30, min: 1, max: 2 }).then(function () {
          if (checkedIndex() !== i) show(node, '', { base: 900, stagger: 30, min: 0, max: 1 });
        });
      });
      return;
    }

    var href = mailto(idx);
    mailAgain.href = href;
    showChosen(idx);
    lockRadios(true);
    show(statusFlaps[idx], 'E-MAIL', { stagger: 45, min: 1, max: 3 });
    setState('mailing');
    // Opening the mail app is the user's own click, so it is allowed here.
    window.location.href = href;
    setTimeout(function () { reveal(mailingHeading); }, 400);
  });

  doneBtn.addEventListener('click', function () {
    var idx = checkedIndex();
    if (idx < 0) return;
    save({ value: radios[idx].value, odkaz: note.value || '', at: Date.now() });
    show(statusFlaps[idx], 'ODBAVENÉ', { stagger: 45, min: 1, max: 3 });
    clearOthers(idx);
    setState('done');
    reveal(doneHeading);
  });

  copyBtn.addEventListener('click', function () {
    var idx = checkedIndex();
    if (idx < 0) return;
    var m = message(idx);
    copyText('Komu: ' + TO + '\nPredmet: ' + m.subject + '\n\n' + m.body).then(function () {
      copyBtn.textContent = 'Skopírované, vlož ho do e-mailu';
    }, function () {
      copyBtn.textContent = 'Kopírovanie nevyšlo, prepíš termín ručne';
    });
  });

  changeBtns.forEach(function (btn) {
    btn.addEventListener('click', function () {
      var idx = checkedIndex();
      var wasDone = state() === 'done';
      clearSaved();
      lockRadios(false);
      setState('choose');
      copyBtn.textContent = 'Skopírovať text rezervácie';
      if (idx > -1) {
        setHint(radios[idx].getAttribute('data-short'));
        if (wasDone) restoreOthers(idx);
        show(statusFlaps[idx], 'NÁSTUP', { stagger: 40, min: 1, max: 3 });
        radios[idx].focus();
      }
    });
  });

  /* ------------------------------------------------------------------
     First paint: the board fills in, or restores an earlier answer.
     ------------------------------------------------------------------ */
  mailTo.textContent = TO;
  if (TEST) root.setAttribute('data-test', '');

  var saved = TEST ? null : load();
  var savedIdx = -1;
  if (saved && saved.value) {
    for (var i = 0; i < radios.length; i++) if (radios[i].value === saved.value) savedIdx = i;
  }

  if (savedIdx > -1) {
    radios[savedIdx].checked = true;
    lastPicked = savedIdx;
    markOn(savedIdx);
    root.setAttribute('data-picked', saved.value);
    note.value = saved.odkaz || '';
    showChosen(savedIdx);
    mailAgain.href = mailto(savedIdx);
    setHint(radios[savedIdx].getAttribute('data-short'));
    show(dateFlaps[savedIdx], dateTexts[savedIdx], { base: 150, stagger: 30, min: 3, max: 6 });
    show(statusFlaps[savedIdx], 'ODBAVENÉ', { base: 500, stagger: 40, min: 2, max: 4 });
    lockRadios(true);
    setState('done');
  } else {
    dateFlaps.forEach(function (node, row) {
      show(node, dateTexts[row], { base: 650 + row * 150, stagger: 28, min: 3, max: 6 });
    });
    var pre = checkedIndex(); // browsers may restore a checked radio on reload
    if (pre > -1) pick(pre, false);
  }
})();
