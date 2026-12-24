'use strict';
/* Экраны, окна и запуск приложения. */

var scene = 'start';
var overlays = [];
var resultTimer = 0;
var boardObserver = null;

function appEl() { return document.getElementById('app'); }
function layerEl() { return document.getElementById('layer'); }

/* ---------- Мелкие строительные блоки ---------- */
function orn() { return h('div', { class: 'orn' }, h('i'), h('b'), h('i')); }

function pbtn(o) {
  var kids = [];
  if (o.icon) kids.push(h('span', { class: 'ico', html: ICON[o.icon] }));
  kids.push(h('span', { class: 'lbl', text: o.text }));
  return h('button', {
    class: 'pbtn' + (o.icon ? '' : ' center') + (o.tall ? ' tall' : ''),
    onclick: function () { Snd.click(); o.onClick(); }
  }, kids);
}
function chip(text, selected, onClick, extra) {
  return h('button', {
    class: 'chip' + (selected ? ' sel' : '') + (extra ? ' ' + extra : ''),
    onclick: function () { Snd.click(); onClick(); }
  }, h('span', { text: text }));
}
function levelRow(selected, onPick) {
  var t = T();
  return h('div', { class: 'row' },
    chip(t.levelEasy, selected === 1, function () { onPick(1); }),
    chip(t.levelMedium, selected === 2, function () { onPick(2); }),
    chip(t.levelHard, selected === 3, function () { onPick(3); }));
}
function section(text) { return h('div', { class: 'section', text: text }); }

/** Подгоняет размер текста кнопок: сначала уменьшаем шрифт, затем многоточие. */
function fitAll() {
  document.querySelectorAll('.lbl, .chip > span').forEach(function (el) {
    el.style.fontSize = '';
    var base = parseFloat(getComputedStyle(el).fontSize), fs = base, min = Math.max(10, base * 0.6), guard = 0;
    while (el.scrollWidth > el.clientWidth + 1 && fs > min && guard++ < 24) {
      fs *= 0.93; el.style.fontSize = fs + 'px';
    }
  });
}
function scheduleFit() { requestAnimationFrame(fitAll); }

/* ---------- Окна ---------- */
function openOverlay(build, opts) {
  opts = opts || {};
  var ov = { build: build, opts: opts, el: h('div', { class: 'overlay' + (opts.clear ? ' clear' : '') }), down: false };
  ov.el.addEventListener('pointerdown', function (e) { ov.down = e.target === ov.el; });
  ov.el.addEventListener('click', function (e) {
    if (e.target === ov.el && ov.down && opts.dismiss !== false) closeOverlay(ov);
  });
  layerEl().appendChild(ov.el);
  overlays.push(ov);
  renderOverlay(ov);
  return ov;
}
function renderOverlay(ov) {
  ov.el.replaceChildren(ov.build(ov));
  if (ov.opts.afterRender) ov.opts.afterRender(ov);
  fitAll();      // сразу, чтобы текст не мигал обрезанным
  scheduleFit(); // и ещё раз после анимации появления
}
function closeOverlay(ov) {
  var i = overlays.indexOf(ov);
  if (i < 0) return;
  overlays.splice(i, 1);
  ov.el.remove();
  if (ov.opts.onClose) ov.opts.onClose();
}
function closeAllOverlays() { overlays.slice().reverse().forEach(closeOverlay); }
function rerenderAll() {
  if (scene === 'start') renderStart(); else renderGame();
  overlays.forEach(renderOverlay);
}

/** Карточка окна: заголовок, золотой крестик справа вверху, содержимое. */
function card(ov, o, kids) {
  var t = T();
  return h('div', { class: 'card' + (o.wide ? ' wide' : '') },
    h('button', { class: 'xbtn', 'aria-label': t.close, html: GOLD.close, onclick: function () { Snd.click(); (o.onX || function () { closeOverlay(ov); })(); } }),
    h('div', { class: 'body' },
      h('h2', { class: o.big ? 'big' : '', text: o.title }),
      o.sub ? h('div', { class: 'sub', text: o.sub }) : null,
      orn(), kids));
}

