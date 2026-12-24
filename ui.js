'use strict';
/* Общие помощники: DOM, хранение настроек, языки, звук, иконки. */

/* ---------- DOM ---------- */
function h(tag, props) {
  var el = document.createElement(tag);
  if (props) {
    Object.keys(props).forEach(function (k) {
      var v = props[k];
      if (v === null || v === undefined || v === false) return;
      if (k === 'class') el.className = v;
      else if (k === 'html') el.innerHTML = v;
      else if (k === 'text') el.textContent = v;
      else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
      else if (k.indexOf('on') === 0 && typeof v === 'function') el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v === true ? '' : v);
    });
  }
  for (var i = 2; i < arguments.length; i++) append(el, arguments[i]);
  return el;
}
function append(el, kid) {
  if (kid === null || kid === undefined || kid === false) return;
  if (Array.isArray(kid)) kid.forEach(function (k) { append(el, k); });
  else el.appendChild(typeof kid === 'string' ? document.createTextNode(kid) : kid);
}
function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

/* ---------- Хранилище ---------- */
function loadJSON(key, def) {
  try { var v = localStorage.getItem(key); return v ? JSON.parse(v) : def; } catch (e) { return def; }
}
function saveJSON(key, val) {
  try { localStorage.setItem(key, JSON.stringify(val)); } catch (e) { /* хранилище недоступно */ }
}

/* ---------- Языки ---------- */
var LANGS = ['ENGLISH', 'GERMAN', 'SPANISH', 'FRENCH', 'ITALIAN', 'PORTUGUESE', 'ROMANIAN', 'RUSSIAN', 'UKRAINIAN'];
var VARIANT_LIST = ['RUSSIAN', 'ENGLISH', 'BRAZILIAN', 'TURKISH'];
var BOARD_ORDER = ['WALNUT', 'NAVY_MAPLE', 'GREEN_MARBLE', 'GOLD_EBONY', 'BURGUNDY_PARCHMENT'];
var TABLE_ORDER = ['WALNUT', 'GREEN_FELT', 'BLACK_MARBLE', 'MALACHITE', 'BLACK_WOOD', 'BURGUNDY'];
var BOARD_KEYS = { WALNUT: 'boardWalnut', NAVY_MAPLE: 'boardNavyMaple', GREEN_MARBLE: 'boardGreenMarble', GOLD_EBONY: 'boardGoldEbony', BURGUNDY_PARCHMENT: 'boardBurgundyParchment' };
var TABLE_KEYS = { WALNUT: 'tableWalnut', GREEN_FELT: 'tableGreenFelt', BLACK_MARBLE: 'tableBlackMarble', MALACHITE: 'tableMalachite', BLACK_WOOD: 'tableBlackWood', BURGUNDY: 'tableBurgundy' };

var LANG_CODE = { ENGLISH: 'en', GERMAN: 'de', SPANISH: 'es', FRENCH: 'fr', ITALIAN: 'it', PORTUGUESE: 'pt', ROMANIAN: 'ro', RUSSIAN: 'ru', UKRAINIAN: 'uk' };

/** Язык устройства, если он есть в игре, иначе английский. */
function deviceLanguage() {
  var code = ((navigator.languages && navigator.languages[0]) || navigator.language || 'en').slice(0, 2).toLowerCase();
  var map = { de: 'GERMAN', es: 'SPANISH', fr: 'FRENCH', it: 'ITALIAN', pt: 'PORTUGUESE', ro: 'ROMANIAN', mo: 'ROMANIAN', ru: 'RUSSIAN', uk: 'UKRAINIAN' };
  return map[code] || 'ENGLISH';
}

/* ---------- Настройки ---------- */
var S = (function () {
  var saved = loadJSON('wc.settings', null);
  var d = {
    lang: null, level: 2, soundOn: true, vibrationOn: true, timerOn: true,
    tableStyle: 'WALNUT', boardStyle: 'WALNUT', menuVariant: 'RUSSIAN'
  };
  var s = Object.assign(d, saved || {});
  if (LANGS.indexOf(s.lang) < 0) s.lang = deviceLanguage(); // первый запуск: язык устройства
  if (VARIANT_LIST.indexOf(s.menuVariant) < 0) s.menuVariant = 'RUSSIAN';
  if (BOARD_ORDER.indexOf(s.boardStyle) < 0) s.boardStyle = 'WALNUT';
  if ([1, 2, 3].indexOf(s.level) < 0) s.level = 2;
  if (TABLE_ORDER.indexOf(s.tableStyle) < 0) s.tableStyle = 'WALNUT';
  saveJSON('wc.settings', s);
  return s;
})();
function saveSettings() { saveJSON('wc.settings', S); }

