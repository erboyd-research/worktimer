'use strict';
const sessions=require('./sessions');
const formatter=new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/London',year:'numeric',month:'2-digit',day:'2-digit'});
function dayKey(stamp){const p=Object.fromEntries(formatter.formatToParts(new Date(stamp)).map(part=>[part.type,part.value]));return `${p.year}-${p.month}-${p.day}`;}
function split(start,end){
  const result=[];
  while(start<end){
    const day=dayKey(start),next=new Date(day+'T12:00:00Z');next.setUTCDate(next.getUTCDate()+1);
    const nextDay=next.toISOString().slice(0,10);let boundary=Date.parse(nextDay+'T00:00:00Z');
    if(dayKey(boundary-3600000)===nextDay)boundary-=3600000;
    const stop=Math.min(end,boundary);if(stop<=start)throw new Error('Invalid study interval.');
    result.push({day,duration_ms:stop-start});start=stop;
  }return result;
}
function project(data,personal){
  const model=sessions.migrate(data),totals=new Map();
  const include=id=>personal.focuses[id]?.study??id==='university';
  if(include('university'))for(const [day,seconds]of Object.entries(model.legacyDays||{}))if(seconds>0)totals.set(day,Math.round(seconds*1000));
  for(const record of model.sessions){
    if(record.running||!include(record.category||'university'))continue;
    for(const interval of record.segments||[{start:record.start,end:record.end}])for(const part of split(interval.start,interval.end))totals.set(part.day,(totals.get(part.day)||0)+part.duration_ms);
  }
  return [...totals].filter(([,ms])=>ms>0).sort(([a],[b])=>a.localeCompare(b)).map(([day,duration_ms])=>({day,duration_ms:Math.round(duration_ms)}));
}
module.exports={project,split,dayKey};
