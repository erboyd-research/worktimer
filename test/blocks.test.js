'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const b = require('../src/blocks');
const s = require('../src/sessions');
test('30-minute block caps delayed completion and credits only after confirmation', () => {
  const start = new Date(2026, 9, 27, 12).getTime();
  const active = b.start('a', 'university', 30, start);
  const model = { legacyDays: {}, sessions: [], activeBlock: active };
  assert.deepEqual(s.daysFor(model, start + 1800000), {});
  const done = b.settle(active, start + 7200000);
  assert.equal(done.status, 'complete');
  assert.equal(b.worked(done), 1800000);
  model.sessions = b.records(done);
  assert.equal(s.daysFor(model)['2026-10-27'], 1800);
});
test('pause and resume exclude breaks and retain actual timestamps', () => {
  const start = 100000;
  let block = b.start('b', 'commercial', 30, start);
  block = b.settle(block, start + 600000);
  assert.equal(block.status, 'paused');
  assert.equal(b.elapsed(block, start + 3600000), 600000);
  block = b.resume(block, start + 3600000);
  block = b.settle(block, start + 7200000);
  assert.equal(b.worked(block), 1800000);
  assert.deepEqual(block.segments, [{ start, end: start + 600000 }, { start: start + 3600000, end: start + 4800000 }]);
  assert.ok(b.validBlock(block));
});
test('restart at checkpoint never includes app downtime', () => {
  let block = b.start('c', 'university', 30, 100000);
  block = b.resume(b.settle(block, 130000), 130000);
  const recovered = b.settle(block, block.startedAt);
  assert.equal(recovered.status, 'paused');
  assert.equal(b.elapsed(recovered, 99999999), 30000);
});
test('cross-midnight confirmed block splits into the correct local days', () => {
  const start = new Date(2026, 9, 27, 23, 50).getTime();
  const block = b.settle(b.start('d', 'commercial', 30, start), start + 1800000);
  const model = { legacyDays: {}, sessions: b.records(block) };
  assert.deepEqual(s.daysFor(model), { '2026-10-27': 600, '2026-10-28': 1200 });
  assert.deepEqual(s.daysFor(model, start, 'university'), {});
});
test('old records belong to university, categories filter history and CSV', () => {
  const start = new Date(2026, 9, 27, 10).getTime();
  const model = s.migrate({ version: 2, legacyDays: { '2026-10-27': 60 }, sessions: [{ id: 'old', start, end: start + 60000 }, { id: 'new', start, end: start + 120000, category: 'commercial' }] });
  assert.equal(model.sessions[0].category, 'university');
  assert.equal(s.daysFor(model, start, 'university')['2026-10-27'], 120);
  assert.equal(s.daysFor(model, start, 'commercial')['2026-10-27'], 120);
  const csv = s.csv(model, s.period('day', '2026-10-27'), 'commercial');
  assert.match(csv, /commercial/); assert.doesNotMatch(csv, /"old"|legacy daily total/);
});
test('goals exclude running stopwatch sessions and reject invalid blocks', () => {
  const model = { legacyDays: {}, sessions: [{ id: 'live', start: 100, end: 200, running: true, category: 'commercial' }] };
  assert.deepEqual(s.daysFor(model, 1000, 'commercial', true), {});
  assert.throws(() => b.start('bad', 'commercial', 0));
  assert.throws(() => b.start('bad', 'wrong', 30));
  assert.equal(b.validBlock({ ...b.start('ok', 'university', 30), startedAt: null }), false);
});
test('early finish records worked time only', () => {
  const done = b.finish(b.start('early', 'commercial', 30, 100000), 220000);
  assert.equal(b.worked(done), 120000);
  assert.match(b.records(done)[0].note, /finished early/);
});

test('thirty 30-second checkpoints produce one 15-minute focus record', () => {
  const start = new Date(2026, 9, 27, 10).getTime();
  let block = b.start('fifteen', 'university', 15, start);
  for(let i=1; i<=30; i++) {
    block=b.settle(block,start+i*30000);
    if(block.status==='paused') block=b.resume(block,start+i*30000);
  }
  const records=b.records(block);
  assert.equal(records.length,1);
  assert.equal(s.durationMs(records[0]),900000);
  assert.ok(s.validSession(records[0]));
});

test('existing fragmented blocks consolidate without changing totals or unrelated sessions', () => {
  const start = new Date(2026, 9, 27, 10).getTime();
  const fragments=Array.from({length:30},(_,i)=>({id:'old-'+i,blockId:'old',category:'university',note:'Focus block',start:start+i*30000,end:start+(i+1)*30000}));
  const old={version:2,legacyDays:{},sessions:[...fragments,{id:'other',start:start+3600000,end:start+3660000,category:'commercial'}]};
  const before=s.daysFor(old), migrated=s.migrate(old);
  assert.equal(migrated.sessions.length,2);
  assert.equal(s.durationMs(migrated.sessions[0]),900000);
  assert.deepEqual(s.daysFor(migrated),before);
  assert.deepEqual(s.migrate(migrated),migrated);
  assert.equal(s.csv(migrated,s.period('day','2026-10-27'),'university').split('\r\n').length,2);
});

test('one block preserves pauses, cross-midnight allocation, and clipped CSV work duration', () => {
  const start=new Date(2026,9,27,23,50).getTime();
  let block=b.start('paused','commercial',30,start);
  block=b.settle(block,start+600000);
  block=b.resume(block,start+1800000);
  block=b.settle(block,start+3000000);
  const model={legacyDays:{},sessions:b.records(block)};
  assert.equal(model.sessions.length,1);
  assert.equal(s.durationMs(model.sessions[0]),1800000);
  assert.deepEqual(s.daysFor(model),{'2026-10-27':600,'2026-10-28':1200});
  const out=s.csv(model,s.period('day','2026-10-28'),'commercial');
  assert.match(out,/"1200"/);
  assert.doesNotMatch(out,/"2400"/);
});
