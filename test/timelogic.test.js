const { test } = require('node:test');
const assert = require('node:assert/strict');
const {
  dateKey,
  splitElapsed,
  lastNDaysTotal,
  monthGrid,
  formatDuration,
} = require('../src/timelogic');

// Helper: local timestamp for a given date/time
function ts(y, m, d, h = 0, min = 0, s = 0) {
  return new Date(y, m - 1, d, h, min, s).getTime();
}

test('dateKey formats local dates as YYYY-MM-DD', () => {
  assert.equal(dateKey(ts(2026, 7, 1, 9, 30)), '2026-07-01');
  assert.equal(dateKey(ts(2026, 12, 31, 23, 59, 59)), '2026-12-31');
  assert.equal(dateKey(ts(2026, 1, 5, 0, 0, 0)), '2026-01-05');
});

test('splitElapsed within a single day yields one bucket', () => {
  const chunks = splitElapsed(ts(2026, 7, 1, 10, 0), ts(2026, 7, 1, 10, 15));
  assert.deepEqual(chunks, [{ key: '2026-07-01', seconds: 900 }]);
});

test('splitElapsed across midnight splits between both days', () => {
  const chunks = splitElapsed(ts(2026, 7, 1, 23, 50), ts(2026, 7, 2, 0, 10));
  assert.deepEqual(chunks, [
    { key: '2026-07-01', seconds: 600 },
    { key: '2026-07-02', seconds: 600 },
  ]);
});

test('splitElapsed spanning multiple days covers each day', () => {
  const chunks = splitElapsed(ts(2026, 7, 1, 23, 0), ts(2026, 7, 3, 1, 0));
  assert.deepEqual(chunks, [
    { key: '2026-07-01', seconds: 3600 },
    { key: '2026-07-02', seconds: 86400 },
    { key: '2026-07-03', seconds: 3600 },
  ]);
});

test('splitElapsed with zero or negative elapsed returns empty', () => {
  assert.deepEqual(splitElapsed(ts(2026, 7, 1, 10, 0), ts(2026, 7, 1, 10, 0)), []);
  assert.deepEqual(splitElapsed(ts(2026, 7, 1, 10, 0), ts(2026, 7, 1, 9, 0)), []);
});

test('splitElapsed rounds sub-second remainders into the last chunk', () => {
  const chunks = splitElapsed(ts(2026, 7, 1, 10, 0), ts(2026, 7, 1, 10, 0) + 1499);
  assert.deepEqual(chunks, [{ key: '2026-07-01', seconds: 1 }]);
});

test('lastNDaysTotal sums the last 7 local days including today', () => {
  const now = ts(2026, 7, 1, 12, 0);
  const days = {
    '2026-07-01': 100, // today
    '2026-06-30': 200,
    '2026-06-25': 300, // 6 days ago — included
    '2026-06-24': 400, // 7 days ago — excluded
  };
  assert.equal(lastNDaysTotal(days, 7, now), 600);
});

test('lastNDaysTotal with empty data is 0', () => {
  assert.equal(lastNDaysTotal({}, 7, ts(2026, 7, 1)), 0);
});

test('monthGrid July 2026 starts Wednesday and has 31 days', () => {
  const grid = monthGrid(2026, 7); // July 2026: 1st is a Wednesday
  assert.equal(grid.length, 5); // 5 weeks
  const firstWeek = grid[0];
  assert.equal(firstWeek.length, 7);
  // Mon, Tue blank; Wed = the 1st
  assert.equal(firstWeek[0], null);
  assert.equal(firstWeek[1], null);
  assert.deepEqual(firstWeek[2], { key: '2026-07-01', day: 1 });
  // last day present
  const flat = grid.flat().filter(Boolean);
  assert.equal(flat.length, 31);
  assert.deepEqual(flat[30], { key: '2026-07-31', day: 31 });
});

test('monthGrid February non-leap year has 28 days', () => {
  const flat = monthGrid(2026, 2).flat().filter(Boolean);
  assert.equal(flat.length, 28);
});

test('monthGrid month starting on Sunday pads six blanks (Mon-first)', () => {
  // March 2026: the 1st is a Sunday
  const grid = monthGrid(2026, 3);
  assert.deepEqual(grid[0].slice(0, 6), [null, null, null, null, null, null]);
  assert.deepEqual(grid[0][6], { key: '2026-03-01', day: 1 });
});

test('formatDuration renders h/m/s sensibly', () => {
  assert.equal(formatDuration(0), '0m');
  assert.equal(formatDuration(59), '59s');
  assert.equal(formatDuration(60), '1m');
  assert.equal(formatDuration(900), '15m');
  assert.equal(formatDuration(3600), '1h 0m');
  assert.equal(formatDuration(5460), '1h 31m');
});

test('formatDuration clock style for the big readout', () => {
  const { formatClock } = require('../src/timelogic');
  assert.equal(formatClock(0), '00:00');
  assert.equal(formatClock(75), '01:15');
  assert.equal(formatClock(3600), '1:00:00');
  assert.equal(formatClock(37230), '10:20:30');
});
