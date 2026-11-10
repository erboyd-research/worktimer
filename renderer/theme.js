'use strict';
(() => {
  let theme = 'light';
  try { theme = localStorage.getItem('worktimer-theme') === 'dark' ? 'dark' : 'light'; } catch {}
  function apply(value) {
    theme = value === 'dark' ? 'dark' : 'light';
    document.documentElement.dataset.theme = theme;
    try { localStorage.setItem('worktimer-theme',theme); } catch {}
    const button = document.getElementById('theme-toggle');
    if (button) { button.textContent = theme === 'dark' ? 'Light mode' : 'Dark mode'; button.setAttribute('aria-label','Switch to ' + (theme === 'dark' ? 'light' : 'dark') + ' mode'); }
    const frame = document.getElementById('ledger-frame');
    if (frame?.getAttribute('src')) frame.contentWindow.postMessage({type:'worktimer-theme',theme},new URL(frame.src).origin);
  }
  apply(theme);
  document.addEventListener('DOMContentLoaded',() => {
    apply(theme);
    document.getElementById('theme-toggle').addEventListener('click',() => apply(theme === 'dark' ? 'light' : 'dark'));
    document.getElementById('ledger-frame').addEventListener('load',() => apply(theme));
  });
  window.addEventListener('message',event => {
    const frame = document.getElementById('ledger-frame');
    if (!frame?.getAttribute('src') || event.source !== frame.contentWindow || event.origin !== new URL(frame.src).origin) return;
    if (event.data?.type === 'worktimer-theme' && ['light','dark'].includes(event.data.theme)) apply(event.data.theme);
  });
})();
