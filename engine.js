/*
 * Движок шашек: правила четырёх версий, бот и выбор маршрута при неоднозначных взятиях.
 * Перенос из Checkers.kt и Routes.kt. Работает и в странице, и в Web Worker.
 *
 * Доска: массив из 64 чисел, индекс = row * 8 + col, row 0 — верх, row 7 — низ.
 *   0 пусто, 1 белая шашка, 2 белая дамка, -1 чёрная шашка, -2 чёрная дамка.
 * Белые стоят внизу и ходят вверх.
 * Ход: { path: [клетки], captured: [клетки] }.
 */
(function (root) {
  'use strict';

  var RUSSIAN = 'RUSSIAN', ENGLISH = 'ENGLISH', BRAZILIAN = 'BRAZILIAN', TURKISH = 'TURKISH';

  var VARIANTS = {
    RUSSIAN: { piecesPerSide: 12, quietLimitPlies: 30 },
    ENGLISH: { piecesPerSide: 12, quietLimitPlies: 80 },
    BRAZILIAN: { piecesPerSide: 12, quietLimitPlies: 40 },
    TURKISH: { piecesPerSide: 16, quietLimitPlies: 32 }
  };

  var DIAG = [[-1, -1], [-1, 1], [1, -1], [1, 1]];
  var ORTHO = [[-1, 0], [1, 0], [0, -1], [0, 1]];

  function inBoard(r, c) { return r >= 0 && r <= 7 && c >= 0 && c <= 7; }
  function promoRow(side) { return side > 0 ? 0 : 7; }
  function sign(x) { return x > 0 ? 1 : x < 0 ? -1 : 0; }
  function cheb(a, b) {
    return Math.max(Math.abs(((a / 8) | 0) - ((b / 8) | 0)), Math.abs(a % 8 - b % 8));
  }
  function moveLength(m) {
    var n = 0;
    for (var i = 0; i + 1 < m.path.length; i++) n += cheb(m.path[i], m.path[i + 1]);
    return n;
  }
  function animationMillis(m) { return Math.min(110 + moveLength(m) * 65, 650); }

  function flyingKings(v) { return v !== ENGLISH; }
  function kingDirs(v) { return v === TURKISH ? ORTHO : DIAG; }
  function manMoveDirs(v, side) {
    return v === TURKISH ? [[-side, 0], [0, -1], [0, 1]] : [[-side, -1], [-side, 1]];
  }
  function manCaptureDirs(v, side) {
    return (v === RUSSIAN || v === BRAZILIAN) ? DIAG : manMoveDirs(v, side);
  }
  function majorityRule(v) { return v === BRAZILIAN || v === TURKISH; }
  function removeImmediately(v) { return v === TURKISH; }

  function initialBoard(v) {
    var b = new Array(64).fill(0), r, c;
    if (v === TURKISH) {
      for (c = 0; c < 8; c++) {
        b[1 * 8 + c] = -1; b[2 * 8 + c] = -1;
        b[5 * 8 + c] = 1; b[6 * 8 + c] = 1;
      }
    } else {
      for (r = 0; r < 8; r++) for (c = 0; c < 8; c++) if ((r + c) % 2 === 1) {
        if (r < 3) b[r * 8 + c] = -1; else if (r > 4) b[r * 8 + c] = 1;
      }
    }
    return b;
  }

  function capturesFrom(v, b, pos, piece, captured, path, out, lastDr, lastDc) {
    var side = sign(piece);
    var r0 = (pos / 8) | 0, c0 = pos % 8;
    var isKing = Math.abs(piece) === 2;
    var immediate = removeImmediately(v);
    var noUturn = v === TURKISH && (lastDr !== 0 || lastDc !== 0);
    var i, d, r, c, mid, saved;

    if (isKing && flyingKings(v)) {
      var kd = kingDirs(v);
      for (i = 0; i < kd.length; i++) {
        d = kd[i];
        if (noUturn && d[0] === -lastDr && d[1] === -lastDc) continue;
        r = r0 + d[0]; c = c0 + d[1];
        while (inBoard(r, c) && b[r * 8 + c] === 0) { r += d[0]; c += d[1]; }
        if (!inBoard(r, c)) continue;
        mid = r * 8 + c;
        if (b[mid] * side >= 0 || captured.indexOf(mid) >= 0) continue;
        var lands = [];
        var rr = r + d[0], cc = c + d[1];
        while (inBoard(rr, cc) && b[rr * 8 + cc] === 0) { lands.push(rr * 8 + cc); rr += d[0]; cc += d[1]; }
        if (lands.length === 0) continue;
        saved = b[mid];
        if (immediate) b[mid] = 0;
        var results = [];
        for (var li = 0; li < lands.length; li++) {
          var sub = [];
          capturesFrom(v, b, lands[li], piece, captured.concat([mid]), path.concat([lands[li]]), sub, d[0], d[1]);
          results.push({ l: lands[li], sub: sub });
        }
        if (immediate) b[mid] = saved;
        var continuing = results.filter(function (x) { return x.sub.length > 0; });
        var k;
        if (continuing.length > 0) {
          for (k = 0; k < continuing.length; k++) for (var q = 0; q < continuing[k].sub.length; q++) out.push(continuing[k].sub[q]);
        } else {
          for (k = 0; k < lands.length; k++) out.push({ path: path.concat([lands[k]]), captured: captured.concat([mid]) });
        }
      }
    } else {
      var dirs = isKing ? kingDirs(v) : manCaptureDirs(v, side);
      for (i = 0; i < dirs.length; i++) {
        d = dirs[i];
        if (noUturn && d[0] === -lastDr && d[1] === -lastDc) continue;
        var r2 = r0 + 2 * d[0], c2 = c0 + 2 * d[1];
        if (!inBoard(r2, c2)) continue;
        mid = (r0 + d[0]) * 8 + (c0 + d[1]);
        var land = r2 * 8 + c2;
        if (b[mid] * side >= 0 || captured.indexOf(mid) >= 0 || b[land] !== 0) continue;

        var newPiece = piece, stop = false;
        if (!isKing && r2 === promoRow(side)) {
          if (v === RUSSIAN) newPiece = 2 * side;   // сразу дамка и бьёт дальше как дамка
          else if (v === ENGLISH) stop = true;      // ход заканчивается
          // бразильские и турецкие: продолжает как простая шашка
        }
        saved = b[mid];
        if (immediate) b[mid] = 0;
        var sub2 = [];
        if (!stop) capturesFrom(v, b, land, newPiece, captured.concat([mid]), path.concat([land]), sub2, d[0], d[1]);
        if (immediate) b[mid] = saved;
        if (sub2.length === 0) out.push({ path: path.concat([land]), captured: captured.concat([mid]) });
        else for (var z = 0; z < sub2.length; z++) out.push(sub2[z]);
      }
    }
  }

  function generateMoves(board, side, v) {
    var b = board.slice();
    var captures = [];
    var pos, piece;
    for (pos = 0; pos < 64; pos++) {
      piece = b[pos];
      if (piece * side > 0) {
        b[pos] = 0;
        capturesFrom(v, b, pos, piece, [], [pos], captures, 0, 0);
        b[pos] = piece;
      }
    }
    if (captures.length > 0) {
      var pool = captures;
      if (majorityRule(v)) {
        var most = 0;
        captures.forEach(function (m) { if (m.captured.length > most) most = m.captured.length; });
        pool = captures.filter(function (m) { return m.captured.length === most; });
      }
      var seen = {}, res = [];
      pool.forEach(function (m) {
        var key = m.captured.join(',') + '|' + m.path[m.path.length - 1];
        if (!seen[key]) { seen[key] = 1; res.push(m); }
      });
      return res;
    }

    var moves = [];
    for (pos = 0; pos < 64; pos++) {
      piece = b[pos];
      if (piece * side <= 0) continue;
      var r0 = (pos / 8) | 0, c0 = pos % 8, r, c, j, d;
      if (Math.abs(piece) === 1) {
        var md = manMoveDirs(v, side);
        for (j = 0; j < md.length; j++) {
          d = md[j]; r = r0 + d[0]; c = c0 + d[1];
          if (inBoard(r, c) && b[r * 8 + c] === 0) moves.push({ path: [pos, r * 8 + c], captured: [] });
        }
      } else if (flyingKings(v)) {
        var fd = kingDirs(v);
        for (j = 0; j < fd.length; j++) {
          d = fd[j]; r = r0 + d[0]; c = c0 + d[1];
          while (inBoard(r, c) && b[r * 8 + c] === 0) {
            moves.push({ path: [pos, r * 8 + c], captured: [] });
            r += d[0]; c += d[1];
          }
        }
      } else {
        var sd = kingDirs(v);
        for (j = 0; j < sd.length; j++) {
          d = sd[j]; r = r0 + d[0]; c = c0 + d[1];
          if (inBoard(r, c) && b[r * 8 + c] === 0) moves.push({ path: [pos, r * 8 + c], captured: [] });
        }
      }
    }
    return moves;
  }

  function apply(board, m, v) {
    var nb = board.slice();
    var from = m.path[0], to = m.path[m.path.length - 1];
    var piece = nb[from];
    var side = sign(piece);
    nb[from] = 0;
    m.captured.forEach(function (x) { nb[x] = 0; });
    if (Math.abs(piece) === 1) {
      var promo = promoRow(side);
      var promote = v === RUSSIAN
        ? m.path.some(function (x) { return ((x / 8) | 0) === promo; })
        : ((to / 8) | 0) === promo;
      if (promote) piece = 2 * side;
    }
    nb[to] = piece;
    return nb;
  }

  /* ---------------- Бот ---------------- */
  var INF = 1000000;

  function config(level, v) {
    if (level === 1) return { depth: 1, randomMoveChance: 0.45, noise: 30, extend: false };
    if (level === 2) return { depth: 3, randomMoveChance: 0.10, noise: 12, extend: false };
    return { depth: v === TURKISH ? 5 : 6, randomMoveChance: 0, noise: 0, extend: true };
  }

  function evaluate(b, v) {
    var kingValue = v === ENGLISH ? 180 : 320;
    var score = 0;
    for (var pos = 0; pos < 64; pos++) {
      var p = b[pos];
      if (p === 0) continue;
      var r = (pos / 8) | 0, c = pos % 8, side = sign(p);
      var value = Math.abs(p) === 2 ? kingValue : 100 + (side > 0 ? 7 - r : r) * 5;
      if (r >= 2 && r <= 5 && c >= 2 && c <= 5) value += 3;
      score += side * value;
    }
    return score;
  }

  function byCapturesDesc(a, b) { return b.captured.length - a.captured.length; }

  function negamax(b, side, depth, alpha, beta, extend, v) {
    var raw = generateMoves(b, side, v);
    if (raw.length === 0) return -10000 - Math.max(depth, 0);
    var moves = raw.slice().sort(byCapturesDesc);
    if (depth <= 0 && (!extend || moves[0].captured.length === 0 || depth < -2)) return evaluate(b, v) * side;
    var a = alpha, best = -INF;
    for (var i = 0; i < moves.length; i++) {
      var s = -negamax(apply(b, moves[i], v), -side, depth - 1, -beta, -a, extend, v);
      if (s > best) best = s;
      if (best > a) a = best;
      if (a >= beta) break;
    }
    return best;
  }

  function shuffled(arr) {
    var a = arr.slice();
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }

  /** forHint = true — без случайных ходов и шума: бот ищет лучший ход. */
  function bestMove(board, side, level, v, forHint) {
    var base = config(level, v);
    var cfg = forHint ? { depth: base.depth, randomMoveChance: 0, noise: 0, extend: base.extend } : base;
    var all = generateMoves(board, side, v);
    if (all.length === 0) return null;
    if (all.length === 1) return all[0];
    if (cfg.randomMoveChance > 0 && Math.random() < cfg.randomMoveChance) {
      return all[Math.floor(Math.random() * all.length)];
    }
    var moves = shuffled(all).sort(byCapturesDesc);
    var best = moves[0], bestScore = -INF, alpha = -INF;
    for (var i = 0; i < moves.length; i++) {
      var s = -negamax(apply(board, moves[i], v), -side, cfg.depth - 1, -INF, -alpha, cfg.extend, v);
      var scored = cfg.noise > 0 ? s + Math.floor(Math.random() * (2 * cfg.noise + 1)) - cfg.noise : s;
      if (scored > bestScore) { bestScore = scored; best = moves[i]; }
      alpha = cfg.noise > 0 ? -INF : Math.max(alpha, s);
    }
    return best;
  }

  /* ------------- Выбор маршрута (Routes.kt) ------------- */
  function emptyRoute() { return { waypoints: [], pendingFinal: null }; }

  function matches(m, from, wps) {
    if (m.path[0] !== from || m.path.length <= wps.length) return false;
    for (var i = 0; i < wps.length; i++) if (m.path[i + 1] !== wps[i]) return false;
    return true;
  }
  function last(m) { return m.path[m.path.length - 1]; }
  function candidates(moves, from, st) {
    return moves.filter(function (m) { return matches(m, from, st.waypoints); });
  }
  function nextSquares(ex, k) {
    var res = [];
    ex.forEach(function (m) {
      var x = m.path[k + 1];
      if (x !== undefined && res.indexOf(x) < 0) res.push(x);
    });
    return res;
  }
  function routeHints(moves, from, st) {
    var cands = candidates(moves, from, st);
    if (st.pendingFinal === null) {
      var res = [];
      cands.forEach(function (m) { if (res.indexOf(last(m)) < 0) res.push(last(m)); });
      return res;
    }
    var pf = st.pendingFinal;
    return nextSquares(cands.filter(function (m) { return last(m) === pf; }), st.waypoints.length);
  }
  function resolve(moves, from, start) {
    var pf = start.pendingFinal;
    if (pf === null) return { type: 'none' };
    var wps = start.waypoints;
    for (;;) {
      var ex = moves.filter(function (m) { return matches(m, from, wps) && last(m) === pf; });
      if (ex.length === 0) return { type: 'none' };
      var exact = ex.filter(function (m) { return m.path.length === wps.length + 1; })[0];
      if (exact) return { type: 'play', move: exact };
      if (ex.length === 1) return { type: 'play', move: ex[0] };
      var next = nextSquares(ex, wps.length);
      if (next.length === 1) { wps = wps.concat([next[0]]); continue; }
      return { type: 'ask', state: { waypoints: wps, pendingFinal: pf } };
    }
  }
  /** Результат: {type:'play',move} | {type:'ask',state} | {type:'none'} */
  function routeTap(moves, from, st, idx) {
    var pf = st.pendingFinal;
    if (pf !== null) {
      var ex0 = candidates(moves, from, st).filter(function (m) { return last(m) === pf; });
      if (nextSquares(ex0, st.waypoints.length).indexOf(idx) >= 0) {
        return resolve(moves, from, { waypoints: st.waypoints.concat([idx]), pendingFinal: pf });
      }
      return routeTap(moves, from, emptyRoute(), idx);
    }
    var ex = candidates(moves, from, st).filter(function (m) { return last(m) === idx; });
    if (ex.length === 0) return { type: 'none' };
    if (ex.length === 1) return { type: 'play', move: ex[0] };
    return resolve(moves, from, { waypoints: [], pendingFinal: idx });
  }

  root.Engine = {
    VARIANTS: VARIANTS,
    initialBoard: initialBoard,
    generateMoves: generateMoves,
    apply: apply,
    bestMove: bestMove,
    cheb: cheb,
    moveLength: moveLength,
    animationMillis: animationMillis,
    emptyRoute: emptyRoute,
    routeHints: routeHints,
    routeTap: routeTap
  };
})(typeof self !== 'undefined' ? self : this);
