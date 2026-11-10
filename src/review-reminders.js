'use strict';
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.reviewReminders=api;})(typeof window==='undefined'?globalThis:window,()=>{
  const TIME_ZONE='Europe/London';
  function dayKey(value=Date.now()) {
    const parts=Object.fromEntries(new Intl.DateTimeFormat('en-GB',{timeZone:TIME_ZONE,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date(value)).map(p=>[p.type,p.value]));
    return `${parts.year}-${parts.month}-${parts.day}`;
  }
  function endPassed(value,now) {
    if(typeof value!=='string')return false;
    if(/^\d{4}-\d{2}-\d{2}$/.test(value))return value<=dayKey(now); // all-day exclusive end date
    const timestamp=Date.parse(value);return Number.isFinite(timestamp)&&timestamp<=now;
  }
  function eligibleDays(events,now=Date.now()) {
    const days=new Map(),today=dayKey(now);
    for(const event of events) {
      if(!event||event.attendance==='cancelled'||typeof event.start_time!=='string')continue;
      let day;
      try {day=/^\d{4}-\d{2}-\d{2}$/.test(event.start_time)?event.start_time:dayKey(event.start_time);}catch{continue;}
      if(day>today)continue;
      if(!days.has(day))days.set(day,[]);days.get(day).push(event);
    }
    return [...days].filter(([,items])=>items.every(event=>endPassed(event.end_time,now))&&items.some(event=>event.attendance==='unreviewed'))
      .map(([day,items])=>({day,count:items.filter(event=>event.attendance==='unreviewed').length})).sort((a,b)=>b.day.localeCompare(a.day));
  }
  function validateState(state) {
    const date=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value);
    if(!state||state.version!==1||!state.days||typeof state.days!=='object'||Array.isArray(state.days)||!(state.lastShownOn===null||date(state.lastShownOn))||!Object.entries(state.days).every(([day,record])=>date(day)&&Array.isArray(record.shownOn)&&record.shownOn.length<=2&&record.shownOn.every(date)))throw new Error('Review reminder history is unreadable.');
    return state;
  }
  function emptyState(){return {version:1,lastShownOn:null,days:{}};}
  function choose(events,state=emptyState(),now=Date.now()) {
    validateState(state);const today=dayKey(now);
    if(state.lastShownOn&&state.lastShownOn>=today)return null;
    const eligible=eligibleDays(events,now);
    // One initial reminder plus one follow-up on the next day the app is used.
    const followup=eligible.find(item=>state.days[item.day]?.shownOn.length===1&&state.days[item.day].shownOn[0]<today);
    if(followup)return {...followup,followup:true};
    const initial=eligible.find(item=>!state.days[item.day]?.shownOn.length);
    return initial?{...initial,followup:false}:null;
  }
  function recordShown(state,day,now=Date.now()) {
    validateState(state);const today=dayKey(now),shownOn=state.days[day]?.shownOn||[];
    if(state.lastShownOn===today||shownOn.length>=2)throw new Error('A review reminder was already shown.');
    return {version:1,lastShownOn:today,days:{...state.days,[day]:{shownOn:[...shownOn,today]}}};
  }
  return {TIME_ZONE,dayKey,eligibleDays,emptyState,validateState,choose,recordShown};
});
