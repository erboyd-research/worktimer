'use strict';
(function () {
const categories = ['university', 'commercial'];
function validBlock(b) {
  if (b == null) return true;
  return typeof b.id === 'string' && categories.includes(b.category) &&
    Number.isFinite(b.targetSeconds) && b.targetSeconds >= 60 && b.targetSeconds <= 14400 &&
    ['running', 'paused', 'complete'].includes(b.status) && Array.isArray(b.segments) &&
    b.segments.every(s => Number.isFinite(s.start) && Number.isFinite(s.end) && s.end >= s.start) &&
    (b.status === 'running' ? Number.isFinite(b.startedAt) : b.startedAt === null) &&
    b.segments.every((s, i) => i === 0 || s.start >= b.segments[i - 1].end) &&
    (b.startedAt === null || !b.segments.length || b.startedAt >= b.segments.at(-1).end) &&
    worked(b) <= b.targetSeconds * 1000 + 1;
}
function worked(b) { return b.segments.reduce((n, s) => n + s.end - s.start, 0); }
function elapsed(b, now = Date.now()) {
  return Math.min(b.targetSeconds * 1000, worked(b) + (b.status === 'running' ? Math.max(0, now - b.startedAt) : 0));
}
function start(id, category, minutes, now = Date.now()) {
  const b = { id, category, targetSeconds: minutes * 60, segments: [], startedAt: now, status: 'running' };
  if (!validBlock(b)) throw new Error('Choose a block from 1 to 240 minutes.');
  return b;
}
// Cap the last segment at the target, even after sleep or delayed callbacks.
function settle(b, now = Date.now()) {
  const next = JSON.parse(JSON.stringify(b));
  if (next.status === 'running') {
    const remaining = Math.max(0, next.targetSeconds * 1000 - worked(next));
    const end = next.startedAt + Math.min(remaining, Math.max(0, now - next.startedAt));
    if (end > next.startedAt) next.segments.push({ start: next.startedAt, end });
    next.startedAt = null;
    next.status = worked(next) >= next.targetSeconds * 1000 ? 'complete' : 'paused';
  }
  return next;
}
function resume(b, now = Date.now()) {
  if (b.status !== 'paused') return b;
  return { ...b, startedAt: Math.max(now, b.segments.at(-1)?.end || now), status: 'running' };
}
function finish(b, now = Date.now()) {
  const next = settle(b, now);
  return { ...next, status: 'complete' };
}
function records(b) {
  if (b.status !== 'complete' || b.startedAt !== null) throw new Error('Finish the block first.');
  const segments = b.segments.filter(s => s.end > s.start).map(s => ({ ...s }));
  if (!segments.length) return [];
  return [{ id: b.id, start: segments[0].start, end: segments.at(-1).end,
    segments, running: false, category: b.category, blockId: b.id,
    note: 'Focus block' + (worked(b) < b.targetSeconds * 1000 ? ' (finished early)' : '') }];
}
const api = { validBlock, worked, elapsed, start, settle, resume, finish, records };
if (typeof module !== 'undefined' && module.exports) module.exports = api; else window.blocksLogic = api;
})();
