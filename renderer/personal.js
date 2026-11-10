'use strict';
(() => {
  const $=id=>document.getElementById(id),workspace=window.personalWorkspace,form=$('personal-form');
  let editing=null,showCompleted=false,lastRemoved=null,lastMetrics=null;
  function error(message){$('task-status').textContent=message;}
  async function update(change){try{return await workspace.update(change);}catch(err){error(err.message);throw err;}}
  function fillForm(){
    const data=workspace.get();
    for(const id of personalLogic.IDS){const focus=data.focuses[id];for(const field of ['name','minutes','sessions'])form.elements[id+'-'+field].value=focus[field]??'';form.elements[id+'-study'].checked=focus.study;form.elements['streak-focus'].querySelector(`option[value="${id}"]`).textContent=focus.name;}
    form.elements['notes-visible'].checked=data.notesVisible;form.elements['rewards-enabled'].checked=data.rewards.enabled;
    form.elements['streak-minutes'].value=data.rewards.minutes;form.elements['streak-days'].value=data.rewards.days;form.elements['streak-focus'].value=data.rewards.focus;
    $('personal-save').disabled=!workspace.isReady();$('personal-error').textContent=workspace.isReady()?'':'Workspace settings could not load. Existing notes have not been overwritten.';
  }
  $('personal-open').onclick=()=>{fillForm();$('personal-dialog').showModal();};
  $('personal-close').onclick=()=>$('personal-dialog').close();
  form.onsubmit=async event=>{
    event.preventDefault();$('personal-save').disabled=true;$('personal-error').textContent='';
    const optional=value=>value.trim()===''?null:Number(value);
    const focuses={};for(const id of personalLogic.IDS)focuses[id]={name:form.elements[id+'-name'].value.trim(),minutes:optional(form.elements[id+'-minutes'].value),sessions:optional(form.elements[id+'-sessions'].value),study:form.elements[id+'-study'].checked};
    const rewards={enabled:form.elements['rewards-enabled'].checked,minutes:Number(form.elements['streak-minutes'].value),days:Number(form.elements['streak-days'].value),focus:form.elements['streak-focus'].value};
    const notesVisible=form.elements['notes-visible'].checked;
    try{await workspace.update(next=>{next.focuses=focuses;next.rewards=rewards;next.notesVisible=notesVisible;});$('personal-dialog').close();}
    catch(err){$('personal-error').textContent=err.message;}finally{$('personal-save').disabled=false;}
  };
  function smallButton(text,label,action){const button=document.createElement('button');button.type='button';button.textContent=text;button.setAttribute('aria-label',label);button.onclick=action;return button;}
  function taskRow(task){
    const row=document.createElement('div');row.className='task-row'+(task.done?' is-done':'');
    if(editing===task.id){
      const edit=document.createElement('form');edit.className='task-edit';const input=document.createElement('input');input.value=task.text;input.maxLength=240;input.required=true;input.setAttribute('aria-label','Edit note');
      const save=smallButton('Save','Save note',()=>edit.requestSubmit()),cancel=smallButton('Cancel','Cancel edit',()=>{editing=null;renderTasks();});
      edit.append(input,save,cancel);edit.onsubmit=async event=>{event.preventDefault();const text=input.value.trim();if(!text)return;try{await update(next=>{next.tasks.find(item=>item.id===task.id).text=text;});editing=null;renderTasks();}catch{}};
      row.append(edit);requestAnimationFrame(()=>{input.focus();input.select();});return row;
    }
    const label=document.createElement('label'),checkbox=document.createElement('input'),text=document.createElement('span');checkbox.type='checkbox';checkbox.checked=task.done;text.textContent=task.text;
    checkbox.setAttribute('aria-label',(task.done?'Reopen note: ':'Complete note: ')+task.text);
    checkbox.onchange=()=>{const done=checkbox.checked;update(next=>{next.tasks.find(item=>item.id===task.id).done=done;}).catch(()=>renderTasks());};
    label.append(checkbox,text);const actions=document.createElement('div');actions.className='task-actions';actions.append(smallButton('Edit','Edit '+task.text,()=>{editing=task.id;renderTasks();}),smallButton('×','Delete '+task.text,async()=>{try{await update(next=>{next.tasks.find(item=>item.id===task.id).deletedAt=Date.now();});lastRemoved=task.id;$('task-undo').hidden=false;}catch{}}));row.append(label,actions);return row;
  }
  function renderTasks(){
    const data=workspace.get(),tasks=data.tasks.filter(task=>task.deletedAt==null),open=tasks.filter(task=>!task.done),done=tasks.filter(task=>task.done);
    if(!lastRemoved){const recent=data.tasks.filter(task=>task.deletedAt!=null&&Date.now()-task.deletedAt<7*86400000).sort((a,b)=>b.deletedAt-a.deletedAt)[0];if(recent){lastRemoved=recent.id;$('task-undo').hidden=false;}}
    $('notes-card').hidden=!data.notesVisible&&!data.rewards.enabled;$('notes-content').hidden=!data.notesVisible;$('reward-card').hidden=!data.rewards.enabled;
    document.body.classList.toggle('has-next-up',!$('notes-card').hidden);$('notes-toggle').setAttribute('aria-pressed',String(data.notesVisible));
    $('notes-count').textContent=open.length?open.length+' open':'All clear';$('task-new').disabled=!workspace.isReady();
    $('task-list').replaceChildren(...open.map(taskRow));
    if(!open.length){const empty=document.createElement('p');empty.className='task-empty';empty.textContent='One small next step is enough.';$('task-list').append(empty);}
    $('tasks-completed-toggle').hidden=!done.length;$('tasks-completed-toggle').textContent=(showCompleted?'Hide completed':'Completed')+' · '+done.length;$('tasks-completed-toggle').setAttribute('aria-expanded',String(showCompleted));
    $('task-completed').hidden=!showCompleted;$('task-completed').replaceChildren(...done.map(taskRow));
    renderMetrics(lastMetrics);
  }
  $('task-form').onsubmit=async event=>{event.preventDefault();const text=$('task-new').value.trim();if(!text)return;try{await update(next=>{next.tasks.push({id:crypto.randomUUID(),text,done:false,createdAt:Date.now()});});$('task-new').value='';$('task-new').focus();error('Note added.');}catch{}};
  $('tasks-completed-toggle').onclick=()=>{showCompleted=!showCompleted;renderTasks();};
  $('task-undo-action').onclick=async()=>{if(!lastRemoved)return;try{await update(next=>{const task=next.tasks.find(task=>task.id===lastRemoved);if(task)delete task.deletedAt;});lastRemoved=null;$('task-undo').hidden=true;}catch{}};
  $('notes-toggle').onclick=()=>update(next=>{next.notesVisible=!next.notesVisible;}).catch(()=>{});
  function renderMetrics(metrics){
    if(!metrics)return;lastMetrics=metrics;const reward=workspace.get().rewards;
    $('streak-title').textContent=metrics.current?metrics.current+'-day streak':'Your next good day';
    $('streak-copy').textContent=metrics.progress+' of '+reward.days+' consecutive days · '+reward.minutes+' min / day';
    $('streak-progress').max=reward.days;$('streak-progress').value=metrics.progress;
    $('streak-today').textContent=metrics.todayQualified?'Today is counted. Nicely done.':metrics.todayMinutes+' / '+reward.minutes+' minutes credited today';
  }
  window.addEventListener('worktimer-personal',renderTasks);window.addEventListener('worktimer-metrics',event=>renderMetrics(event.detail));renderTasks();
})();
