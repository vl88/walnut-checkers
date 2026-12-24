'use strict';
/* Партия: состояние, ходы, бот, подсказки, отмена, сохранение, а также отрисовка доски. */

var MAX_LIFELINES = 3;

var G = {
  variant: 'RUSSIAN', twoPlayers: false, humanSide: 1,
  board: [], prevBoard: null, ids: [], prevIds: null, turn: 1, legal: [], lastMove: null, result: 0, quiet: 0,
  selected: null, route: Engine.emptyRoute(), suggested: null,
  thinking: false, hintComputing: false,
  history: [], undoStack: [],
  hints: { 1: MAX_LIFELINES, '-1': MAX_LIFELINES }, undos: { 1: MAX_LIFELINES, '-1': MAX_LIFELINES },
  elapsedMs: 0, started: false, moveId: 0, resultShownFor: -1,
  epoch: 0, anim: null
};
G.board = Engine.initialBoard(G.variant);
G.legal = Engine.generateMoves(G.board, 1, G.variant);

/** Номера картинок шашек (0..2): у каждой шашки свой постоянный вид, он «переезжает» вместе с ней. */
function initialIds() {
  var a = [];
  for (var i = 0; i < 64; i++) a.push((i * 5 + ((i / 8) | 0)) % 3);
  return a;
}

function isHumanTurn() { return G.twoPlayers || G.turn === G.humanSide; }
function activeSide() { return G.twoPlayers ? G.turn : G.humanSide; }
function undoOwner() { return G.twoPlayers ? -G.turn : G.humanSide; }
function hintsLeft() { return G.hints[activeSide()]; }
function undosLeft() { return G.undos[undoOwner()]; }
function flipBoard() { return !G.twoPlayers && G.humanSide === -1; }
function canUndo() {
  return !G.thinking && G.undoStack.length > 0 && isHumanTurn() &&
    (G.twoPlayers || G.undoStack.some(function (s) { return s.turn === G.humanSide; }));
}
function canHint() {
  return isHumanTurn() && !G.thinking && G.result === 0 && !G.hintComputing && G.legal.length > 0 && hintsLeft() > 0;
}

function resetPosition() {
  G.board = Engine.initialBoard(G.variant);
  G.prevBoard = null; G.ids = initialIds(); G.prevIds = null; G.turn = 1; G.selected = null; G.route = Engine.emptyRoute();
  G.legal = Engine.generateMoves(G.board, 1, G.variant);
  G.lastMove = null; G.result = 0; G.quiet = 0; G.suggested = null; G.anim = null;
}

function newGame(side, two) {
  G.epoch++;
  G.hintComputing = false; G.thinking = false;
  G.variant = S.menuVariant;
  G.twoPlayers = !!two;
  G.humanSide = two ? 1 : side;
  G.undoStack = []; G.history = [];
  resetPosition();
  G.hints = { 1: MAX_LIFELINES, '-1': MAX_LIFELINES };
  G.undos = { 1: MAX_LIFELINES, '-1': MAX_LIFELINES };
  G.elapsedMs = 0; G.started = true; G.resultShownFor = -1;
  G.moveId++;
  saveGame();
  onStateChanged();
  if (!G.twoPlayers && G.humanSide === -1) aiMove();
}

/** Применяет ход к состоянию партии (без звуков, бота и сохранения). Нужен и для восстановления партии. */
function commitMove(m) {
  G.undoStack.push({ board: G.board.slice(), ids: G.ids.slice(), turn: G.turn, quiet: G.quiet, lastMove: G.lastMove, result: G.result });
  var piece = G.board[m.path[0]];
  G.quiet = (m.captured.length === 0 && Math.abs(piece) === 2) ? G.quiet + 1 : 0;
  G.prevBoard = G.board;
  G.prevIds = G.ids;
  var nid = G.ids.slice(), moved = nid[m.path[0]];
  nid[m.path[0]] = -1;
  m.captured.forEach(function (x) { nid[x] = -1; });
  nid[m.path[m.path.length - 1]] = moved;
  G.ids = nid;
  G.board = Engine.apply(G.board, m, G.variant);
  G.lastMove = m;
  G.moveId++;
  G.selected = null; G.route = Engine.emptyRoute();
  G.resultShownFor = -1;
  G.turn = -G.turn;
  G.legal = Engine.generateMoves(G.board, G.turn, G.variant);
  var white = 0, black = 0;
  G.board.forEach(function (p) { if (p > 0) white++; else if (p < 0) black++; });
  var info = Engine.VARIANTS[G.variant];
  if (G.legal.length === 0) G.result = -G.turn;
  else if (G.quiet >= info.quietLimitPlies) G.result = 2;
  else if (G.variant === 'TURKISH' && white === 1 && black === 1) G.result = 2;
  else G.result = 0;
}