/* ---------- Выбор: доска, стол, язык, версия ---------- */
function openBoardPicker() {
  openOverlay(function (ov) {
    var t = T();
    return card(ov, { title: t.boardSection }, BOARD_ORDER.map(function (st) {
      var b = h('button', {
        class: 'chip withthumb' + (S.boardStyle === st ? ' sel' : ''),
        onclick: function () { Snd.click(); S.boardStyle = st; saveSettings(); closeOverlay(ov); drawBoard(); }
      }, h('span', { class: 'thumb', style: { backgroundImage: 'url(' + Draw.assetUrl(Draw.BOARD_FILES[st]) + ')' } }), h('span', { text: t[BOARD_KEYS[st]] }));
      b.style.justifyContent = 'flex-start';
      return b;
    }));
  });
}
function openTablePicker() {
  openOverlay(function (ov) {
    var t = T();
    return card(ov, { title: t.tableSurfaceSection }, TABLE_ORDER.map(function (st) {
      return h('button', {
        class: 'chip withthumb' + (S.tableStyle === st ? ' sel' : ''),
        onclick: function () { Snd.click(); S.tableStyle = st; saveSettings(); applyTable(); closeOverlay(ov); }
      }, h('span', { class: 'thumb', style: { backgroundImage: 'url(' + Draw.assetUrl(Draw.TABLES[st].src) + ')', backgroundSize: Draw.TABLES[st].mode === 'tile' ? '64px' : 'cover' } }), h('span', { text: t[TABLE_KEYS[st]] }));
    }));
  });
}
function openLanguagePicker() {
  openOverlay(function (ov) {
    var t = T();
    return card(ov, { title: t.languageSection }, LANGS.map(function (l) {
      return chip(I18N[l].native, S.lang === l, function () {
        S.lang = l; saveSettings(); closeOverlay(ov); document.documentElement.lang = LANG_CODE[l]; rerenderAll();
      });
    }));
  });
}
function openVariantDropdown(anchor) {
  var r = anchor.getBoundingClientRect();
  openOverlay(function (ov) {
    var dd = h('div', { class: 'dropdown', role: 'listbox' }, VARIANT_LIST.map(function (v) {
      return chip(variantName(v), S.menuVariant === v, function () {
        S.menuVariant = v; saveSettings(); closeOverlay(ov); rerenderAll();
      });
    }));
    var w = Math.min(300, window.innerWidth - 32);
    dd.style.left = Math.max(16, Math.min(window.innerWidth - w - 16, r.left + r.width / 2 - w / 2)) + 'px';
    dd.style.top = (r.bottom + 4) + 'px';
    return dd;
  }, {
    clear: true,
    afterRender: function (ov) { // если снизу не хватает места — раскрываем вверх
      var dd = ov.el.firstChild, rr = dd.getBoundingClientRect();
      if (rr.bottom > window.innerHeight - 8) { dd.style.top = Math.max(8, r.top - rr.height - 4) + 'px'; dd.style.transformOrigin = 'bottom center'; }
    }
  });
}

/* ---------- Правила ---------- */
function openRules(variant) {
  openOverlay(function (ov) {
    var t = T();
    return card(ov, { title: t.rulesTitle, sub: variantName(variant), wide: true },
      variantRules(variant).map(function (r) {
        return h('div', { class: 'rule' }, h('h3', { text: r[0] }), h('div', { text: r[1] }));
      }));
  });
}

