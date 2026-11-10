'use strict';

const http = require('http');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { spawn } = require('child_process');

function requestedView(argv) {
  const option = argv.find(value => /^--view=(timer|ledger)$/.test(value));
  return option ? option.slice('--view='.length) : null;
}

function ledgerConfig(env = process.env) {
  const url = new URL(env.WORKTIMER_LEDGER_URL || 'http://127.0.0.1:8765/');
  if (url.protocol !== 'http:' || url.hostname !== '127.0.0.1' || url.username || url.password) {
    throw new Error('Study Ledger must use the local 127.0.0.1 server.');
  }
  url.pathname = '/'; url.search = ''; url.hash = '';
  const locationFile=path.join(__dirname,'..','resources','ledger-location.json');
  let location;
  if(!env.WORKTIMER_LEDGER_DIR&&fs.existsSync(locationFile))location=JSON.parse(fs.readFileSync(locationFile,'utf8')).directory;
  const directory = env.WORKTIMER_LEDGER_DIR || location || path.join(__dirname,'..','study');
  const bundledPython = path.join(os.homedir(), '.cache', 'codex-runtimes', 'codex-primary-runtime', 'dependencies', 'python', 'python.exe');
  return {
    url: url.href,
    directory,
    python: env.WORKTIMER_PYTHON || (fs.existsSync(bundledPython) ? bundledPython : process.platform==='win32'?'py':'python3'),
    autoStart: env.WORKTIMER_LEDGER_AUTOSTART !== '0',
  };
}

function probeLedger(url) {
  return new Promise(resolve => {
    const request = http.get(new URL('/api/state', url), response => {
      if (response.statusCode !== 200) { response.resume(); resolve(false); return; }
      let body = '';
      response.setEncoding('utf8');
      response.on('data', chunk => {
        body += chunk;
        if (body.length > 8 * 1024 * 1024) { request.destroy(); resolve(false); }
      });
      response.on('end', () => {
        try {
          const state = JSON.parse(body);
          resolve(Array.isArray(state.events) && Array.isArray(state.manual_sessions));
        } catch { resolve(false); }
      });
      response.on('error', () => resolve(false));
    });
    request.setTimeout(1200, () => { request.destroy(); resolve(false); });
    request.on('error', () => resolve(false));
  });
}

function launchLedger(config) {
  const script = path.join(config.directory, 'app.py');
  if (!fs.existsSync(script)) throw new Error('Study Ledger could not be found on this computer.');
  const log = fs.openSync(path.join(config.directory, 'worktimer-server.log'), 'a');
  const args = config.python === 'py' ? ['-3', script, 'serve'] : [script, 'serve'];
  let child;
  try {
    child = spawn(config.python, args, { cwd: config.directory, detached: true, windowsHide: true, stdio: ['ignore', log, log] });
  } finally { fs.closeSync(log); }
  return new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('spawn', () => { child.unref(); resolve(); });
  });
}

async function ensureLedger(config, dependencies = {}) {
  const probe = dependencies.probe || probeLedger;
  const launch = dependencies.launch || launchLedger;
  const delay = dependencies.delay || (ms => new Promise(resolve => setTimeout(resolve, ms)));
  if (await probe(config.url)) return { ok: true, url: config.url };
  if (!config.autoStart) return { ok: false, error: 'Study Ledger is unavailable. Start it and try again.' };
  try {
    await launch(config);
    for (let attempt = 0; attempt < 30; attempt++) {
      await delay(200);
      if (await probe(config.url)) return { ok: true, url: config.url };
    }
    return { ok: false, error: 'Study Ledger did not start. Try again, or open its existing launcher.' };
  } catch (error) { return { ok: false, error: error.message }; }
}

module.exports = { requestedView, ledgerConfig, probeLedger, ensureLedger };
