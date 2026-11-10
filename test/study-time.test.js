'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {project,split}=require('../src/study-time'),personal=require('../src/personal');
const stamp=text=>Date.parse(text),record=(id,start,end,extra={})=>({id,start:stamp(start),end:stamp(end),running:false,category:'university',...extra});
test('only completed study-enabled focuses are projected, with existing settings migrated safely',()=>{
  const settings=personal.defaults(),data={version:2,legacyDays:{},sessions:[record('study','2026-11-05T09:00Z','2026-11-05T10:00Z'),record('other','2026-11-05T09:00Z','2026-11-05T10:00Z',{category:'commercial'}),record('running','2026-11-05T09:00Z','2026-11-05T10:00Z',{running:true})]};
  assert.deepEqual(project(data,settings),[{day:'2026-11-05',duration_ms:3600000}]);settings.focuses.commercial.study=true;
  assert.equal(project(data,settings)[0].duration_ms,7200000);settings.focuses.university.study=false;assert.equal(project(data,settings)[0].duration_ms,3600000);
});
test('paused block intervals, midnight boundaries and legacy totals retain exact credited time',()=>{
  const start=stamp('2026-11-04T23:30Z'),end=stamp('2026-11-05T00:30Z');
  const data={version:2,legacyDays:{'2026-11-04':60},sessions:[{id:'block',start,end,category:'university',running:false,segments:[{start,end:start+900000},{start:stamp('2026-11-05T00:00Z'),end}]}]};
  assert.deepEqual(project(data,personal.defaults()),[{day:'2026-11-04',duration_ms:960000},{day:'2026-11-05',duration_ms:1800000}]);
});
test('London calendar splitting handles summer time and both clock changes',()=>{
  assert.deepEqual(split(stamp('2026-07-01T22:30Z'),stamp('2026-07-01T23:30Z')),[{day:'2026-07-01',duration_ms:1800000},{day:'2026-07-02',duration_ms:1800000}]);
  assert.equal(split(stamp('2026-03-29T00:00Z'),stamp('2026-03-30T00:00Z'))[0].duration_ms,23*3600000);
  assert.equal(split(stamp('2026-10-24T23:00Z'),stamp('2026-10-26T00:00Z'))[0].duration_ms,25*3600000);
});
