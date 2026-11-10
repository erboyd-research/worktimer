const { test } = require('node:test');
const assert = require('node:assert/strict');
const { migrate, daysFor, period, total, csv } = require('../src/sessions');
const ts = (d,h) => new Date(2026,9,d,h).getTime();
test('legacy totals survive migration without inventing sessions',()=>{
 const old={days:{'2026-10-23':3417},background:'background.jpg'};
 const m=migrate(old); assert.deepEqual(m.sessions,[]);assert.deepEqual(daysFor(m),old.days);
 assert.deepEqual(daysFor(migrate(m)),old.days);
});
test('overnight correction updates both dates and deletion removes its contribution',()=>{
 const m={legacyDays:{'2026-10-23':60},sessions:[{id:'a',start:ts(23,21),end:ts(24,1)}]};
 assert.deepEqual(daysFor(m),{'2026-10-23':10860,'2026-10-24':3600});
 m.sessions[0].end=ts(23,22);assert.deepEqual(daysFor(m),{'2026-10-23':3660});
 m.sessions=[];assert.deepEqual(daysFor(m),{'2026-10-23':60});
});
test('calendar weeks start Monday and do not include preceding Sunday',()=>{
 const r=period('week','2026-10-26');assert.equal(r.first,'2026-10-26');assert.equal(r.until,'2026-11-02');
 assert.equal(total({'2026-10-25':999,'2026-10-26':10,'2026-11-01':20,'2026-11-02':999},r),30);
});
test('month and year boundaries and leap February',()=>{
 assert.equal(period('month','2028-02-20').until,'2028-03-01');
 assert.equal(period('week','2027-01-01').first,'2026-12-28');
});
test('active session checkpoints do not double count elapsed time',()=>{
 const m={legacyDays:{},sessions:[{id:'a',start:ts(23,21),end:ts(23,22),running:true}]};
 assert.equal(daysFor(m,ts(23,23))['2026-10-23'],7200);
});
test('CSV clips cross-period sessions and preserves notes safely',()=>{
 const m={legacyDays:{'2026-10-24':60},sessions:[{id:'a',start:ts(23,23),end:ts(24,1),note:'test, "note"'}]};
 const out=csv(m,period('day','2026-10-24'));assert.match(out,/"3600"/);assert.match(out,/test, ""note""/);assert.match(out,/legacy daily total/);
});