/* ---------- Настройки и игровое меню ---------- */
function openMenu(inGame) {
  openOverlay(function (ov) {
    var t = T(), kids = [];
    if (inGame && !G.twoPlayers) {
      kids.push(section(t.difficultySection));
      kids.push(levelRow(S.level, function (v) { S.level = v; saveSettings(); renderOverlay(ov); }));
    }
    kids.push(h('div', { class: 'row' },
      pbtn({ icon: 'board', text: t.boardSection, onClick: openBoardPicker }),
      pbtn({ icon: 'table', text: t.tableSurfaceSection, onClick: openTablePicker })));
    kids.push(pbtn({ icon: 'sound', text: S.soundOn ? t.soundOn : t.soundOff, onClick: function () { S.soundOn = !S.soundOn; saveSettings(); renderOverlay(ov); } }));
    if (canVibrate) {
      kids.push(pbtn({ icon: 'vibration', text: S.vibrationOn ? t.vibroOn : t.vibroOff, onClick: function () { S.vibrationOn = !S.vibrationOn; saveSettings(); renderOverlay(ov); if (S.vibrationOn) buzz(20); } }));
    }
    kids.push(pbtn({ icon: 'timer', text: timerLabel(), onClick: function () { S.timerOn = !S.timerOn; saveSettings(); renderOverlay(ov); updateGameUI(); } }));
    kids.push(pbtn({ icon: 'globe', text: t.languageButtonLabel + ': ' + I18N[S.lang].native, onClick: openLanguagePicker }));
    if (inGame) {
      kids.push(orn());
      kids.push(pbtn({ icon: 'flag', text: t.newGame, onClick: function () { S.menuVariant = G.variant; saveSettings(); requestNewGame(); } }));
      kids.push(pbtn({ icon: 'back', text: t.mainMenu, onClick: function () { closeAllOverlays(); showStart(); } }));
    }
    return card(ov, { title: inGame ? t.gameMenuTitle : t.settings }, kids);
  });
}

/* ---------- Новая партия ---------- */
function gameInProgress() {
  if (!G.started || G.result !== 0) return false;
  var init = Engine.initialBoard(G.variant);
  return !G.board.every(function (v, i) { return v === init[i]; });
}
function requestNewGame() {
  if (scene === 'game' && G.lastMove !== null && G.result === 0 || (scene === 'start' && gameInProgress())) openConfirmNew();
  else openModeSelect();
}
function openConfirmNew() {
  openOverlay(function (ov) {
    var t = T();
    return h('div', { class: 'card' }, h('div', { class: 'body' },
      h('h2', { text: t.confirmNewGameTitle, style: { padding: '0' } }),
      h('p', { text: t.confirmNewGameMessage }),
      orn(),
      h('div', { class: 'row' },
        pbtn({ text: t.yes, onClick: function () { closeOverlay(ov); openModeSelect(); } }),
        pbtn({ text: t.cancel, onClick: function () { closeOverlay(ov); } }))));
  });
}
function openModeSelect() {
  openOverlay(function (ov) {
    var t = T();
    return card(ov, { title: t.modeSelectTitle, onX: closeAllOverlays }, [
      pbtn({ icon: 'one', text: t.onePlayer, tall: true, onClick: function () { closeOverlay(ov); openOptions(); } }),
      pbtn({ icon: 'two', text: t.twoPlayers, tall: true, onClick: function () { launch(1, true); } })
    ]);
  });
}
function openOptions() {
  var side = G.humanSide === -1 ? -1 : 1;
  openOverlay(function (ov) {
    var t = T();
    return card(ov, { title: t.partyParamsTitle, sub: variantName(S.menuVariant), onX: closeAllOverlays }, [
      section(t.chooseSideSection),
      h('div', { class: 'row' }, chip(t.whiteSide, side === 1, function () { side = 1; renderOverlay(ov); }), chip(t.blackSide, side === -1, function () { side = -1; renderOverlay(ov); })),
      section(t.chooseDifficultySection),
      levelRow(S.level, function (v) { S.level = v; saveSettings(); renderOverlay(ov); }),
      h('div', { style: { height: '4px' } }),
      pbtn({ icon: 'play', text: t.start, onClick: function () { launch(side, false); } }),
      pbtn({ icon: 'back', text: t.back, onClick: function () { closeOverlay(ov); openModeSelect(); } })
    ]);
  });
}
function launch(side, two) {
  closeAllOverlays();
  clearTimeout(resultTimer); resultTimer = 0;
  newGame(side, two);
  showGame();
}

