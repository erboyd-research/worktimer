'use strict';
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.personalLogic=api;})(typeof window==='undefined'?globalThis:window,()=>{
  const IDS=['university','commercial'];
  function defaults(){return {version:1,focuses:{university:{name:'University',minutes:90,sessions:null,study:true},commercial:{name:'Commercial',minutes:60,sessions:null,study:false}},rewards:{enabled:false,minutes:60,days:5,focus:'university'},notesVisible:true,tasks:[]};}
  function validate(value){
    const whole=(n,min,max)=>Number.isInteger(n)&&n>=min&&n<=max;
    if(!value||value.version!==1||!value.focuses||!IDS.every(id=>{const f=value.focuses[id];return f&&typeof f.name==='string'&&f.name.trim().length>0&&f.name.length<=32&&(f.minutes===null||whole(f.minutes,1,1440))&&(f.sessions===null||whole(f.sessions,1,100));})||!value.rewards||typeof value.rewards.enabled!=='boolean'||!whole(value.rewards.minutes,1,1440)||!whole(value.rewards.days,1,365)||!['all',...IDS].includes(value.rewards.focus)||typeof value.notesVisible!=='boolean'||!Array.isArray(value.tasks)||value.tasks.length>500)throw new Error('Check your focus names and goal values.');
    if(new Set(value.tasks.map(t=>t.id)).size!==value.tasks.length||!value.tasks.every(t=>t&&typeof t.id==='string'&&t.id.length<=100&&typeof t.text==='string'&&t.text.trim().length>0&&t.text.length<=240&&typeof t.done==='boolean'&&Number.isFinite(t.createdAt)&&(t.deletedAt==null||Number.isFinite(t.deletedAt))))throw new Error('A note could not be saved.');
    const result=JSON.parse(JSON.stringify(value));for(const id of IDS){result.focuses[id].name=result.focuses[id].name.trim();if(result.focuses[id].study===undefined)result.focuses[id].study=id==='university';if(typeof result.focuses[id].study!=='boolean')throw new Error('Choose whether this focus counts as study.');}return result;
  }
  function completions(model,day,category,dateKey){
    const finished=new Map();
    for(const s of model.sessions){if(s.running||(s.category||'university')!==category||s.end<=s.start)continue;const id=s.blockId||s.id;finished.set(id,Math.max(finished.get(id)||-Infinity,s.end));}
    return [...finished.values()].filter(end=>dateKey(end)===day).length;
  }
  function streak(days,nowKey,threshold,target){
    const shift=(day,n)=>{const date=new Date(day+'T12:00:00');date.setDate(date.getDate()+n);const p=n=>String(n).padStart(2,'0');return `${date.getFullYear()}-${p(date.getMonth()+1)}-${p(date.getDate())}`;};
    const qualified=day=>(days[day]||0)>=threshold*60;
    let cursor=qualified(nowKey)?nowKey:shift(nowKey,-1),current=0;
    while(qualified(cursor)&&current<10000){current++;cursor=shift(cursor,-1);}
    return {current,todayMinutes:Math.floor((days[nowKey]||0)/60),todayQualified:qualified(nowKey),target,progress:Math.min(current,target)};
  }
  return {IDS,defaults,validate,completions,streak};
});
