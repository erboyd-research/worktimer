'use strict';
(() => {
  const bubble=document.getElementById('review-reminder');
  const policy=window.reviewReminders;
  let checkedDay=null,checking=false,pending=null;
  function otherDialogOpen(){return [...document.querySelectorAll('dialog[open]')].some(dialog=>dialog!==bubble);}
  function canShow(){return document.visibilityState==='visible'&&document.hasFocus()&&!otherDialogOpen();}
  function showPending(){
    if(!pending||!canShow()||bubble.open)return;
    if(pending.issuedOn!==policy.dayKey()){pending=null;checkedDay=null;return;}
    const date=new Intl.DateTimeFormat('en-GB',{timeZone:policy.TIME_ZONE,weekday:'long',day:'numeric',month:'long'}).format(new Date(pending.day+'T12:00:00Z'));
    document.getElementById('review-reminder-title').textContent=pending.followup?'A little review still waiting':'A quick check-in';
    document.getElementById('review-reminder-copy').textContent=`${date} has ${pending.count} unreviewed ${pending.count===1?'session':'sessions'}. Take a moment to mark what happened.`;
    document.getElementById('review-reminder-action').textContent=`Review ${pending.count===1?'session':'sessions'}`;
    bubble.showModal();
  }
  async function check(){
    showPending();
    const today=policy.dayKey();
    if(checking||pending||checkedDay===today||!canShow())return;
    checking=true;
    try {
      const result=await window.api.reviewReminder();
      if(!result.ok||result.deferred)return;
      checkedDay=result.checkedOn;
      if(result.reminder){pending={...result.reminder,issuedOn:result.checkedOn};showPending();}
    } catch {} finally {checking=false;}
  }
  function dismiss(){pending=null;bubble.close();}
  bubble.addEventListener('click',event=>{
    if(event.target!==bubble)return;
    const rect=bubble.getBoundingClientRect();
    if(event.clientX<rect.left||event.clientX>rect.right||event.clientY<rect.top||event.clientY>rect.bottom)dismiss();
  });
  bubble.addEventListener('close',()=>{pending=null;});
  bubble.addEventListener('cancel',()=>{pending=null;});
  document.getElementById('review-reminder-dismiss').addEventListener('click',dismiss);
  document.getElementById('review-reminder-action').addEventListener('click',()=>{
    const day=pending?.day;dismiss();
    if(day)window.dispatchEvent(new CustomEvent('worktimer-review-day',{detail:{day}}));
  });
  for(const dialog of document.querySelectorAll('dialog'))if(dialog!==bubble)dialog.addEventListener('close',check);
  window.addEventListener('focus',check);
  document.addEventListener('visibilitychange',check);
  // Only an initial open or a new calendar day can trigger a check. Never a session-end alarm.
  setInterval(check,30000);
  check();
})();