/* ---------- Результат партии ---------- */
function resultTitle() {
  var t = T(), me = G.humanSide;
  if (G.twoPlayers) return G.result === 1 ? t.whiteWon : G.result === -1 ? t.blackWon : t.draw;
  return G.result === me ? t.youWon : G.result === -me ? t.youLost : t.draw;
}
function openResult() {
  openOverlay(function (ov) {
    var t = T();
    return card(ov, { title: resultTitle(), big: true }, [
      pbtn({ icon: 'flag', text: t.newGame, tall: true, onClick: function () { closeOverlay(ov); S.menuVariant = G.variant; saveSettings(); openModeSelect(); } })
    ]);
  });
}
function checkResult() {
  if (G.result === 0 || G.resultShownFor === G.moveId || resultTimer) return;
  var delay = Math.min(1200, (G.lastMove ? Engine.animationMillis(G.lastMove) : 0) + 450);
  resultTimer = setTimeout(function () {
    resultTimer = 0;
    if (scene === 'game' && G.result !== 0 && G.resultShownFor !== G.moveId) {
      G.resultShownFor = G.moveId;
      openResult();
    }
  }, delay);
}

/* ---------- Главное меню ---------- */
function showStart() {
  scene = 'start';
  boardCanvas = null; bctx = null;
  renderStart();
}
function renderStart() {
  var t = T();
  var vbtn = h('button', { class: 'variant', 'aria-label': I18N[S.lang].variantPicker + ': ' + variantName(S.menuVariant) },
    h('span', { text: variantName(S.menuVariant) }), h('span', { html: GOLD.chevrons, style: { display: 'inline-flex' } }));
  vbtn.addEventListener('click', function () { Snd.click(); openVariantDropdown(vbtn); });
  appEl().replaceChildren(h('div', { class: 'screen' }, h('div', { class: 'col' },
    h('h1', { class: 'brand', text: 'WALNUT CHECKERS' }),
    vbtn,
    orn(),
    G.started ? pbtn({ icon: 'play', text: t.continueGame, tall: true, onClick: showGame }) : null,
    pbtn({ icon: 'flag', text: t.newGame, tall: true, onClick: requestNewGame }),
    pbtn({ icon: 'rules', text: t.rules, tall: true, onClick: function () { openRules(S.menuVariant); } }),
    pbtn({ icon: 'settings', text: t.settings, tall: true, onClick: function () { openMenu(false); } }),
    orn())));
  fitAll();
  scheduleFit();
}

/* ---------- Игровой экран ---------- */
function showGame() {
  scene = 'game';
  renderGame();
  checkResult();
}
function iconBtn(glyph, label, onClick, badgeId) {
  return h('button', { class: 'iconbtn', 'aria-label': label, onclick: function () { Snd.click(); onClick(); }, html: glyph },
    badgeId ? h('span', { class: 'badge', id: badgeId }) : null);
}
function renderGame() {
  var t = T();
  var canvas = h('canvas', { id: 'board' });
  canvas.style.position = 'absolute';
  var wrap = h('div', { class: 'boardwrap' }, canvas);
  wrap.style.position = 'relative';
  appEl().replaceChildren(h('div', { class: 'game' },
    h('div', { class: 'info' },
      h('div', { class: 'timer', id: 'timer' }),
      h('div', { class: 'status', id: 'status' })),
    h('div', { class: 'actions' },
      iconBtn(GOLD.rules, t.cdRules, function () { openRules(G.variant); }),
      iconBtn(GOLD.hint, t.cdHint, requestHint, 'hintBadge'),
      iconBtn(GOLD.undo, t.cdUndo, undoMove, 'undoBadge'),
      iconBtn(GOLD.menu, t.cdMenu, function () { openMenu(true); })),
    h('div', { class: 'tray t1' }, h('div', { class: 'tt', id: 'tt1' }), h('canvas', { id: 'tray1' })),
    wrap,
    h('div', { class: 'tray t2' }, h('div', { class: 'tt', id: 'tt2' }), h('canvas', { id: 'tray2' }))));
  var buttons = document.querySelectorAll('.actions .iconbtn');
  buttons[1].id = 'hintBtn'; buttons[2].id = 'undoBtn';
  mountBoard(canvas);
  if (window.ResizeObserver) {
    if (boardObserver) boardObserver.disconnect();
    boardObserver = new ResizeObserver(function () { sizeBoard(); updateTrays(); });
    boardObserver.observe(wrap);
  }
  requestAnimationFrame(function () { sizeBoard(); updateGameUI(); });
}