function startAnim(m, prev) {
  var to = m.path[m.path.length - 1];
  G.anim = {
    m: m, prev: prev, prevIds: G.prevIds, t0: performance.now(), dur: Engine.animationMillis(m),
    capDone: {}, moveDone: false,
    promoted: Math.abs(prev[m.path[0]]) === 1 && Math.abs(G.board[to]) === 2
  };
  requestLoop();
}

function play(m) {
  G.hintComputing = false; G.suggested = null;
  var prev = G.board;
  commitMove(m);
  G.history.push(m);
  startAnim(m, prev);
  saveGame();
  onStateChanged();
  if (!G.twoPlayers && G.result === 0 && G.turn === -G.humanSide) aiMove();
}

/* ---------- Бот в отдельном потоке ---------- */
var aiWorker = null, aiPending = {}, aiSeq = 0;
function getWorker() {
  if (aiWorker !== null) return aiWorker;
  try {
    aiWorker = new Worker('ai-worker.js');
    aiWorker.onmessage = function (e) {
      var cb = aiPending[e.data.id]; delete aiPending[e.data.id];
      if (cb) cb(e.data.move);
    };
    aiWorker.onerror = function () {
      aiWorker = false;
      var pend = aiPending; aiPending = {};
      Object.keys(pend).forEach(function (id) { pend[id]._req && pend[id](runEngineNow(pend[id]._req)); });
    };
  } catch (e) { aiWorker = false; }
  return aiWorker;
}
function runEngineNow(r) { return Engine.bestMove(r.board, r.side, r.level, r.variant, r.forHint); }
function askEngine(req) {
  return new Promise(function (resolve) {
    var w = getWorker();
    if (!w) { setTimeout(function () { resolve(runEngineNow(req)); }, 30); return; }
    var id = ++aiSeq, done = false;
    var finish = function (m) { if (done) return; done = true; delete aiPending[id]; resolve(m); };
    finish._req = req;
    aiPending[id] = finish;
    w.postMessage({ id: id, board: req.board, side: req.side, level: req.level, variant: req.variant, forHint: req.forHint });
    // страховка: если фоновый поток завис или его выгрузила система, считаем ход в основном потоке
    setTimeout(function () { if (!done) finish(runEngineNow(req)); }, 20000);
  });
}

function aiMove() {
  G.thinking = true;
  G.selected = null; G.route = Engine.emptyRoute();
  onStateChanged();
  var epoch = G.epoch, side = -G.humanSide;
  var started = Date.now();
  askEngine({ board: G.board.slice(), side: side, level: S.level, variant: G.variant, forHint: false }).then(function (m) {
    // даём увидеть ход человека и не отвечаем мгновенно
    var minWait = (G.lastMove ? Engine.animationMillis(G.lastMove) : 0) + 450;
    return sleep(Math.max(0, minWait - (Date.now() - started))).then(function () { return m; });
  }).then(function (m) {
    if (epoch !== G.epoch) return;
    G.thinking = false;
    if (m && G.result === 0 && G.turn === side) {
      var prev = G.board;
      commitMove(m);
      G.history.push(m);
      startAnim(m, prev);
      saveGame();
    }
    onStateChanged();
  });
}

function requestHint() {
  if (!canHint()) return;
  var side = activeSide(), epoch = G.epoch;
  var lvl = G.twoPlayers ? 3 : Math.min(3, S.level + 1);
  G.hintComputing = true;
  onStateChanged();
  askEngine({ board: G.board.slice(), side: side, level: lvl, variant: G.variant, forHint: true }).then(function (best) {
    if (epoch !== G.epoch) return;
    G.hintComputing = false;
    best = best || G.legal[0];
    if (G.turn === side && !G.thinking && G.result === 0 && best) {
      G.hints[side] = Math.max(0, G.hints[side] - 1);
      G.suggested = best;
      G.selected = best.path[0];
      G.route = Engine.emptyRoute();
      saveGame();
    }
    onStateChanged();
  });
}

