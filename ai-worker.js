/* Бот работает в отдельном потоке, чтобы интерфейс не зависал во время расчёта хода. */
importScripts('engine.js');
self.onmessage = function (e) {
  var r = e.data;
  var move = self.Engine.bestMove(r.board, r.side, r.level, r.variant, r.forHint);
  self.postMessage({ id: r.id, move: move });
};