function statusText() {
  var t = T(), me = G.humanSide, sug = G.suggested;
  var mustCapture = G.legal.some(function (m) { return m.captured.length > 0; });
  var hint = sug ? t.hintPrefix + ': ' + squareNotation(sug.path[0]) + ' → ' + squareNotation(sug.path[sug.path.length - 1]) : null;
  if (G.twoPlayers) {
    if (G.result === 1) return t.whiteWon;
    if (G.result === -1) return t.blackWon;
    if (G.result === 2) return t.draw;
    if (G.hintComputing) return t.computingHint;
    if (hint) return hint;
    if (G.turn === 1) return mustCapture ? t.whiteTurnMustCapture : t.whiteTurn;
    return mustCapture ? t.blackTurnMustCapture : t.blackTurn;
  }
  var colorName = me === 1 ? t.sideWhiteLower : t.sideBlackLower;
  if (G.result === me) return t.youWon;
  if (G.result === -me) return t.youLost;
  if (G.result === 2) return t.draw;
  if (G.thinking || G.turn !== me) return t.thinkingAi;
  if (G.hintComputing) return t.computingHint;
  if (hint) return hint;
  return mustCapture ? t.yourTurnMustCapture : t.yourTurn + ' (' + colorName + ')';
}

function trayCounts() {
  var b = (G.anim && !G.anim.moveDone) ? G.anim.prev : G.board, w = 0, k = 0;
  b.forEach(function (p) { if (p > 0) w++; else if (p < 0) k++; });
  var per = Engine.VARIANTS[G.variant].piecesPerSide;
  return { white: per - w, black: per - k, per: per };
}
function updateTrays() {
  if (scene !== 'game') return;
  var t = T(), c = trayCounts(), me = G.humanSide, two = G.twoPlayers;
  var t1 = document.getElementById('tray1'), t2 = document.getElementById('tray2');
  if (!t1 || !t2) return;
  document.getElementById('tt1').textContent = two ? t.trayBlackLost : t.trayYouCaptured;
  document.getElementById('tt2').textContent = two ? t.trayWhiteLost : t.trayYouLost;
  drawTray(t1, two ? -1 : -me, two ? c.black : (me === 1 ? c.black : c.white), c.per);
  drawTray(t2, two ? 1 : me, two ? c.white : (me === 1 ? c.white : c.black), c.per);
}
function updateGameUI() {
  if (scene !== 'game') return;
  var st = document.getElementById('status'); if (!st) return;
  st.textContent = statusText();
  var tm = document.getElementById('timer');
  tm.textContent = formatElapsed(G.elapsedMs / 1000);
  tm.style.visibility = S.timerOn ? 'visible' : 'hidden';
  var hb = document.getElementById('hintBadge'), ub = document.getElementById('undoBadge');
  hb.textContent = hintsLeft(); hb.className = 'badge' + (hintsLeft() > 0 ? '' : ' zero');
  ub.textContent = undosLeft(); ub.className = 'badge' + (undosLeft() > 0 ? '' : ' zero');
  document.getElementById('hintBtn').disabled = !(canHint());
  document.getElementById('undoBtn').disabled = !(canUndo() && undosLeft() > 0);
  updateTrays();
  drawBoard();
}
function onStateChanged() {
  if (scene === 'game') { updateGameUI(); checkResult(); }
}
function onAnimStep() { updateTrays(); }

/* ---------- Фон стола ---------- */
function applyTable() {
  var cfg = Draw.TABLES[S.tableStyle] || Draw.TABLES.WALNUT, bg = document.getElementById('bg');
  bg.style.backgroundImage = 'url(' + Draw.assetUrl(cfg.src) + ')';
  if (cfg.mode === 'tile') { bg.style.backgroundSize = cfg.size + 'px ' + cfg.size + 'px'; bg.style.backgroundRepeat = 'repeat'; bg.style.backgroundPosition = '0 0'; }
  else { bg.style.backgroundSize = 'cover'; bg.style.backgroundRepeat = 'no-repeat'; bg.style.backgroundPosition = 'center'; }
  bg.style.setProperty('--shade', String(cfg.shade || 0));
  tintPage(cfg);
}
/** Красит саму страницу (то, что видно за краями) в средний цвет выбранного фона:
 *  если iOS всё же оставит узкую полосу у края экрана, она будет в цвет стола. */