function undoMove() {
  if (G.thinking || G.undoStack.length === 0 || !isHumanTurn()) return;
  if (undosLeft() <= 0) return;
  var requester = undoOwner();
  G.epoch++;
  G.hintComputing = false; G.suggested = null;

  var snap = null;
  if (G.twoPlayers) {
    snap = G.undoStack.pop();
  } else {
    while (G.undoStack.length > 0) {
      var item = G.undoStack.pop();
      snap = item;
      if (item.turn === G.humanSide) break;
    }
  }
  if (!snap) { onStateChanged(); return; }
  while (G.history.length > G.undoStack.length) G.history.pop();
  G.undos[requester] = Math.max(0, G.undos[requester] - 1);

  G.board = snap.board.slice(); G.prevBoard = null; G.ids = snap.ids.slice(); G.prevIds = null; G.turn = snap.turn; G.quiet = snap.quiet;
  G.lastMove = snap.lastMove; G.result = snap.result; G.resultShownFor = -1;
  G.selected = null; G.route = Engine.emptyRoute();
  G.legal = Engine.generateMoves(G.board, G.turn, G.variant);
  G.thinking = false; G.anim = null;
  G.moveId++;
  saveGame();
  onStateChanged();
  if (!G.twoPlayers && G.result === 0 && G.turn === -G.humanSide && G.legal.length > 0) aiMove();
}

function hintSquares() {
  var sel = G.selected, base = [];
  if (sel !== null) {
    if (G.route.pendingFinal !== null || G.route.waypoints.length > 0) base = Engine.routeHints(G.legal, sel, G.route);
    else G.legal.forEach(function (m) { if (m.path[0] === sel && base.indexOf(m.path[m.path.length - 1]) < 0) base.push(m.path[m.path.length - 1]); });
  }
  var sug = G.suggested;
  if (sug && sug.path[0] === sel && base.indexOf(sug.path[sug.path.length - 1]) < 0) base = base.concat([sug.path[sug.path.length - 1]]);
  return base;
}

/** Нажатие на клетку. Возвращает true, если выбрана новая шашка. */
function onTap(idx) {
  if (!isHumanTurn() || G.thinking || G.result !== 0) return false;
  var side = G.twoPlayers ? G.turn : G.humanSide;
  var sel = G.selected;
  if (sel !== null) {
    var r = Engine.routeTap(G.legal, sel, G.route, idx);
    if (r.type === 'play') { play(r.move); return false; }
    if (r.type === 'ask') { G.route = r.state; drawBoard(); return false; }
  }
  var hasCapture = G.legal.some(function (m) { return m.captured.length > 0; });
  var canSelect = G.board[idx] * side > 0 && G.legal.some(function (m) { return m.path[0] === idx && (!hasCapture || m.captured.length > 0); });
  var next = canSelect ? idx : null;
  var picked = next !== null && next !== sel;
  if (G.suggested && next !== G.suggested.path[0]) G.suggested = null;
  G.selected = next; G.route = Engine.emptyRoute();
  onStateChanged();
  return picked;
}

/* ---------- Сохранение ---------- */
function encMove(m) { return m.path.join('.') + ':' + m.captured.join('.'); }
function saveGame() {
  saveJSON('wc.game', {
    started: G.started, variant: G.variant, twoPlayers: G.twoPlayers, humanSide: G.humanSide,
    history: G.history.map(encMove), hints: G.hints, undos: G.undos, elapsed: Math.floor(G.elapsedMs / 1000)
  });
}
function restoreGame() {
  var sv = loadJSON('wc.game', null);
  if (!sv || typeof sv !== 'object' || !sv.started) return;
  try {
    G.variant = VARIANT_LIST.indexOf(sv.variant) >= 0 ? sv.variant : 'RUSSIAN';
    G.twoPlayers = !!sv.twoPlayers;
    G.humanSide = sv.humanSide === -1 ? -1 : 1;
    G.undoStack = []; G.history = [];
    resetPosition();
    var hist = Array.isArray(sv.history) ? sv.history : [];
    hist.some(function (enc) {
      if (typeof enc !== 'string') return true;
      var parts = enc.split(':');
      var path = parts[0].split('.').map(Number);
      var cap = parts[1] ? parts[1].split('.').map(Number) : [];
      var found = G.legal.filter(function (m) { return m.path.join() === path.join() && m.captured.join() === cap.join(); })[0];
      if (!found) return true; // дальше ходы не совпали с правилами — останавливаемся на последнем верном
      commitMove(found); G.history.push(found);
      return false;
    });
    G.prevBoard = null; G.prevIds = null; G.anim = null;
    var life = function (obj, key) {
      var v = obj && typeof obj === 'object' ? Number(obj[key]) : NaN;
      return isFinite(v) ? Math.max(0, Math.min(MAX_LIFELINES, Math.floor(v))) : MAX_LIFELINES;
    };
    G.hints = { 1: life(sv.hints, 1), '-1': life(sv.hints, '-1') };
    G.undos = { 1: life(sv.undos, 1), '-1': life(sv.undos, '-1') };
    var el = Number(sv.elapsed);
    G.elapsedMs = isFinite(el) ? Math.max(0, Math.floor(el)) * 1000 : 0;
    G.started = true;
    G.resultShownFor = G.result !== 0 ? G.moveId : -1;
  } catch (e) {
    // сохранение повреждено: начинаем с чистого листа, но игра запускается
    G.started = false; G.undoStack = []; G.history = [];
    G.hints = { 1: MAX_LIFELINES, '-1': MAX_LIFELINES }; G.undos = { 1: MAX_LIFELINES, '-1': MAX_LIFELINES };
    G.elapsedMs = 0; G.twoPlayers = false; G.humanSide = 1; G.variant = 'RUSSIAN';
    resetPosition();
  }
}