function T() { return I18N[S.lang].s; }
function variantName(v) { return I18N[S.lang].variants[v]; }
function timerLabel() { return S.timerOn ? I18N[S.lang].timer.on : I18N[S.lang].timer.off; }
function variantRules(v) {
  var L = I18N[S.lang], t = T(), r = L.rules[v];
  return [
    [t.ruleGoalTitle, t.ruleGoalBody],
    [t.ruleMovesTitle, r.moves],
    [t.ruleCaptureTitle, r.capture],
    [t.ruleKingTitle, r.king],
    [t.ruleDrawTitle, r.draw]
  ];
}
function formatElapsed(sec) {
  sec = Math.max(0, sec | 0);
  var hh = (sec / 3600) | 0, mm = ((sec % 3600) / 60) | 0, ss = sec % 60;
  var p = function (n) { return (n < 10 ? '0' : '') + n; };
  return hh > 0 ? hh + ':' + p(mm) + ':' + p(ss) : p(mm) + ':' + p(ss);
}
function squareNotation(idx) { return 'ABCDEFGH'[idx % 8] + (8 - ((idx / 8) | 0)); }

/* ---------- Звук: ваши mp3 из папки snd/, а пока они не загрузились — синтез ---------- */
var Snd = (function () {
  var ctx = null, buffers = {}, loading = false, lastMove = -1, lastCapture = -1;
  var FILES = {
    click: ['click.mp3'],
    move: ['move1.mp3', 'move2.mp3', 'move3.mp3'],
    capture: ['capture1.mp3', 'capture2.mp3', 'capture3.mp3'],
    damka: ['damka.mp3']
  };
  function ensure() {
    if (!ctx) {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      try { ctx = new AC(); } catch (e) { return null; }
    }
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
  }
  function decode(c, ab) {
    return new Promise(function (resolve, reject) {
      var p = c.decodeAudioData(ab, resolve, reject); // старые Safari понимают только вариант с колбэками
      if (p && p.catch) p.catch(reject);
    });
  }
  function preload() {
    var c = ensure();
    if (!c || loading) return;
    loading = true;
    Object.keys(FILES).forEach(function (g) {
      FILES[g].forEach(function (file) {
        fetch('snd/' + file).then(function (r) { return r.arrayBuffer(); })
          .then(function (ab) { return decode(c, ab); })
          .then(function (buf) { buffers[file] = buf; })
          .catch(function () { /* останется синтезированный звук */ });
      });
    });
  }
  /** Как на Android: громкость 0.88–1.0 и высота 0.96–1.04 случайно, чтобы звуки не надоедали. */
  function playBuffer(file, base) {
    var b = buffers[file], c = ensure();
    if (!b || !c) return false;
    var src = c.createBufferSource(), g = c.createGain();
    src.buffer = b;
    src.playbackRate.value = 0.96 + Math.random() * 0.08;
    g.gain.value = base * (0.88 + Math.random() * 0.12);
    src.connect(g); g.connect(c.destination);
    src.start();
    return true;
  }
  function pickReady(group, last) { // случайный готовый вариант, не повторяя предыдущий
    var ready = [];
    FILES[group].forEach(function (f, i) { if (buffers[f]) ready.push(i); });
    if (!ready.length) return -1;
    var i;
    do { i = ready[Math.floor(Math.random() * ready.length)]; } while (ready.length > 1 && i === last);
    return i;
  }

  /* ----- запасной синтез ----- */
  function noise(dur, gain, freq, q, when) {
    var c = ensure(); if (!c) return;
    var n = Math.floor(c.sampleRate * dur), buf = c.createBuffer(1, n, c.sampleRate), d = buf.getChannelData(0);
    for (var i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 2);
    var src = c.createBufferSource(); src.buffer = buf;
    var f = c.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q;
    var g = c.createGain(); g.gain.value = gain;
    src.connect(f); f.connect(g); g.connect(c.destination);
    src.start(c.currentTime + (when || 0));
  }
  function tone(freq, dur, type, gain, when, endFreq) {
    var c = ensure(); if (!c) return;
    var t = c.currentTime + (when || 0);
    var o = c.createOscillator(), g = c.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t);
    if (endFreq) o.frequency.exponentialRampToValueAtTime(endFreq, t + dur);
    g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g); g.connect(c.destination);
    o.start(t); o.stop(t + dur + 0.02);
  }
  function rate() { return 0.94 + Math.random() * 0.12; }

  return {
    unlock: function () { ensure(); preload(); },
    loadedCount: function () { return Object.keys(buffers).length; },
    click: function () {
      if (!S.soundOn) return;
      if (playBuffer('click.mp3', 0.9)) return;
      noise(0.03, 0.35, 2400, 1.2, 0); tone(900, 0.035, 'square', 0.03, 0);
    },
    move: function () {
      if (!S.soundOn) return;
      var i = pickReady('move', lastMove);
      if (i >= 0) { lastMove = i; playBuffer(FILES.move[i], 1.0); return; }
      var r = rate(); noise(0.05, 0.9, 900 * r, 1.4, 0); tone(190 * r, 0.11, 'sine', 0.55, 0, 110 * r);
    },
    capture: function () {
      if (!S.soundOn) return;
      var i = pickReady('capture', lastCapture);
      if (i >= 0) { lastCapture = i; playBuffer(FILES.capture[i], 1.0); return; }
      var r = rate(); noise(0.07, 1.0, 700 * r, 1, 0); tone(150 * r, 0.16, 'triangle', 0.6, 0, 70 * r); noise(0.04, 0.7, 1600 * r, 2, 0.06);
    },
    damka: function () {
      if (!S.soundOn) return;
      if (playBuffer('damka.mp3', 1.0)) return;
      tone(660, 0.35, 'triangle', 0.22, 0.05); tone(990, 0.45, 'triangle', 0.18, 0.15);
    }
  };
})();
var canVibrate = typeof navigator.vibrate === 'function';
function buzz(ms) { if (S.vibrationOn && canVibrate) { try { navigator.vibrate(ms); } catch (e) { /* ignore */ } } }