function tintPage(cfg) {
  var im = new Image();
  im.onload = function () {
    try {
      var c = document.createElement('canvas'); c.width = 8; c.height = 8;
      var x = c.getContext('2d'), sh = im.naturalHeight, sy = cfg.mode === 'tile' ? 0 : Math.round(sh * 0.85);
      x.drawImage(im, 0, sy, im.naturalWidth, sh - sy, 0, 0, 8, 8);
      var d = x.getImageData(0, 0, 8, 8).data, r = 0, g = 0, b = 0, n = 64, k = (1 - (cfg.shade || 0)) * 0.78;
      for (var i = 0; i < n; i++) { r += d[i * 4]; g += d[i * 4 + 1]; b += d[i * 4 + 2]; }
      var col = 'rgb(' + Math.round(r / n * k) + ',' + Math.round(g / n * k) + ',' + Math.round(b / n * k) + ')';
      document.documentElement.style.backgroundColor = col;
      document.body.style.backgroundColor = col;
      var meta = document.querySelector('meta[name="theme-color"]'); if (meta) meta.setAttribute('content', col);
    } catch (e) { /* не страшно: останется тёмно-коричневый */ }
  };
  im.src = Draw.assetUrl(cfg.src);
}
function applyWood() {
  var root = document.documentElement.style;
  root.setProperty('--wood', 'url(' + Draw.assetUrl('wood.jpg') + ')');
  root.setProperty('--felt', 'url(' + Draw.assetUrl('felt.jpg') + ')');
}

/* ---------- Запуск ---------- */
(function init() {
  document.documentElement.lang = LANG_CODE[S.lang];
  restoreGame();
  applyWood();
  applyTable();
  renderStart();
  // шашки и доска подгружаются заранее; как только придут — перерисовываем
  Draw.onLoad(function () { if (scene === 'game') { drawBoard(); updateTrays(); } });
  Draw.preload(S.boardStyle);

  // iOS разрешает звук только после «отпускания пальца» или клика, поэтому слушаем сразу несколько событий
  ['pointerdown', 'pointerup', 'touchend', 'click', 'keydown'].forEach(function (ev) {
    document.addEventListener(ev, Snd.unlock, true);
  });
  window.addEventListener('resize', function () { if (scene === 'game') { sizeBoard(); updateTrays(); } scheduleFit(); });
  window.addEventListener('orientationchange', function () { setTimeout(function () { if (scene === 'game') sizeBoard(); }, 250); });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && overlays.length) closeOverlay(overlays[overlays.length - 1]);
  });
  document.addEventListener('visibilitychange', function () { if (document.hidden) saveGame(); });
  window.addEventListener('pagehide', saveGame);

  // секундомер партии: идёт, пока партия не закончена и не открыты окна
  var last = performance.now(), saved = 0;
  setInterval(function () {
    var now = performance.now(), dt = now - last; last = now;
    if (scene === 'game' && overlays.length === 0 && G.result === 0 && G.started && !document.hidden && dt < 2000) {
      G.elapsedMs += dt;
      var tm = document.getElementById('timer');
      if (tm) tm.textContent = formatElapsed(G.elapsedMs / 1000);
      if (now - saved > 5000) { saved = now; saveGame(); }
    }
  }, 250);

  // если партия против компьютера была прервана на ходе бота — бот продолжит после «Продолжить»
  if (G.started && !G.twoPlayers && G.result === 0 && G.turn === -G.humanSide && G.legal.length) aiMove();

  if ('serviceWorker' in navigator && /^https?:/.test(location.protocol)) {
    navigator.serviceWorker.register('sw.js').catch(function () { /* работает и без офлайн-режима */ });
  }
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(scheduleFit);
})();
