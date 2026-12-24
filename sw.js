/* Офлайн-режим: файлы игры сохраняются на устройстве. При обновлении увеличьте номер версии. */
var CACHE = 'walnut-checkers-v7';
var FILES = ['./', 'index.html', 'style.css', 'i18n.js', 'engine.js', 'draw.js', 'ui.js', 'game.js', 'app.js',
  'ai-worker.js', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png', 'apple-touch-icon.png',
  'img/board_burgundy.webp', 'img/board_gold.webp', 'img/board_green.webp', 'img/board_navy.webp', 'img/board_walnut.webp', 'img/felt.jpg', 'img/piece_b1.webp', 'img/piece_b2.webp', 'img/piece_b3.webp', 'img/piece_w1.webp', 'img/piece_w2.webp', 'img/piece_w3.webp', 'img/table_burgundy.jpg', 'img/table_ebony.jpg', 'img/table_marble.jpg', 'img/table_onyx.jpg', 'img/table_walnut.jpg', 'img/wood.jpg',
  'snd/capture1.mp3', 'snd/capture2.mp3', 'snd/capture3.mp3', 'snd/click.mp3', 'snd/damka.mp3', 'snd/move1.mp3', 'snd/move2.mp3', 'snd/move3.mp3'];

self.addEventListener('install', function (e) {
  // cache: 'reload' — берём свежие файлы с сервера, а не из HTTP-кэша браузера (иначе после обновления
  // можно на несколько минут сохранить старые версии)
  e.waitUntil(caches.open(CACHE).then(function (c) {
    return c.addAll(FILES.map(function (f) { return new Request(f, { cache: 'reload' }); }));
  }).then(function () { return self.skipWaiting(); }));
});
self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k !== CACHE; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});
// сначала из кэша (мгновенный запуск и офлайн), в фоне обновляем
self.addEventListener('fetch', function (e) {
  if (e.request.method !== 'GET') return;
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then(function (hit) {
    var net = fetch(e.request.url, { cache: 'no-cache' }).then(function (res) {
      if (res && res.ok) { var copy = res.clone(); caches.open(CACHE).then(function (c) { c.put(e.request, copy); }); }
      return res;
    }).catch(function () { return hit; });
    return hit || net;
  }));
});