/* ================= Отрисовка доски ================= */
var SHATTER_MS = 380;
var boardCanvas = null, bctx = null, boardPx = 0, rafId = 0;

function mountBoard(canvas) {
  boardCanvas = canvas; bctx = canvas.getContext('2d');
  boardCanvas.addEventListener('pointerdown', function (e) {
    var rect = boardCanvas.getBoundingClientRect();
    var w = rect.width, f = w * Draw.BOARD_FRAME, cell = (w - 2 * f) / 8;
    var x = e.clientX - rect.left - f, y = e.clientY - rect.top - f;
    if (x < 0 || y < 0 || x >= cell * 8 || y >= cell * 8) return;
    var shown = Math.floor(y / cell) * 8 + Math.floor(x / cell);
    var picked = onTap(flipBoard() ? 63 - shown : shown);
    if (picked) buzz(12);
  });
}

function sizeBoard() {
  if (!boardCanvas) return;
  var wrap = boardCanvas.parentElement, game = wrap.parentElement;
  var land = window.matchMedia('(orientation: landscape) and (min-aspect-ratio: 11/10)').matches;
  var cs = getComputedStyle(game);
  var padV = parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom);
  var padH = parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight);
  var trayModeChanged = false;
  if (land) {
    if (game.classList.contains('tr2')) { game.classList.remove('tr2'); trayModeChanged = true; }
    // альбом: доска по центру на всю высоту, по бокам остаётся место под лотки и кнопки
    var colGap = parseFloat(cs.columnGap) || 0;
    var s0 = Math.min(game.clientHeight - padV, game.clientWidth - padH - 2 * 190 - 2 * colGap, 760);
    s0 = Math.floor(Math.max(120, s0));
    wrap.style.width = s0 + 'px'; wrap.style.height = s0 + 'px';
  } else {
    // портрет: доска занимает всё место, которое остаётся после панели и лотков
    var q = function (sel) { var el = game.querySelector(sel); return el ? el.offsetHeight : 0; };
    var gap = parseFloat(cs.rowGap) || 0;
    var availW = game.clientWidth - padH;
    var fit = function () {
      var used = Math.max(q('.timer'), q('.actions')) + q('.status') + q('.tray.t1') + q('.tray.t2');
      return Math.floor(Math.max(60, Math.min(availW, game.clientHeight - padV - used - gap * 4, 620)));
    };
    wrap.style.width = '';
    // Лотки в два ряда по 6 (как в Android) берём только там, где доска при этом всё равно
    // получается во всю ширину (высокий узкий экран). Иначе — один ряд, чтобы доска была крупнее.
    var hadTwo = game.classList.contains('tr2');
    game.classList.add('tr2');
    var sTwo = fit(), want = Math.floor(Math.min(availW, 620));
    var useTwo = sTwo >= want - 1;
    if (!useTwo) game.classList.remove('tr2');
    trayModeChanged = hadTwo !== useTwo;
    wrap.style.height = (useTwo ? sTwo : fit()) + 'px';
  }
  var s = Math.floor(Math.min(wrap.clientWidth, wrap.clientHeight));
  if (s < 60) return;
  var dpr = Math.min(window.devicePixelRatio || 1, 3);
  boardPx = Math.round(s * dpr);
  boardCanvas.style.width = s + 'px'; boardCanvas.style.height = s + 'px';
  boardCanvas.style.left = Math.round((wrap.clientWidth - s) / 2) + 'px';
  boardCanvas.style.top = Math.round((wrap.clientHeight - s) / 2) + 'px';
  boardCanvas.width = boardPx; boardCanvas.height = boardPx;
  drawBoard();
  if (trayModeChanged && typeof updateTrays === 'function') updateTrays();
}

