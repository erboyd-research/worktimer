'use strict';
const { dateKey, monthGrid, formatDuration, formatClock } = window.timelogic;
const { migrate, daysFor, period, total, csv, durationMs } = window.sessionsLogic;
const blocks = window.blocksLogic;
const $ = id => document.getElementById(id);
let model = { version: 2, legacyDays: {}, sessions: [] };
let ready = false, mode = 'week', anchor = dateKey(Date.now()), editing = null, deleting = null;
let view = new Date();
let historyCategory = 'university';
let category = 'university', timerMode = 'stopwatch', announcedBlock = null;
let personal=personalLogic.defaults(),personalReady=false,personalQueue=Promise.resolve();
const categoryName = (key = category) => personal.focuses[key].name;
window.personalWorkspace={get:()=>personal,isReady:()=>personalReady,update:mutate=>{
  personalQueue=personalQueue.catch(()=>{}).then(async()=>{
    if(!personalReady)throw new Error('Your workspace settings are not loaded.');
    const next=JSON.parse(JSON.stringify(personal));mutate(next);
    const result=await window.api.savePersonal(personalLogic.validate(next));
    if(!result.ok)throw new Error(result.error);
    personal=result.data;render();window.dispatchEvent(new Event('worktimer-personal'));return personal;
  });return personalQueue;
}};
const categoryDays = (completedOnly = false) => daysFor(model, Date.now(), category, completedOnly);
function locked() { return !!running() || !!model.activeBlock; }
const el = { backdrop: $('backdrop'), clearBg: $('clear-bg'), uploadBg: $('upload-bg') };
function running() { return model.sessions.find(s => s.running); }
function status(message) { $('status').textContent = message; }
let queue = Promise.resolve();
function save() {
  const snapshot = JSON.parse(JSON.stringify(model));
  queue = queue.then(async () => {
    try {
      const result = await window.api.saveRecords(snapshot);
      if (!result.ok) throw new Error(result.error);
      status('Saved on this computer.'); return true;
    } catch (err) { status('Could not save: ' + err.message + '. Please retry before closing.'); return false; }
  });
  return queue;
}
function renderClock() {
  const now = Date.now(), days = categoryDays();
  const completed = categoryDays(true)[dateKey(now)] || 0;
  for (const key of ['university', 'commercial']) {
    const minutes = Math.floor((daysFor(model, now, key, true)[dateKey(now)] || 0) / 60);
    const goal=personal.focuses[key].minutes;
    $(key + '-today').textContent = goal===null?minutes+' min':minutes + ' / ' + goal + ' min';
    const button=document.querySelector(`[data-category="${key}"]`);
    button.firstChild.textContent=categoryName(key)+' ';
    document.querySelector(`[data-history-category="${key}"] span`).textContent=categoryName(key);
    document.querySelector(`#session-category option[value="${key}"]`).textContent=categoryName(key);
  }
  document.querySelectorAll('[data-category]').forEach(b => {
    b.setAttribute('aria-pressed', String(b.dataset.category === category));
    b.disabled = locked() && b.dataset.category !== category;
    b.title = b.disabled ? 'Finish or discard the current session before switching category.' : '';
  });
  $('category-hint').textContent = personal.focuses[category].name===(category==='university'?'University':'Commercial')?(category === 'university' ? 'Active learning, problem-solving and assignments.' : 'Build useful products, acquire clients or learn skills tied to income.'):'A little focused work, one session at a time.';
  const minutes = Math.floor(completed / 60);
  const focus=personal.focuses[category];
  const goalText=focus.minutes===null?minutes+' minutes completed today':minutes + ' of ' + focus.minutes + ' minutes completed today' + (minutes >= focus.minutes ? ' · Goal met' : '');
  if($('goal-line').textContent!==goalText)$('goal-line').textContent=goalText;
  $('daily-goal').hidden=focus.minutes===null;
  $('daily-goal').max = focus.minutes||1; $('daily-goal').value = Math.min(focus.minutes||1, completed / 60);
  const count=personalLogic.completions(model,dateKey(now),category,dateKey);
  $('session-goal-line').hidden=focus.sessions===null;
  $('session-goal-line').textContent=count+' of '+focus.sessions+' sessions completed today';
  const b = model.activeBlock;
  $('clock').textContent = b ? formatClock(Math.ceil((b.targetSeconds * 1000 - blocks.elapsed(b, now)) / 1000)) : timerMode === 'block' ? formatClock((Number($('block-minutes').value) || 30) * 60) : formatClock(days[dateKey(now)] || 0);
  $('clock-label').textContent = timerMode === 'block' ? b?.status === 'complete' ? 'Ready to count' : 'Block remaining' : 'Today · ' + categoryName();
  $('week-total').textContent = formatDuration(total(days, period('week', dateKey(now))));
  const active = !!running() || b?.status === 'running';
  document.body.classList.toggle('running', active);
  const action = timerMode === 'stopwatch' ? running() ? 'Stop and save' : 'Start stopwatch' : !b ? 'Start block' : b.status === 'running' ? 'Pause block' : b.status === 'paused' ? 'Resume block' : 'Confirm completed block';
  $('toggle').setAttribute('aria-label', action); $('timer-action').textContent = action;
  document.querySelectorAll('[data-timer]').forEach(button => { button.disabled = locked(); button.setAttribute('aria-pressed', String(button.dataset.timer === timerMode)); });
  $('block-setup').hidden = timerMode !== 'block' || !!b;
  $('block-actions').hidden = !b || b.status === 'complete';
  $('finish-block').disabled = !b || blocks.elapsed(b) <= 0;
  $('block-message').hidden = timerMode !== 'block';
  $('block-message').textContent = b ? (b.status === 'paused' ? 'Paused. ' : '') + formatDuration(blocks.elapsed(b) / 1000) + ' worked · count after confirmation.' : 'Only confirmed work is added to your daily goal.';
  const rewardDays=daysFor(model,now,personal.rewards.focus,true);
  window.dispatchEvent(new CustomEvent('worktimer-metrics',{detail:personalLogic.streak(rewardDays,dateKey(now),personal.rewards.minutes,personal.rewards.days)}));
}
function renderHeatmap() {
  const days = categoryDays(), year = view.getFullYear(), month = view.getMonth()+1;
  const cells = monthGrid(year, month).flat(), max = Math.max(1,...cells.filter(Boolean).map(c => days[c.key] || 0));
  $('month-title').textContent = view.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
  const now = new Date();
  $('next-month').disabled = year*12+month >= now.getFullYear()*12+now.getMonth()+1;
  $('heatmap').replaceChildren();
  for (const cell of cells) {
    const button = document.createElement(cell ? 'button' : 'div');
    button.className = 'day-cell ' + (cell ? 'heat' : 'blank');
    if (cell) {
      const seconds = days[cell.key] || 0;
      button.style.setProperty('--heat', (seconds/max).toFixed(3));
      if(seconds/max > 0.55) button.classList.add('hot');
      button.textContent = cell.day;
      button.title = cell.key + ' — ' + formatDuration(seconds);
      button.setAttribute('aria-label', button.title);
      if (cell.key === dateKey(Date.now())) button.classList.add('today');
      button.onclick = () => { anchor = cell.key; mode = 'day'; renderHistory(); $('period-label').scrollIntoView({ block: 'nearest' }); };
    }
    $('heatmap').append(button);
  }
}
function button(label, action) { const b = document.createElement('button'); b.textContent = label; b.onclick = action; return b; }
function row(title, subtitle, edit, remove) {
  const div = document.createElement('div'); div.className = 'session-row';
  const text = document.createElement('div'), strong = document.createElement('strong'), small = document.createElement('p');
  strong.textContent = title; small.textContent = subtitle; text.append(strong, small); div.append(text);
  if (edit) { const actions = document.createElement('div'); actions.className='row-actions'; const removeButton=button('Delete',remove); removeButton.className='delete-action'; actions.append(button('Edit', edit),removeButton); div.append(actions); }
  $('session-list').append(div);
}
function renderHistory() {
  const range = period(mode, anchor), now = Date.now();
  const days = daysFor(model, now, historyCategory);
  document.querySelectorAll('[data-history-category]').forEach(b => {
    const key = b.dataset.historyCategory;
    b.setAttribute('aria-pressed', String(key === historyCategory));
    $(key === 'university' ? 'period-total' : 'commercial-period-total').textContent = formatDuration(total(daysFor(model, now, key), range));
  });
  $('history-detail-label').textContent = categoryName(historyCategory) + ' sessions';
  document.querySelectorAll('[data-mode]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.mode === mode)));
  const fmt = ms => new Date(ms).toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric'});
  $('period-label').textContent = mode === 'month' ? new Date(range.start).toLocaleDateString('en-GB',{month:'long',year:'numeric'}) : mode === 'day' ? fmt(range.start) : fmt(range.start) + ' – ' + fmt(range.end-1);
  $('next-period').disabled = range.end > Date.now();
  $('daily-totals').replaceChildren();
  for (let d = new Date(range.start); d.getTime() < range.end; d.setDate(d.getDate()+1)) {
    const key=dateKey(d), seconds=days[key]||0;
    if (mode === 'month' && !seconds) continue;
    const b=button(d.toLocaleDateString('en-GB',{weekday:'short',day:'numeric'}) + ' · ' + formatDuration(seconds), () => { mode='day';anchor=key;renderHistory(); });
    b.setAttribute('aria-pressed',String(mode==='day' && key===anchor));
    $('daily-totals').append(b);
  }
  $('session-list').replaceChildren();
  for (const s of [...model.sessions].sort((a,b)=>b.start-a.start)) {
    if ((s.category || 'university') !== historyCategory) continue;
    const end=s.running ? Date.now() : s.end;
    if (s.start >= range.end || end <= range.start) continue;
    const worked=durationMs(s,Date.now(),range); if(worked<=0) continue;
    const full=formatDuration(durationMs(s)/1000), portion=formatDuration(worked/1000);
    row((s.note || categoryName(historyCategory) + ' session') + ' · ' + full + (s.running ? ' · Running' : ''),
      new Date(s.start).toLocaleString('en-GB') + ' → ' + (s.running ? 'now' : new Date(s.end).toLocaleString('en-GB')) + (s.start < range.start || end > range.end ? ' · '+portion+' in this view' : ''),
      s.running ? null : () => openEditor({id:s.id}), () => askDelete({id:s.id}));
  }
  for (const [key,seconds] of Object.entries(model.legacyDays).sort().reverse()) {
    if (historyCategory !== 'university') continue;
    if (seconds > 0 && key >= range.first && key < range.until) row(key + ' · '+formatDuration(seconds), 'Earlier daily total · session times were not recorded', () => openEditor({key}), () => askDelete({key}));
  }
  if (!$('session-list').children.length) row('No sessions in this period', 'Start the timer or add a session manually.');
}
function render() { renderClock(); renderHeatmap(); renderHistory(); }
$('toggle').onclick = async () => {
  if (!ready) return;
  if (timerMode === 'block') {
    const b = model.activeBlock;
    if (!b) {
      const minutes = Number($('block-minutes').value);
      if (!Number.isInteger(minutes) || minutes < 1 || minutes > 240) { status('Choose a whole number from 1 to 240 minutes.'); return; }
      model.activeBlock = blocks.start(crypto.randomUUID(), category, minutes);
    } else if (b.status === 'running') model.activeBlock = blocks.settle(b);
    else if (b.status === 'paused') model.activeBlock = blocks.resume(b);
    else showBlockConfirmation();
    render(); await save(); maybeComplete(); return;
  }
  const s=running(), now=Date.now();
  if (s) { s.end=Math.max(s.start,now);s.running=false; }
  else model.sessions.push({id:crypto.randomUUID(),start:now,end:now,running:true,note:'',category});
  render(); await save();
};
function showBlockConfirmation() {
  const b = model.activeBlock;
  if (!b || b.status !== 'complete' || $('editor').open || $('delete-dialog').open) return;
  $('block-title').textContent = blocks.worked(b) >= b.targetSeconds * 1000 ? 'Block complete' : 'Finish this block early?';
  $('block-summary').textContent = formatDuration(blocks.worked(b) / 1000) + ' of ' + categoryName().toLowerCase() + ' work. Did you work through this time?';
  if (!$('block-dialog').open) $('block-dialog').showModal();
}
function maybeComplete() {
  const b = model.activeBlock;
  if (b?.status === 'running' && blocks.elapsed(b) >= b.targetSeconds * 1000) {
    model.activeBlock = blocks.settle(b); save(); render();
  }
  if (model.activeBlock?.status === 'complete') {
    if (announcedBlock !== model.activeBlock.id) { announcedBlock = model.activeBlock.id; window.api.blockComplete(category).catch(() => {}); }
    showBlockConfirmation();
  }
}
$('finish-block').onclick = async () => { if (!model.activeBlock) return; model.activeBlock = blocks.finish(model.activeBlock); render(); await save(); showBlockConfirmation(); };
$('discard-block').onclick = async () => { if (!confirm('Discard this block? None of its time will be counted.')) return; model.activeBlock = null; render(); await save(); };
$('count-block').onclick = async () => {
  const b = model.activeBlock; if (!b || b.status !== 'complete') return;
  const ids = new Set(model.sessions.map(s => s.id));
  model.sessions.push(...blocks.records(b).filter(s => !ids.has(s.id))); model.activeBlock = null;
  $('block-dialog').close(); render(); await save();
};
$('reject-block').onclick = async () => { model.activeBlock = null; $('block-dialog').close(); render(); await save(); };
document.querySelectorAll('[data-category]').forEach(b => b.onclick = async () => {
  if (locked()) return; category = b.dataset.category; model.selectedCategory = category; render(); await save();
});
document.querySelectorAll('[data-history-category]').forEach(b => b.onclick = () => { historyCategory = b.dataset.historyCategory; renderHistory(); });
document.querySelectorAll('[data-timer]').forEach(b => b.onclick = () => { if (locked()) return; timerMode = b.dataset.timer; renderClock(); });
document.querySelectorAll('[data-minutes]').forEach(b => b.onclick = () => { $('block-minutes').value = b.dataset.minutes; renderClock(); });
$('block-minutes').oninput = renderClock;
setInterval(() => { if(ready) { maybeComplete(); renderClock(); if(running()) renderHistory(); } },1000);
setInterval(() => {
  const s=running(); if(s) { s.end=Math.max(s.start,Date.now());save();renderHeatmap(); }
  const b=model.activeBlock; if(b?.status === 'running') { const settled=blocks.settle(b);model.activeBlock=settled.status==='paused'?blocks.resume(settled):settled;save();maybeComplete(); }
},30000);
// On graceful exit, the main process persists its latest active session endpoint.
function shift(amount) {
  const range=period(mode,anchor), d=new Date(range.start);
  if(mode==='month') d.setMonth(d.getMonth()+amount);else d.setDate(d.getDate()+amount*(mode==='week'?7:1));
  anchor=dateKey(d);renderHistory();
}
$('prev-period').onclick=()=>shift(-1);$('next-period').onclick=()=>shift(1);
$('current-period').onclick=()=>{anchor=dateKey(Date.now());renderHistory();};
document.querySelectorAll('[data-mode]').forEach(b=>b.onclick=()=>{mode=b.dataset.mode;renderHistory();});
$('prev-month').onclick=()=>{view=new Date(view.getFullYear(),view.getMonth()-1,1);renderHeatmap();};
$('next-month').onclick=()=>{view=new Date(view.getFullYear(),view.getMonth()+1,1);renderHeatmap();};
function inputTime(ms) { const d=new Date(ms);return dateKey(ms)+'T'+[d.getHours(),d.getMinutes(),d.getSeconds()].map(v=>String(v).padStart(2,'0')).join(':'); }
function openEditor(target) {
  editing=target;$('edit-error').textContent='';
  const legacy=!!target.key;$('legacy-fields').hidden=!legacy;$('time-fields').hidden=legacy;
  $('session-start').required=!legacy;$('session-end').required=!legacy;$('legacy-minutes').required=legacy;
  $('editor-title').textContent=legacy?'Adjust earlier daily total':target.id?'Edit session':'Add session';
  if(legacy) $('legacy-minutes').value=model.legacyDays[target.key]/60;
  else {
    const end=Math.min(Date.now(),new Date(anchor+'T23:59:00').getTime());
    const s=target.id?model.sessions.find(s=>s.id===target.id):{start:end-3600000,end,note:''};
    $('session-start').value=inputTime(s.start);$('session-end').value=inputTime(s.end);$('session-note').value=s.note||'';
    $('session-category').value=s.category||historyCategory;
    $('session-break-hint').hidden=!s.segments;
  }
  $('editor').showModal();
}
$('add-session').onclick=()=>openEditor({});$('cancel-edit').onclick=()=>$('editor').close();
$('session-form').onsubmit=async event=>{
  event.preventDefault();
  if(editing.key) model.legacyDays[editing.key]=Number($('legacy-minutes').value)*60;
  else {
    const start=new Date($('session-start').value).getTime(),end=new Date($('session-end').value).getTime();
    if(!Number.isFinite(start)||!Number.isFinite(end)||end<=start||end>Date.now()) { $('edit-error').textContent='Finish must be after start and no later than now. Check both dates for overnight sessions.';return; }
    const s={id:editing.id||crypto.randomUUID(),start,end,note:$('session-note').value.trim(),running:false,category:$('session-category').value};
    const original=editing.id && model.sessions.find(record=>record.id===editing.id);
    // Changing a note/category keeps all work intervals; explicit time corrections replace the interval.
    if(original?.segments && inputTime(start)===inputTime(original.start) && inputTime(end)===inputTime(original.end)) {
      s.start=original.start;s.end=original.end;s.segments=original.segments;s.blockId=original.blockId;
    }
    if(editing.id) model.sessions[model.sessions.findIndex(s=>s.id===editing.id)]=s;else model.sessions.push(s);
  }
  $('editor').close();render();await save();
};
function askDelete(target) { deleting=target;$('delete-dialog').showModal(); }
$('cancel-delete').onclick=()=>$('delete-dialog').close();
$('confirm-delete').onclick=async()=>{
  if(deleting.key) delete model.legacyDays[deleting.key];else model.sessions=model.sessions.filter(s=>s.id!==deleting.id);
  $('delete-dialog').close();render();await save();
};
$('export').onclick=async()=>{ const result=await window.api.exportCsv(csv(model,period(mode,anchor),historyCategory));if(!result.canceled) status(result.ok?'CSV exported.':'Export failed: '+result.error); };
// ---- background ----

function applyBackground(url) {
  if (url) {
    el.backdrop.style.backgroundImage = `url("${url}")`;
    el.backdrop.classList.add('has-image');
    el.clearBg.hidden = false;
  } else {
    el.backdrop.style.backgroundImage = '';
    el.backdrop.classList.remove('has-image');
    el.clearBg.hidden = true;
  }
}

el.uploadBg.addEventListener('click', async () => {
  const url = await window.api.chooseBackground();
  if (url) applyBackground(url);
});

el.clearBg.addEventListener('click', async () => {
  await window.api.clearBackground();
  applyBackground(null);
});


(async()=>{
  try {
    const [loaded,settings]=await Promise.all([window.api.loadData(),window.api.loadPersonal()]);model=migrate(loaded);
    if(settings.ok){personal=personalLogic.validate(settings.data);personalReady=true;}
    if (!blocks.validBlock(model.activeBlock)) throw new Error('Saved focus block is invalid. Existing records have not been overwritten.');
    category=model.activeBlock?.category || model.sessions.find(s=>s.running)?.category || model.selectedCategory;
    if(model.activeBlock) timerMode='block';
    // Recover interrupted sessions at their last autosave; never silently count app downtime.
    let recovered=false;
    for(const s of model.sessions) if(s.running) {s.running=false;recovered=true;}
    if(model.activeBlock?.status==='running') {model.activeBlock=blocks.settle(model.activeBlock,model.activeBlock.startedAt);recovered=true;}
    applyBackground(loaded.backgroundUrl);ready=true;render();
    window.dispatchEvent(new Event('worktimer-personal'));
    if(!personalReady)status('Timer ready. Workspace settings could not load; existing notes have not been changed.');
    if(recovered) {await save();status('Recovered interrupted timer at its last save. You can edit its finish time.');}
    maybeComplete();
  } catch(err) {status('Could not load records: '+err.message);$('toggle').disabled=true;}
})();
