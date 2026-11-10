document.body.classList.toggle('embedded-ledger', new URLSearchParams(location.search).get('embedded') === '1');
let state = {events: [], manual_sessions: []};
let historyPage=0, completingCatchup=false;
const catchupPinKey = 'study-catchup-up-next';
let pinnedCatchupId = null;
try { pinnedCatchupId = localStorage.getItem(catchupPinKey); } catch {}

const categories = {study: 'Study', project: 'Project', personal: 'Personal', break: 'Break'};
const statuses = {attended: 'Attended', missed: 'Missed', cancelled: 'Cancelled / N/A', unreviewed: 'Undo'};

function londonDate(value) {
  const parts = new Intl.DateTimeFormat('en-GB', {timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit'}).formatToParts(value);
  const p = Object.fromEntries(parts.map(x => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}`;
}
let today = londonDate(new Date());
const londonHour = Number(new Intl.DateTimeFormat('en-GB', {timeZone: 'Europe/London', hour: '2-digit', hourCycle: 'h23'}).format(new Date()));
let selectedDate = londonHour < 21 ? addDays(today, -1) : today;

function addDays(day, amount) {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + amount);
  return d.toISOString().slice(0, 10);
}
function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
}
function dayLabel(day) {
  return new Intl.DateTimeFormat('en-GB', {weekday:'long', day:'numeric', month:'long', timeZone:'Europe/London'}).format(new Date(`${day}T12:00:00Z`));
}
function timeLabel(value) {
  return new Intl.DateTimeFormat('en-GB', {hour:'2-digit', minute:'2-digit', timeZone:'Europe/London'}).format(new Date(value));
}
function eventTimeLabel(e) {
  return e.start_time.length <= 10 ? 'All day' : `${timeLabel(e.start_time)}–${timeLabel(e.end_time)}`;
}
function hours(minutes) {
  minutes = Math.floor(minutes + 1e-8);
  const h = Math.floor(minutes / 60), m = minutes % 60;
  return h ? `${h}h ${m ? `${m}m` : ''}`.trim() : `${m}m`;
}
function safeUrl(value) {
  try { const u = new URL(value); return u.protocol === 'https:' ? u.href : ''; } catch { return ''; }
}
function toast(message, undo) {
  const el=document.getElementById('toast');el.replaceChildren(document.createTextNode(message));
  if(undo){const button=document.createElement('button');button.textContent='Undo';button.type='button';
    button.onclick=async()=>{button.disabled=true;try{await undo();toast('Added back to catch-up.');}catch(error){toast(error.message);}};el.append(button);}
  el.classList.add('show');clearTimeout(toast.timer);
  const dismiss=()=>{if(el.matches(':hover,:focus-within')){toast.timer=setTimeout(dismiss,2000);return;}el.classList.remove('show');};
  toast.timer=setTimeout(dismiss,undo?12000:3600);
}
async function load() {
  const response = await fetch('/api/state');
  if (!response.ok) throw new Error('Could not load tracker data');
  state = await response.json(); render();
}
async function post(path, payload, renderNow=true) {
  const response = await fetch(path, {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(payload)});
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || 'Could not save');
  state = result; if(renderNow)render();
}
function render() {
  today = londonDate(new Date());
  const windowStart = addDays(today, -29);
  const recentEvents = state.events.filter(e => e.start_time.slice(0,10) >= windowStart && e.start_time.slice(0,10) <= today);
  const attended = recentEvents.filter(e => e.category === 'study' && e.attendance === 'attended').reduce((n,e) => n + (e.actual_minutes ?? e.scheduled_minutes), 0);
  const timer = state.manual_sessions.filter(s => s.source === 'timer' && s.day >= windowStart && s.day <= today).reduce((n,s) => n + (Number.isFinite(s.duration_ms) ? s.duration_ms / 60000 : 0), 0);
  const pending = recentEvents.filter(e => e.attendance === 'unreviewed' && new Date(e.end_time) <= new Date()).length;
  const open = state.events.filter(e => e.attendance === 'missed' && !e.catchup_done).length;
  document.getElementById('study-total').textContent = hours(attended + timer);
  document.getElementById('pending-total').textContent = String(pending);
  document.getElementById('catchup-total').textContent = String(open);
  document.getElementById('study-time-breakdown').textContent = `${hours(timer)} Timer · ${hours(attended)} attendance`;
  renderDay(); renderCatchup();
}
function renderDay() {
  const dateInput = document.getElementById('review-date');
  dateInput.value = selectedDate;
  document.getElementById('review-title').textContent = dayLabel(selectedDate);
  const items = state.events.filter(e => e.start_time.slice(0,10) === selectedDate);
  const reviewed = items.filter(e => e.attendance !== 'unreviewed').length;
  document.getElementById('day-progress').textContent = items.length ? `${reviewed} of ${items.length} reviewed` : 'No calendar events';
  document.getElementById('day-count').textContent = items.length ? `${items.length} event${items.length === 1 ? '' : 's'}` : '';
  document.getElementById('events').innerHTML = items.length ? items.map(eventHtml).join('') : '<div class="empty"><strong>Clear day.</strong>Choose another date or record your study time in Timer.</div>';
}
function eventHtml(e) {
  const url = safeUrl(e.url);
  const title = url ? `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(e.title)}</a>` : esc(e.title);
  const buttons = Object.entries(statuses).map(([key,label]) => `<button type="button" class="status ${key} ${e.attendance === key ? 'active' : ''}" data-action="status" data-id="${esc(e.id)}" data-value="${key}">${label}</button>`).join('');
  const options = Object.entries(categories).map(([key,label]) => `<option value="${key}" ${e.category === key ? 'selected' : ''}>${label}</option>`).join('');
  const actual = e.attendance === 'attended' && e.category === 'study' ? `<div class="minutes-edit"><label>Actual study minutes <input type="number" min="0" max="1440" value="${e.actual_minutes ?? e.scheduled_minutes}" data-action="actual" data-id="${esc(e.id)}"></label> <span>Scheduled: ${hours(e.scheduled_minutes)}</span></div>` : '';
  return `<article class="event"><div class="event-top"><div class="event-time">${eventTimeLabel(e)}</div><div class="event-main"><div class="event-title">${title}</div>${e.location ? `<div class="event-sub">${esc(e.location)}</div>` : ''}</div></div><div class="event-controls"><select class="category" aria-label="Category for ${esc(e.title)}" data-action="category" data-id="${esc(e.id)}">${options}</select><div class="status-buttons">${buttons}</div></div>${actual}</article>`;
}
function renderCatchup() {
  const missed=state.events.filter(e=>e.attendance==='missed');
  const open=missed.filter(e=>!e.catchup_done).sort((a,b)=>a.start_time.localeCompare(b.start_time));
  const completed=missed.filter(e=>e.catchup_done).sort((a,b)=>b.start_time.localeCompare(a.start_time));
  const pinnedIndex = open.findIndex(item => item.id === pinnedCatchupId);
  if (pinnedIndex > 0) open.unshift(open.splice(pinnedIndex, 1)[0]);
  document.getElementById('catchup-list').innerHTML = open.length ? open.map(item => {
    const id = esc(item.id);
    const title = esc(item.title);
    const pinned = item.id === pinnedCatchupId;
    return `<article class="catchup-item" data-catchup-id="${id}">
      <div class="catchup-date">${pinned ? '<span class="catchup-up-next">Up next</span> · ' : ''}${esc(dayLabel(item.start_time.slice(0,10)))}</div>
      <div class="catchup-name">${title}</div>
      <div class="catchup-actions">
        <button type="button" class="catchup-done" data-action="complete-catchup" data-id="${id}" aria-label="Mark ${title} done"><span aria-hidden="true">✓</span> Done</button>
        <button type="button" class="catchup-pin" data-action="pin-catchup" data-id="${id}" aria-label="${pinned ? 'Unpin' : 'Pin'} ${title} ${pinned ? 'from' : 'as'} Up next">${pinned ? 'Unpin' : 'Pin as next'}</button>
      </div>
    </article>`;
  }).join('') : '<div class="empty"><strong>All clear.</strong>No missed events waiting to be covered.</div>';
  const history=document.getElementById('catchup-history');history.hidden=!completed.length;if(!completed.length)history.open=false;
  document.getElementById('catchup-history-label').textContent=`Completed · ${completed.length}`;
  historyPage=Math.max(0,Math.min(historyPage,Math.ceil(completed.length/5)-1));
  document.getElementById('catchup-history-list').innerHTML=completed.slice(historyPage*5,historyPage*5+5).map(e=>`<div class="history-row"><div><span class="catchup-date">${esc(dayLabel(e.start_time.slice(0,10)))}</span><p>${esc(e.title)}</p></div><button type="button" data-action="reopen-catchup" data-id="${esc(e.id)}" aria-label="Reopen ${esc(e.title)}">Reopen</button></div>`).join('');
  document.getElementById('catchup-history-pages').innerHTML=completed.length>5?`<button type="button" data-action="history-newer" ${historyPage===0?'disabled':''}>‹ Newer</button><span>${historyPage*5+1}–${Math.min(completed.length,historyPage*5+5)} of ${completed.length}</span><button type="button" data-action="history-older" ${(historyPage+1)*5>=completed.length?'disabled':''}>Older ›</button>`:'';
}
async function completeCatchup(button) {
  if(completingCatchup)return;completingCatchup=true;
  const id=button.dataset.id,row=button.closest('.catchup-item'),list=document.getElementById('catchup-list');
  const position=[...list.children].indexOf(row),scroll=list.scrollTop;
  document.querySelectorAll('.catchup-done').forEach(item=>item.disabled=true);
  try{
    await post('/api/event',{id,catchup_done:true},false);
    if(!matchMedia('(prefers-reduced-motion: reduce)').matches)await row.animate([{opacity:1,transform:'translateY(0)'},{opacity:0,transform:'translateY(-6px)'}],{duration:160,easing:'ease-out',fill:'forwards'}).finished;
    render();list.scrollTop=scroll;
    const remaining=list.querySelectorAll('.catchup-done');
    (remaining[Math.min(position,remaining.length-1)]||document.getElementById('catchup-title')).focus({preventScroll:true});
    toast('Done. One less thing to catch up on.',()=>post('/api/event',{id,catchup_done:false}));
  }catch(error){render();toast(error.message);}finally{completingCatchup=false;}
}
document.addEventListener('click', async event => {
  const button = event.target.closest('button[data-action]');
  if (!button) return;
  try {
    if (button.dataset.action === 'pin-catchup') {
      if (completingCatchup) return;
      const id = button.dataset.id;
      pinnedCatchupId = pinnedCatchupId === id ? null : id;
      try {
        if (pinnedCatchupId) localStorage.setItem(catchupPinKey, pinnedCatchupId);
        else localStorage.removeItem(catchupPinKey);
      } catch {}
      renderCatchup();
      const list = document.getElementById('catchup-list');
      const pinButton = [...list.querySelectorAll('.catchup-pin')].find(item => item.dataset.id === id);
      if (pinnedCatchupId) list.scrollTop = 0;
      pinButton?.focus();
      return;
    }
    if(button.dataset.action==='complete-catchup'){await completeCatchup(button);return;}
    if(button.dataset.action==='reopen-catchup'){await post('/api/event',{id:button.dataset.id,catchup_done:false});document.getElementById('catchup-history').open=false;[...document.querySelectorAll('.catchup-done')].find(item=>item.dataset.id===button.dataset.id)?.focus({preventScroll:true});toast('Added back to catch-up.');return;}
    if(button.dataset.action==='history-newer'||button.dataset.action==='history-older'){historyPage+=button.dataset.action==='history-older'?1:-1;renderCatchup();const next=document.querySelector('#catchup-history-pages [data-action="'+button.dataset.action+'"]:not(:disabled)')||document.querySelector('#catchup-history-pages button:not(:disabled)');next?.focus({preventScroll:true});return;}
    if (button.dataset.action === 'status') await post('/api/event', {id:button.dataset.id, attendance:button.dataset.value});
  } catch (error) { toast(error.message); }
});
document.addEventListener('change', async event => {
  const element = event.target;
  const action = element.dataset.action;
  if (!action) return;
  const id = element.dataset.id;
  try {
    if (action === 'category') await post('/api/event', {id, category:element.value});
    if (action === 'actual') await post('/api/event', {id, actual_minutes:element.value === '' ? null : Number(element.value)});
  } catch (error) { toast(error.message); }
});
document.getElementById('previous-day').addEventListener('click', () => { selectedDate = addDays(selectedDate, -1); renderDay(); });
document.getElementById('next-day').addEventListener('click', () => { selectedDate = addDays(selectedDate, 1); renderDay(); });
document.getElementById('review-date').addEventListener('change', event => { selectedDate = event.target.value; renderDay(); });
document.getElementById('review-today').addEventListener('click', () => { selectedDate=today; renderDay(); });
document.getElementById('open-import').addEventListener('click',()=>document.getElementById('import-dialog').showModal());
document.querySelectorAll('[data-close]').forEach(button=>button.addEventListener('click',()=>document.getElementById(button.dataset.close).close()));
document.getElementById('import-form').addEventListener('submit', async event => {
  event.preventDefault();
  const file = document.getElementById('calendar-file').files[0];
  const result = document.getElementById('import-result');
  const button = event.target.querySelector('button');
  if (!file) return;
  if (file.size > 2000000) { result.textContent = 'Choose a file smaller than 2 MB.'; return; }
  button.disabled = true;
  result.textContent = 'Importing calendar…';
  try {
    const response = await fetch('/api/import', {
      method: 'POST', headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({filename: file.name, content: await file.text()})
    });
    const imported = await response.json();
    if (!response.ok) throw new Error(imported.error || 'Could not import calendar');
    state = imported;
    render();
    result.textContent = `${imported.imported} events imported. Your previous review choices were preserved.`;
  } catch (error) {
    result.textContent = error.message;
  } finally {
    button.disabled = false;
  }
});
load().catch(error => toast(error.message));

// A browser-only appearance preference; embedded Worktimer keeps both views in sync.
(() => {
  const params = new URLSearchParams(location.search);
  let theme = params.get('theme');
  if (!['light','dark'].includes(theme)) {try {theme=localStorage.getItem('study-ledger-theme');} catch {}}
  const toggle=document.createElement('button'); toggle.type='button'; toggle.className='ledger-theme-toggle';
  document.querySelector('.workspace-nav')?.append(toggle);
  function apply(value, notify=false) {
    theme=value==='dark'?'dark':'light'; document.documentElement.dataset.theme=theme;
    try {localStorage.setItem('study-ledger-theme',theme);} catch {}
    toggle.textContent=theme==='dark'?'Light mode':'Dark mode'; toggle.setAttribute('aria-label','Switch to '+(theme==='dark'?'light':'dark')+' mode');
    if(notify && params.get('embedded')==='1' && window.parent!==window) window.parent.postMessage({type:'worktimer-theme',theme},'*');
  }
  toggle.addEventListener('click',()=>apply(theme==='dark'?'light':'dark',true)); apply(theme);
  window.addEventListener('message',event=>{
    if(params.get('embedded')!=='1' || event.source!==window.parent || !['null','file://'].includes(event.origin)) return;
    if(event.data?.type==='worktimer-theme' && ['light','dark'].includes(event.data.theme)) apply(event.data.theme);
    if(event.data?.type==='worktimer-review-date' && /^\d{4}-\d{2}-\d{2}$/.test(event.data.day||'')) {
      selectedDate=event.data.day;renderDay();
      document.getElementById('events').scrollTop=0;
      const heading=document.getElementById('review-title');heading.tabIndex=-1;heading.focus({preventScroll:true});
      if(innerWidth<=720)document.querySelector('.review-panel').scrollIntoView({block:'start'});
    }
    if(event.data?.type==='worktimer-timer-sync') {
      const note=document.getElementById('timer-sync-state');
      note.textContent=event.data.state==='error'?'Timer sync paused — saved Timer records are safe.':event.data.state==='syncing'?'Syncing Timer…':'';
      if(event.data.state==='synced'&&!(document.hasFocus()&&document.activeElement?.matches('input,select,textarea')))load().catch(error=>toast(error.message));
    }
    if(event.data?.type==='worktimer-ledger-refresh') {
      if(document.activeElement?.matches('input,select,textarea')) {toast('Calendar updated. Finish your edit, then reload to see new events.'); return;}
      load().catch(error=>toast(error.message));
    }
  });
})();