function captureFraction(m, idx) {
  var done = 0, total = Engine.moveLength(m);
  for (var i = 0; i + 1 < m.path.length; i++) {
    var a = m.path[i], b = m.path[i + 1];
    var dr = Math.sign(((b / 8) | 0) - ((a / 8) | 0)), dc = Math.sign(b % 8 - a % 8), d = Engine.cheb(a, b);
    for (var k = 1; k <= d; k++) {
      if ((((a / 8) | 0) + dr * k) * 8 + (a % 8 + dc * k) === idx) return (done + k) / total;
    }
    done += d;
  }
  return 1;
}
function movingPos(m, t) { // клетка (строка, столбец) с дробной частью
  var remain = t * Engine.moveLength(m);
  for (var i = 0; i + 1 < m.path.length; i++) {
    var a = m.path[i], b = m.path[i + 1], d = Engine.cheb(a, b);
    if (remain <= d) {
      var k = d === 0 ? 0 : remain / d;
      return [((a / 8) | 0) + (((b / 8) | 0) - ((a / 8) | 0)) * k, a % 8 + (b % 8 - a % 8) * k];
    }
    remain -= d;
  }
  var to = m.path[m.path.length - 1];
  return [(to / 8) | 0, to % 8];
}
function ease(t) { return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2; }

function drawBoard() {
  if (!bctx || !boardPx) return;
  var ctx = bctx, px = boardPx;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, px, px);
  var bimg = Draw.boardImage(S.boardStyle);
  if (bimg) ctx.drawImage(bimg, 0, 0, px, px);
  else { ctx.fillStyle = '#3a1f10'; ctx.fillRect(0, 0, px, px); }
  // у досок с закруглёнными углами скругляем и контур/тень холста
  boardCanvas.style.borderRadius = (S.boardStyle === 'WALNUT' || S.boardStyle === 'NAVY_MAPLE') ? '3.2%' : '0';
  var flip = flipBoard();
  var f = px * Draw.BOARD_FRAME, cell = (px - 2 * f) / 8;
  function disp(i) { return flip ? 63 - i : i; }
  function tl(i) { var d = disp(i); return [f + (d % 8) * cell, f + ((d / 8) | 0) * cell]; }
  function ctr(i) { var d = disp(i); return [f + (d % 8 + 0.5) * cell, f + (((d / 8) | 0) + 0.5) * cell]; }

  var anim = G.anim, now = performance.now();
  var elapsed = anim ? now - anim.t0 : 0;
  var t = anim ? Math.min(1, elapsed / anim.dur) : 1;
  var moving = anim && t < 1;

  // подсветка последнего хода, подсказки и выбранной шашки
  if (G.lastMove) G.lastMove.path.forEach(function (i) { var p = tl(i); ctx.fillStyle = 'rgba(255,213,79,0.20)'; ctx.fillRect(p[0], p[1], cell, cell); });
  var sug = G.suggested;
  if (sug && G.selected === null) { var q = tl(sug.path[0]); ctx.fillStyle = 'rgba(255,183,77,0.34)'; ctx.fillRect(q[0], q[1], cell, cell); }
  if (G.selected !== null) { var s0 = tl(G.selected); ctx.fillStyle = 'rgba(102,187,106,0.38)'; ctx.fillRect(s0[0], s0[1], cell, cell); }

  var hiddenTo = moving ? anim.m.path[anim.m.path.length - 1] : -1;
  for (var pos = 0; pos < 64; pos++) {
    var p = G.board[pos];
    if (!p || pos === hiddenTo) continue;
    var c = ctr(pos); Draw.drawPiece(ctx, c[0], c[1], cell, p, 0, undefined, G.ids[pos]);
  }
  if (anim) {
    // шашки, которые ещё не побиты, стоят на месте
    anim.m.captured.forEach(function (idx) {
      var capT = captureFraction(anim.m, idx) * anim.dur;
      if (elapsed < capT) { var c = ctr(idx); Draw.drawPiece(ctx, c[0], c[1], cell, anim.prev[idx], 0, undefined, anim.prevIds[idx]); }
    });
    if (moving) {
      var rc = movingPos(anim.m, ease(t));
      var rr = flip ? 7 - rc[0] : rc[0], cc = flip ? 7 - rc[1] : rc[1];
      Draw.drawPiece(ctx, f + (cc + 0.5) * cell, f + (rr + 0.5) * cell, cell, anim.prev[anim.m.path[0]], Math.sin(Math.PI * t), undefined, anim.prevIds[anim.m.path[0]]);
    }
    // побитые шашки разлетаются осколками (поверх всего, как в Android)
    anim.m.captured.forEach(function (idx) {
      var capT = captureFraction(anim.m, idx) * anim.dur;
      var p = (elapsed - capT) / SHATTER_MS;
      if (p >= 0 && p < 1) { var c = ctr(idx); Draw.drawShatter(ctx, c[0], c[1], cell, anim.prev[idx], anim.prevIds[idx], p, G.moveId * 31 + idx); }
    });
  }
  // точки возможных ходов
  var routeChoice = G.route.pendingFinal !== null;
  hintSquares().forEach(function (target) {
    var c = ctr(target);
    if (sug && sug.path[sug.path.length - 1] === target) {
      ctx.globalAlpha = 0.92; ctx.fillStyle = '#FFCA28'; ctx.beginPath(); ctx.arc(c[0], c[1], cell * 0.23, 0, 7); ctx.fill();
      ctx.globalAlpha = 0.85; ctx.lineWidth = cell * 0.03; ctx.strokeStyle = '#3E2208'; ctx.stroke();
      ctx.globalAlpha = 0.95; ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(c[0], c[1], cell * 0.08, 0, 7); ctx.fill();
      ctx.globalAlpha = 1;
    } else {
      ctx.globalAlpha = 0.8; ctx.fillStyle = routeChoice ? '#FFB74D' : '#66BB6A'; ctx.beginPath(); ctx.arc(c[0], c[1], cell * 0.17, 0, 7); ctx.fill();
      ctx.globalAlpha = 0.55; ctx.lineWidth = cell * 0.02; ctx.strokeStyle = '#fff'; ctx.stroke();
      ctx.globalAlpha = 1;
    }
  });
}

