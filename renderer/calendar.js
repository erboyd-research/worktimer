'use strict';
(() => {
  const api = window.api.calendar;
  const byId = id => document.getElementById(id);
  const dialog = byId('calendar-dialog');
  let state = {}, busy = false, syncing = false;
  const controls = ['calendar-configure','calendar-connect','calendar-refresh','calendar-sync','calendar-disconnect'];
  function render() {
    byId('calendar-connected').hidden = !state.connected;
    byId('calendar-connect').hidden = !!state.connected;
    byId('calendar-connect').disabled = busy;
    byId('calendar-status').textContent = state.connected
      ? 'Connected · ' + (state.lastSync ? 'Last synced ' + new Date(state.lastSync).toLocaleString('en-GB') : 'Not synced yet')
      : state.configured ? 'Ready to connect to Google Calendar.' : 'Google Calendar isn’t configured in this development build yet. Setup is handled by the app developer.';
    const choices = byId('calendar-choices'); choices.replaceChildren();
    for (const calendar of state.calendars || []) {
      const label = document.createElement('label');
      const input = document.createElement('input'); input.type='checkbox'; input.checked=state.selected.includes(calendar.id); input.disabled=busy;
      input.addEventListener('change',() => operation(() => api.select([...choices.querySelectorAll('input:checked')].map(item => item.value))));
      input.value=calendar.id; label.append(input,document.createTextNode(calendar.name + (calendar.primary ? ' (primary)' : ''))); choices.append(label);
    }
  }
  async function operation(action, message, connecting = false) {
    if (busy) return;
    busy=true; byId('calendar-error').textContent=''; controls.forEach(id=>byId(id).disabled=true);
    byId('calendar-cancel').hidden=!connecting;
    if (message) byId('calendar-status').textContent=message;
    try {
      const result=await action();
      if (!result.ok) throw new Error(result.error);
      state=result; render();
    } catch(error) {
      const latest=await api.status(); if(latest.ok) {state=latest;render();}
      byId('calendar-error').textContent=error.message;
    }
    finally { busy=false; controls.forEach(id=>byId(id).disabled=false); byId('calendar-choices').querySelectorAll('input').forEach(input=>input.disabled=false); byId('calendar-cancel').hidden=true; }
  }
  async function sync() {
    if (busy || syncing) return;
    syncing=true;
    try { await operation(async () => {
      const result=await api.sync();
      if(result.ok) {
        const frame=byId('ledger-frame');
        if(frame.getAttribute('src')) frame.contentWindow.postMessage({type:'worktimer-ledger-refresh'},new URL(frame.src).origin);
      }
      return result;
    },'Syncing selected calendars…'); } finally { syncing=false; }
  }
  byId('calendar-open').addEventListener('click',async () => { dialog.showModal(); await operation(()=>api.status()); });
  byId('calendar-close').addEventListener('click',() => dialog.close());
  byId('calendar-configure').addEventListener('click',() => operation(()=>api.configure(),'Reading desktop OAuth settings…'));
  byId('calendar-connect').addEventListener('click',() => operation(()=>api.connect(),'Complete Google sign-in in your browser…',true));
  byId('calendar-cancel').addEventListener('click',() => api.cancel());
  byId('calendar-refresh').addEventListener('click',() => operation(()=>api.list(),'Refreshing calendar list…'));
  byId('calendar-sync').addEventListener('click',sync);
  byId('calendar-disconnect').addEventListener('click',() => operation(()=>api.disconnect(),'Disconnecting Google Calendar…'));
  try { byId('calendar-auto').checked = localStorage.getItem('worktimer-calendar-auto') === 'true'; } catch {}
  byId('calendar-auto').addEventListener('change',() => {try {localStorage.setItem('worktimer-calendar-auto',String(byId('calendar-auto').checked));} catch {}});
  // Explicitly opt in. No background schedule or process is installed on the OS.
  setInterval(async () => {
    if(!byId('calendar-auto').checked || busy || syncing) return;
    const status=await api.status();
    if(status.ok && status.connected) {state=status; await sync();}
  },15*60*1000);
})();