/* ---------- Иконки ---------- */
function svg(inner, vb) {
  return '<svg viewBox="0 0 ' + (vb || 24) + ' ' + (vb || 24) + '" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">' + inner + '</svg>';
}
var ICON = {
  flag: (function () {
    var sq = '';
    for (var r = 0; r < 3; r++) for (var c = 0; c < 4; c++) if ((r + c) % 2 === 0) sq += '<rect x="' + (6.2 + c * 3.2) + '" y="' + (4.2 + r * 3) + '" width="3.2" height="3" fill="currentColor" stroke="none"/>';
    return svg('<path d="M5 3.2v17.6" stroke-width="2.8"/><rect x="6.2" y="4.2" width="12.8" height="9" stroke-width="1.8"/>' + sq);
  })(),
  rules: svg('<rect x="4" y="5" width="16" height="14" stroke-width="2.4"/><path d="M12 5v14"/><path d="M6.8 9.5h3.2M14 9.5h3.2" stroke-width="1.8"/>'),
  settings: (function () {
    var t = '';
    for (var i = 0; i < 8; i++) { var a = i * Math.PI / 4; t += '<circle cx="' + (12 + Math.cos(a) * 7.6).toFixed(2) + '" cy="' + (12 + Math.sin(a) * 7.6).toFixed(2) + '" r="1.9" fill="currentColor" stroke="none"/>'; }
    return svg(t + '<circle cx="12" cy="12" r="5.8" stroke-width="3.4"/><circle cx="12" cy="12" r="2" fill="#E3C499" stroke-width="1.8"/>');
  })(),
  sound: svg('<path d="M4 9.5h4l5-4.2v13.4l-5-4.2H4z" fill="currentColor"/><path d="M16 9a4.2 4.2 0 0 1 0 6" stroke-width="2.4"/>'),
  vibration: svg('<rect x="8" y="4" width="8" height="16" rx="2" stroke-width="2.4"/><path d="M4 8v8M20 8v8"/>'),
  timer: svg('<circle cx="12" cy="13.5" r="7" stroke-width="2.4"/><path d="M12 3.4v3M9.4 3.2h5.2M12 13.5l3.6-3.4" />'),
  back: svg('<path d="M5 12h14" stroke-width="2.8"/><path d="M4.6 12l5.4-4.6v9.2z" fill="currentColor"/>'),
  play: svg('<path d="M7 4.8l12 7.2-12 7.2z" fill="currentColor"/>'),
  one: svg('<circle cx="12" cy="7.5" r="3.8" fill="currentColor"/><path d="M5.5 20c1-6 12-6 13 0z" fill="currentColor"/>'),
  two: svg('<circle cx="8.2" cy="7.8" r="3.1" fill="currentColor"/><circle cx="16.2" cy="7.8" r="3.1" fill="currentColor"/><path d="M2.4 19.5c.8-5.2 9.2-5.2 10 0zM11.4 19.5c.8-5.2 9.2-5.2 10 0z" fill="currentColor"/>'),
  globe: svg('<circle cx="12" cy="12" r="8" stroke-width="2.2"/><ellipse cx="12" cy="12" rx="3.6" ry="8" stroke-width="1.9"/><path d="M4 12h16" stroke-width="1.9"/>'),
  board: (function () {
    var s = '';
    for (var r = 0; r < 4; r++) for (var c = 0; c < 4; c++) if ((r + c) % 2 === 0) s += '<rect x="' + (4 + c * 4) + '" y="' + (4 + r * 4) + '" width="4" height="4" fill="currentColor" stroke="none"/>';
    return svg(s + '<rect x="4" y="4" width="16" height="16" stroke-width="2.2"/>');
  })(),
  table: svg('<rect x="4" y="5.5" width="16" height="10" rx="2.4" stroke-width="2.2"/><path d="M5.6 18.6h12.8M8 21h8" stroke-width="2"/>')
};

