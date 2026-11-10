'use strict';

(() => {
  const timer = document.getElementById('timer-view');
  const panel = document.getElementById('ledger-view');
  const frame = document.getElementById('ledger-frame');
  const loading = document.getElementById('ledger-loading');
  const retry = document.getElementById('ledger-retry');
  let opening = null, loaded = false, active = 'timer';
  let timerScroll = 0;
  let reviewDay = null;
  function sendStudySync(state){if(frame.getAttribute('src'))frame.contentWindow.postMessage({type:'worktimer-timer-sync',state:state.state,lastSync:state.lastSync},new URL(frame.src).origin);}
  window.api.onStudySync(sendStudySync);
  function refreshStudySync(){window.api.studySyncStatus().then(state=>state.state==='error'?window.api.retryStudySync():state).then(sendStudySync).catch(()=>{});}
  function sendReviewDay(){
    if(!reviewDay||!loaded||!frame.getAttribute('src'))return;
    frame.contentWindow.postMessage({type:'worktimer-review-date',day:reviewDay},new URL(frame.src).origin);
    reviewDay=null;
  }

  async function openLedger() {
    if (loaded || opening) return opening;
    loading.hidden = false; retry.hidden = true;
    loading.querySelector('strong').textContent = 'Opening Study Ledger…';
    document.getElementById('ledger-error').textContent = 'Your existing attendance and catch-up records.';
    opening = (async () => {
      try {
        const result = await window.api.ensureLedger();
        if (!result.ok) throw new Error(result.error);
        // Keep the iframe alive across tab switches: no lost forms or scroll position.
        const url = new URL(result.url);
        url.searchParams.set('embedded', '1');
        url.searchParams.set('theme', document.documentElement.dataset.theme || 'light');
        frame.src = url.href;
      } catch (error) {
        loading.querySelector('strong').textContent = 'Study Ledger could not open';
        document.getElementById('ledger-error').textContent = error.message;
        retry.hidden = false;
      } finally { opening = null; }
    })();
    return opening;
  }

  frame.addEventListener('load', () => {
    if (!frame.getAttribute('src')) return;
    loaded = true; frame.hidden = false; loading.hidden = true;
    refreshStudySync();
    sendReviewDay();
  });
  function select(view) {
    if (!['timer', 'ledger'].includes(view)) return;
    if (active === 'timer' && view !== 'timer') timerScroll = window.scrollY;
    active = view;
    timer.hidden = view !== 'timer'; panel.hidden = view !== 'ledger';
    document.body.classList.toggle('ledger-open', view === 'ledger');
    document.querySelectorAll('[data-workspace]').forEach(button => {
      const selected = button.dataset.workspace === view;
      button.setAttribute('aria-selected', String(selected));
      button.tabIndex = selected ? 0 : -1;
    });
    window.scrollTo(0, view === 'timer' ? timerScroll : 0);
    if (view === 'ledger') {openLedger();if(loaded)refreshStudySync();}
  }
  document.querySelectorAll('[data-workspace]').forEach(button => {
    button.addEventListener('click', () => select(button.dataset.workspace));
    button.addEventListener('keydown', event => {
      if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
      event.preventDefault();
      const target = event.key === 'Home' ? 'timer' : event.key === 'End' ? 'ledger' : active === 'timer' ? 'ledger' : 'timer';
      select(target); document.querySelector(`[data-workspace="${target}"]`).focus();
    });
  });
  retry.addEventListener('click', openLedger);
  window.addEventListener('worktimer-review-day',event=>{
    if(!/^\d{4}-\d{2}-\d{2}$/.test(event.detail?.day||''))return;
    reviewDay=event.detail.day;select('ledger');sendReviewDay();
  });
  window.api.onWorkspaceView(select);
  window.api.workspaceConfig().then(config => select(config.view)).catch(() => select('timer'));

  // Showing the ledger never pauses, confirms or changes a timer.
  function updateTimerStatus() {
    const action = document.getElementById('timer-action').textContent;
    const running = document.body.classList.contains('running');
    document.getElementById('workspace-timer-status').textContent = running
      ? 'Timer running · ' + document.getElementById('clock').textContent
      : action === 'Resume block' ? 'Timer paused' : action === 'Confirm completed block' ? 'Block ready to confirm' : '';
  }
  new MutationObserver(updateTimerStatus).observe(document.getElementById('clock'), { childList: true, characterData: true, subtree: true });
  new MutationObserver(updateTimerStatus).observe(document.getElementById('timer-action'), { childList: true });
  updateTimerStatus();
})();
