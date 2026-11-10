'use strict';
(function () {
const t = typeof module !== 'undefined' && module.exports ? require('./timelogic') : window.timelogic;
function validSession(s) {
  return s && typeof s.id === 'string' && Number.isFinite(s.start) && Number.isFinite(s.end) && s.end >= s.start &&
    (s.category == null || ['university', 'commercial'].includes(s.category)) &&
    (s.segments == null || !s.running && Array.isArray(s.segments) && s.segments.length > 0 &&
      s.segments.every((part, i) => Number.isFinite(part.start) && Number.isFinite(part.end) &&
        part.end > part.start && part.start >= s.start && part.end <= s.end &&
        (i === 0 || part.start >= s.segments[i - 1].end)));
}
function intervals(s, now = Date.now()) {
  return s.segments || [{ start: s.start, end: s.running ? Math.max(s.start, now) : s.end }];
}
function durationMs(s, now = Date.now(), range = { start: -Infinity, end: Infinity }) {
  return intervals(s, now).reduce((n, part) => n + Math.max(0, Math.min(part.end, range.end) - Math.max(part.start, range.start)), 0);
}
function consolidate(sessions) {
  const result = [], groups = new Map();
  for (const s of sessions.map(s => ({ ...s, ...(s.segments ? { segments: s.segments.map(part => ({ ...part })) } : {}) })).sort((a,b) => a.start-b.start)) {
    if (!s.blockId || s.running) { result.push(s); continue; }
    const key = JSON.stringify([s.blockId, s.category, s.note || '']);
    const previous = groups.get(key);
    if (previous && previous.end <= s.start) {
      previous.segments = [...intervals(previous), ...intervals(s)].map(part => ({ ...part }));
      previous.end = s.end;
    } else { result.push(s); groups.set(key, s); }
  }
  return result;
}
function migrate(data) {
  return { version: 2, legacyDays: { ...(data.version === 2 ? data.legacyDays : data.days) },
    sessions: consolidate((data.sessions || []).filter(validSession).map(s => ({ ...s, category: s.category || 'university' }))),
    activeBlock: data.activeBlock || null, selectedCategory: data.selectedCategory === 'commercial' ? 'commercial' : 'university' };
}
function daysFor(model, now = Date.now(), category = 'all', completedOnly = false) {
  const days = category === 'commercial' ? {} : { ...model.legacyDays };
  for (const s of model.sessions) {
    if (category !== 'all' && (s.category || 'university') !== category || completedOnly && s.running) continue;
    for (const part of intervals(s, now)) {
      for (const { key, seconds } of t.splitElapsed(part.start, part.end)) {
        days[key] = (days[key] || 0) + seconds;
      }
    }
  }
  return days;
}
function period(mode, anchor) {
  const d = new Date(anchor + 'T12:00:00');
  let start, end;
  if (mode === 'month') {
    start = new Date(d.getFullYear(), d.getMonth(), 1);
    end = new Date(d.getFullYear(), d.getMonth() + 1, 1);
  } else if (mode === 'week') {
    start = new Date(d.getFullYear(), d.getMonth(), d.getDate() - (d.getDay() + 6) % 7);
    end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 7);
  } else {
    start = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    end = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1);
  }
  return { start: start.getTime(), end: end.getTime(), first: t.dateKey(start), until: t.dateKey(end) };
}
function total(days, range) {
  return Object.entries(days).reduce((n, [key, seconds]) => n + (key >= range.first && key < range.until ? seconds : 0), 0);
}
function csv(model, range, category = 'all') {
  const quote = v => '"' + String(v).replace(/"/g, '""') + '"';
  const rows = [['type', 'id', 'start', 'finish', 'duration_seconds', 'note', 'category']];
  const local = ms => { const d = new Date(ms); const offset = -d.getTimezoneOffset(); return t.dateKey(ms) + 'T' + [d.getHours(), d.getMinutes(), d.getSeconds()].map(v => String(v).padStart(2, '0')).join(':') + (offset >= 0 ? '+' : '-') + String(Math.floor(Math.abs(offset)/60)).padStart(2,'0') + ':' + String(Math.abs(offset)%60).padStart(2,'0'); };
  for (const s of model.sessions.filter(s => !s.running && s.start < range.end && s.end > range.start)) {
    if (category !== 'all' && (s.category || 'university') !== category) continue;
    const start = Math.max(s.start, range.start), end = Math.min(s.end, range.end);
    const milliseconds = durationMs(s, Date.now(), range);
    if (milliseconds <= 0) continue;
    rows.push(['session', s.id, local(start), local(end), Math.round(milliseconds/1000), s.note || '', s.category || 'university']);
  }
  for (const [key, seconds] of Object.entries(model.legacyDays)) {
    if (category !== 'commercial' && key >= range.first && key < range.until && seconds > 0) rows.push(['legacy daily total', key, key, '', seconds, 'Original start and finish unavailable', 'university']);
  }
  return rows.map(row => row.map(quote).join(',')).join('\r\n');
}
const api = { validSession, migrate, daysFor, period, total, csv, durationMs, consolidate };
if (typeof module !== 'undefined' && module.exports) module.exports = api; else window.sessionsLogic = api;
})();