/** Золотые значки верхней панели: золотой градиент и тёмная тень. Градиент #gold задан в index.html. */
function goldSvg(paths, sw) {
  sw = sw || 2.7;
  return '<svg viewBox="0 0 28 28" fill="none" stroke-linecap="round" stroke-linejoin="round">' +
    '<g stroke="rgba(0,0,0,0.72)" stroke-width="' + sw + '" transform="translate(0 1.8)">' + paths + '</g>' +
    '<g stroke="url(#gold)" stroke-width="' + sw + '">' + paths + '</g></svg>';
}
var GOLD = {
  menu: goldSvg('<path d="M3.5 7h21M3.5 14h21M3.5 21h21"/>', 3),
  rules: goldSvg('<path d="M14 8.6Q9.5 6.4 4.2 7.8V20.2Q9.5 18.8 14 21.2Q18.5 18.8 23.8 20.2V7.8Q18.5 6.4 14 8.6ZM14 8.6V21.2"/>'),
  hint: goldSvg('<circle cx="14" cy="11" r="6.4"/><path d="M10.5 18.6h7M11.3 22h5.4"/>'),
  undo: goldSvg('<path d="M6.95 14.9A7.3 6.2 0 1 1 14.64 22.7M6.2 12.9l3.9-3.3M6.2 12.9l4.2 2.8"/>'),
  close: '<svg viewBox="0 0 34 34"><circle cx="17" cy="19" r="15" fill="rgba(0,0,0,0.5)"/><circle cx="17" cy="17" r="15" fill="url(#medal)" stroke="url(#goldDiag)" stroke-width="2"/>' +
    '<path d="M11.6 11.6l10.8 10.8M11.6 22.4l10.8-10.8" stroke="url(#goldX)" stroke-width="3" stroke-linecap="round"/></svg>',
  chevrons: '<svg viewBox="0 0 16 22" fill="none" stroke-linecap="round" stroke-linejoin="round"><g stroke="rgba(0,0,0,0.72)" stroke-width="2.4" transform="translate(0 1.5)"><path d="M2 8.4l6-4.2 6 4.2M2 13.6l6 4.2 6-4.2"/></g>' +
    '<g stroke="url(#gold)" stroke-width="2.4"><path d="M2 8.4l6-4.2 6 4.2M2 13.6l6 4.2 6-4.2"/></g></svg>'
};