function requestLoop() { if (!rafId) rafId = requestAnimationFrame(loop); }
function loop() {
  rafId = 0;
  var a = G.anim;
  if (a) {
    var el = performance.now() - a.t0;
    // звуки взятий — в момент, когда шашка проходит мимо побитой
    a.m.captured.forEach(function (idx) {
      if (!a.capDone[idx] && el >= captureFraction(a.m, idx) * a.dur) { a.capDone[idx] = true; Snd.capture(); buzz(30); }
    });
    if (!a.moveDone && el >= a.dur) {
      a.moveDone = true; Snd.move(); if (a.promoted) Snd.damka();
      if (typeof onAnimStep === 'function') onAnimStep();
    }
    drawBoard();
    if (el >= a.dur + 400) { G.anim = null; drawBoard(); if (typeof onAnimStep === 'function') onAnimStep(); }
    else requestLoop();
  } else drawBoard();
}

/* ---------- Лотки взятых шашек ---------- */
function drawTray(canvas, piece, count, capacity) {
  var dpr = Math.min(window.devicePixelRatio || 1, 3);
  var w = canvas.clientWidth, hgt = canvas.clientHeight;
  if (!w || !hgt) return;
  canvas.width = Math.round(w * dpr); canvas.height = Math.round(hgt * dpr);
  var ctx = canvas.getContext('2d'); ctx.scale(dpr, dpr);
  ctx.clearRect(0, 0, w, hgt);
  // выбираем раскладку в один или два ряда, где шашки получаются крупнее
  var best = null;
  for (var rows = 1; rows <= 2; rows++) {
    var cols = Math.ceil(capacity / rows), slot = Math.min((w - 8) / cols, hgt / rows);
    if (!best || slot > best.slot * 1.05) best = { rows: rows, cols: cols, slot: slot };
  }
  var d = best.slot / 0.86 * 0.9;
  var startX = (w - best.slot * best.cols) / 2, startY = (hgt - best.slot * best.rows) / 2;
  for (var i = 0; i < Math.min(count, capacity); i++) {
    var rr = Math.floor(i / best.cols), cc = i % best.cols;
    Draw.drawPiece(ctx, startX + best.slot * (cc + 0.5), startY + best.slot * (rr + 0.5), d, piece, 0, undefined, i);
  }
}
