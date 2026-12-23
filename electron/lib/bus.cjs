'use strict';

const { EventEmitter } = require('node:events');

const bus = new EventEmitter();
bus.setMaxListeners(50);

let counter = 0;

function percent(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(100, Math.round(n * 10) / 10));
}

/**
 * Creates a progress task. Events are emitted on the bus as "progress".
 * kind: install | launch | mods | java
 */
function createTask(kind, extra = {}) {
  const taskId = `${kind}_${++counter}`;
  let finished = false;

  function send(payload) {
    bus.emit('progress', {
      taskId,
      kind,
      phase: 'working',
      message: '',
      progress: 0,
      ...extra,
      ...payload,
    });
  }

  return {
    id: taskId,
    update(message, progress, phase = 'working', extraPatch = {}) {
      if (finished) return;
      send({ phase, message, progress: percent(progress), ...extraPatch });
    },
    finish(message = 'Готово', extraPatch = {}) {
      if (finished) return;
      finished = true;
      send({ phase: 'done', message, progress: 100, done: true, ...extraPatch });
    },
    fail(message = 'Ошибка', extraPatch = {}) {
      if (finished) return;
      finished = true;
      send({ phase: 'error', message, progress: 100, done: true, error: message, ...extraPatch });
    },
    get finished() {
      return finished;
    },
    send,
  };
}

module.exports = { bus, createTask, percent };
