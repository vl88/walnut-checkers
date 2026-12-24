/*
 * Рисование: доски, шашки и фоны берутся из картинок вашего Android-проекта (папка img/).
 * Пока картинка не загрузилась, шашка рисуется программно, так что игра не «мигает» пустотой.
 */
(function (root) {
  'use strict';

  var BOARD_FRAME = 0.055; // доля стороны доски, занимаемая рамкой (в картинках досок рамка с подписями уже нарисована)
  var DIR = 'img/';

  var BOARD_FILES = {
    WALNUT: 'board_walnut.webp', NAVY_MAPLE: 'board_navy.webp', GREEN_MARBLE: 'board_green.webp',
    GOLD_EBONY: 'board_gold.webp', BURGUNDY_PARCHMENT: 'board_burgundy.webp'
  };
  // mode: cover — картинка на весь экран; tile — зеркальная плитка (как TileMode.Mirror на Android)
  var TABLES = {
    WALNUT: { src: 'table_walnut.jpg', mode: 'cover', shade: 0 },
    GREEN_FELT: { src: 'felt.jpg', mode: 'tile', size: 384, shade: 0.28 },
    BLACK_MARBLE: { src: 'table_marble.jpg', mode: 'cover', shade: 0 },
    MALACHITE: { src: 'table_onyx.jpg', mode: 'cover', shade: 0 },
    BLACK_WOOD: { src: 'table_ebony.jpg', mode: 'cover', shade: 0 },
    BURGUNDY: { src: 'table_burgundy.jpg', mode: 'cover', shade: 0 }
  };
  var PIECE_FILES = {
    w: ['piece_w1.webp', 'piece_w2.webp', 'piece_w3.webp'],
    b: ['piece_b1.webp', 'piece_b2.webp', 'piece_b3.webp']
  };

  var cache = {}, listeners = [];
  function assetUrl(file) { return DIR + file; }

  function load(file) {
    var im = cache[file];
    if (im) return im;
    im = new Image();
    im.onload = function () { listeners.forEach(function (fn) { fn(file); }); };
    im.src = DIR + file;
    cache[file] = im;
    return im;
  }
  function ready(im) { return im && im.complete && im.naturalWidth > 0; }
  function onLoad(fn) { listeners.push(fn); }

  /** Загрузить шашки и нужную доску заранее. */
  function preload(boardStyle) {
    var files = PIECE_FILES.w.concat(PIECE_FILES.b);
    if (boardStyle) files.push(BOARD_FILES[boardStyle]);
    return Promise.all(files.map(function (f) {
      var im = load(f);
      return ready(im) ? 1 : new Promise(function (res) { im.addEventListener('load', res); im.addEventListener('error', res); });
    }));
  }

  function boardImage(style) {
    var im = load(BOARD_FILES[style] || BOARD_FILES.WALNUT);
    return ready(im) ? im : null;
  }
  function pieceImage(white, id) {
    var list = white ? PIECE_FILES.w : PIECE_FILES.b;
    var im = load(list[((id | 0) % list.length + list.length) % list.length]);
    return ready(im) ? im : null;
  }

  /**
   * piece: 1/-1 простая, 2/-2 дамка; d — размер клетки; lift 0..1 — «поднятая» шашка при ходе;
   * alpha — прозрачность (исчезающая побитая шашка); id — номер картинки шашки (0..2).
   */
  function drawPiece(ctx, x, y, d, piece, lift, alpha, id) {
    lift = lift || 0;
    var white = piece > 0, king = Math.abs(piece) === 2;
    var diam = d * 0.86 * (1 + 0.14 * lift), r = diam / 2;
    ctx.save();
    if (alpha !== undefined && alpha < 1) ctx.globalAlpha = Math.max(0, alpha);

    // тень на доске
    var sy = y + d * (0.07 + 0.07 * lift);
    var sh = ctx.createRadialGradient(x + d * 0.02, sy, r * 0.25, x + d * 0.02, sy, r * 1.18);
    sh.addColorStop(0, 'rgba(0,0,0,' + (0.5 - 0.14 * lift) + ')');
    sh.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = sh;
    ctx.beginPath(); ctx.ellipse(x + d * 0.02, sy, r * 1.15, r * 1.02, 0, 0, Math.PI * 2); ctx.fill();

    var cy = y - lift * d * 0.07;
    var im = pieceImage(white, id);
    if (im) {
      var s = diam * 160 / 156; // в картинке диск занимает 156 из 160 пикселей
      ctx.drawImage(im, x - s / 2, cy - s / 2, s, s);
    } else {
      proceduralPiece(ctx, x, cy, r, white);
    }
    if (king) drawCrown(ctx, x, cy, r * 0.74, white);
    ctx.restore();
  }

  // запасная отрисовка, пока картинки шашек не загрузились
  function proceduralPiece(ctx, x, y, r, white) {
    var g = ctx.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.1, x, y, r * 1.05);
    if (white) { g.addColorStop(0, '#FFFBEF'); g.addColorStop(0.55, '#EADBB4'); g.addColorStop(1, '#BDA66F'); }
    else { g.addColorStop(0, '#6a574d'); g.addColorStop(0.5, '#2b2220'); g.addColorStop(1, '#0c0807'); }
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
  }

  function drawCrown(ctx, x, y, s, white) {
    var w = s * 1.15, h = s * 0.85, left = x - w / 2, right = x + w / 2, top = y - h * 0.55, bottom = y + h * 0.45;
    ctx.beginPath();
    ctx.moveTo(left, bottom);
    ctx.lineTo(left - w * 0.06, top + h * 0.15);
    ctx.lineTo(left + w * 0.26, y - h * 0.05);
    ctx.lineTo(x, top);
    ctx.lineTo(right - w * 0.26, y - h * 0.05);
    ctx.lineTo(right + w * 0.06, top + h * 0.15);
    ctx.lineTo(right, bottom);
    ctx.closePath();
    var g = ctx.createLinearGradient(0, top, 0, bottom);
    g.addColorStop(0, '#FFE9A8'); g.addColorStop(0.5, '#E2AD43'); g.addColorStop(1, '#8D6420');
    ctx.fillStyle = g;
    ctx.fill();
    ctx.lineWidth = Math.max(1, s * 0.08);
    ctx.strokeStyle = white ? 'rgba(80,52,14,0.85)' : 'rgba(0,0,0,0.85)';
    ctx.lineJoin = 'round';
    ctx.stroke();
    ctx.fillStyle = 'rgba(0,0,0,0.30)';
    ctx.fillRect(left, bottom - h * 0.16, w, h * 0.16);
  }

  /* ---------- Разлёт осколков при взятии (перенос drawShatter из Drawing.kt) ---------- */
  function mulberry(seed) {
    var a = seed | 0;
    return function () {
      a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  var SPRITE_VISIBLE = 0.965;

  /**
   * Шашка раскалывается на 7 секторов, каждый разлетается со своей скоростью и вращением и затухает.
   * p — ход эффекта от 0 до 1, seed — чтобы осколки у каждой шашки летели по-своему.
   */
  function drawShatter(ctx, cx, cy, cell, piece, id, p, seed) {
    if (!piece) return;
    var isKing = Math.abs(piece) === 2, white = piece > 0;
    var im = pieceImage(white, id);
    var dia = cell * 0.86, r = dia / 2;
    var pe = 1 - (1 - p) * (1 - p);
    var alpha = Math.min(1, Math.max(0, 1 - p * p));
    var TWO_PI = Math.PI * 2;

    if (p < 0.5) { // кольцо-вспышка
      var q = p / 0.5;
      ctx.save();
      ctx.globalAlpha = 0.45 * (1 - q);
      ctx.strokeStyle = isKing ? '#D9A441' : '#FFFFFF';
      ctx.lineWidth = cell * 0.03;
      ctx.beginPath(); ctx.arc(cx, cy, r * (0.9 + 0.7 * q), 0, TWO_PI); ctx.stroke();
      ctx.restore();
    }

    var rnd = mulberry(seed);
    var n = 7, weights = [], total = 0, i;
    for (i = 0; i < n; i++) { weights.push(0.6 + rnd() * 0.8); total += weights[i]; }
    var a = rnd() * TWO_PI;
    var spriteSize = dia / SPRITE_VISIBLE, spriteHalf = spriteSize / 2;

    for (i = 0; i < n; i++) {
      var a0 = a, a1 = a + weights[i] / total * TWO_PI, am = (a0 + a1) / 2;
      a = a1;
      var speed = cell * (0.35 + rnd() * 0.55);
      var spin = (rnd() - 0.5) * 3;
      var dx = Math.cos(am) * speed * pe;
      var dy = Math.sin(am) * speed * pe + cell * 0.35 * p * p;
      var ps = 1 - 0.25 * p;
      var c0x = cx + Math.cos(am) * r * 0.55, c0y = cy + Math.sin(am) * r * 0.55;
      var ang = spin * p, ca = Math.cos(ang), sa = Math.sin(ang);
      var pt = function (px, py) {
        var rx = (px - c0x) * ps, ry = (py - c0y) * ps;
        return [c0x + rx * ca - ry * sa + dx, c0y + rx * sa + ry * ca + dy];
      };
      var v0 = pt(cx, cy);
      var v1 = pt(cx + Math.cos(a0) * r, cy + Math.sin(a0) * r);
      var v2 = pt(cx + Math.cos(am) * r, cy + Math.sin(am) * r);
      var v3 = pt(cx + Math.cos(a1) * r, cy + Math.sin(a1) * r);

      function sector() {
        ctx.beginPath(); ctx.moveTo(v0[0], v0[1]); ctx.lineTo(v1[0], v1[1]); ctx.lineTo(v2[0], v2[1]); ctx.lineTo(v3[0], v3[1]); ctx.closePath();
      }
      ctx.save();
      sector(); ctx.clip();
      ctx.globalAlpha = alpha;
      ctx.translate(dx, dy);
      ctx.translate(c0x, c0y); ctx.rotate(ang); ctx.scale(ps, ps); ctx.translate(-c0x, -c0y);
      if (im) ctx.drawImage(im, cx - spriteHalf, cy - spriteHalf, spriteSize, spriteSize);
      else proceduralPiece(ctx, cx, cy, r, white);
      if (isKing) {
        ctx.globalAlpha = 0.8 * alpha; ctx.strokeStyle = '#D9A441'; ctx.lineWidth = spriteSize * 0.01;
        ctx.beginPath(); ctx.arc(cx, cy, spriteSize * SPRITE_VISIBLE * 0.295, 0, TWO_PI); ctx.stroke();
        ctx.globalAlpha = alpha; drawCrown(ctx, cx, cy, r * 0.74, white);
      }
      ctx.restore();

      ctx.save();
      ctx.globalAlpha = alpha;
      sector();
      ctx.strokeStyle = isKing ? '#D9A441' : piece < 0 ? 'rgba(9,11,14,0.65)' : 'rgba(0,0,0,0.45)';
      ctx.lineWidth = cell * (isKing ? 0.018 : 0.012);
      ctx.stroke();
      ctx.restore();
    }
  }

  root.Draw = {
    BOARD_FRAME: BOARD_FRAME,
    BOARD_FILES: BOARD_FILES,
    TABLES: TABLES,
    assetUrl: assetUrl,
    preload: preload,
    onLoad: onLoad,
    boardImage: boardImage,
    drawPiece: drawPiece,
    drawShatter: drawShatter
  };
})(typeof self !== 'undefined' ? self : this);
