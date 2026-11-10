'use strict';
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const crypto = require('node:crypto');
const SCOPES = ['https://www.googleapis.com/auth/calendar.calendarlist.readonly', 'https://www.googleapis.com/auth/calendar.events.readonly'];
const TOKEN_URL = 'https://oauth2.googleapis.com/token';

function credentialsFrom(json) {
  const value = json?.installed;
  if (!value || typeof value.client_id !== 'string' || !/^[A-Za-z0-9_.-]+\.apps\.googleusercontent\.com$/.test(value.client_id) || typeof value.client_secret !== 'string' || value.client_secret.length > 512) {
    throw new Error('Choose the Google OAuth JSON downloaded for a Desktop app.');
  }
  return { client_id: value.client_id, client_secret: value.client_secret };
}

function normalizeEvent(event, calendar) {
  const start = event.start?.dateTime || event.start?.date;
  const end = event.end?.dateTime || event.end?.date;
  if (!event.id || !start || !end || event.status === 'cancelled') return null;
  return { id: calendar.primary ? event.id : `${calendar.id}:${event.id}`, summary: event.summary || '(Untitled event)', start, end, url: event.htmlLink || '', location: event.location || '' };
}

// A short-lived listener bound to an OS-assigned loopback port, independent of the ledger port.
async function authorizationCode(openExternal, clientId, {timeoutMs = 180000} = {}) {
  const state = crypto.randomBytes(32).toString('base64url');
  const verifier = crypto.randomBytes(48).toString('base64url');
  let finish, fail, timer, settled = false;
  const result = new Promise((resolve, reject) => { finish = resolve; fail = reject; });
  // A browser-open failure may happen before the caller starts awaiting the callback.
  result.catch(() => {});
  const server = http.createServer((request, response) => {
    const url = new URL(request.url, 'http://127.0.0.1');
    const reply = (code, message) => { response.writeHead(code, {'Content-Type':'text/plain; charset=utf-8','Cache-Control':'no-store','Content-Security-Policy':"default-src 'none'"}); response.end(message); };
    if (request.method !== 'GET' || url.pathname !== '/oauth/callback') { reply(404, 'Not found'); return; }
    if (url.searchParams.get('state') !== state) { reply(400, 'Invalid sign-in response. Return to Worktimer.'); return; }
    if (url.searchParams.has('error')) { reply(200, 'Connection was not approved. You can return to Worktimer.'); settle(new Error('Google Calendar connection was cancelled.')); return; }
    const code = url.searchParams.get('code');
    if (!code || code.length > 4096) { reply(400, 'Missing sign-in response.'); return; }
    reply(200, 'Google authorization received. Return to Worktimer to finish connecting.');
    settle(null, {code, verifier, redirect_uri: redirectUri});
  });
  function settle(error, value) {
    if (settled) return;
    settled = true; clearTimeout(timer); server.close();
    if (error) fail(error); else finish(value);
  }
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  const redirectUri = `http://127.0.0.1:${server.address().port}/oauth/callback`;
  const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  url.search = new URLSearchParams({client_id:clientId,redirect_uri:redirectUri,response_type:'code',scope:SCOPES.join(' '),state,code_challenge:crypto.createHash('sha256').update(verifier).digest('base64url'),code_challenge_method:'S256',access_type:'offline',prompt:'consent'}).toString();
  timer = setTimeout(() => settle(new Error('Sign-in timed out. Click Connect to try again.')), timeoutMs);
  try { await openExternal(url.href); } catch { settle(new Error('Could not open the browser for Google sign-in.')); }
  return {result, cancel:() => settle(new Error('Google Calendar connection was cancelled.'))};
}

class GoogleCalendar {
  constructor({directory, safeStorage, openExternal, applicationCredentials, fetchImpl = fetch, now = Date.now}) {
    this.file = path.join(directory, 'google-calendar.encrypted');
    this.safeStorage = safeStorage; this.openExternal = openExternal; this.fetch = fetchImpl; this.now = now;
    this.pending = null; this.busy = false;
    this.applicationCredentials = applicationCredentials ? credentialsFrom(applicationCredentials) : null;
  }
  read() {
    if (!fs.existsSync(this.file)) return this.applicationCredentials ? {credentials:this.applicationCredentials} : {};
    if (!this.safeStorage.isEncryptionAvailable()) throw new Error('Secure local storage is unavailable.');
    try {
      const data = JSON.parse(this.safeStorage.decryptString(fs.readFileSync(this.file)));
      if (!data.credentials && this.applicationCredentials) data.credentials=this.applicationCredentials;
      return data;
    }
    catch { throw new Error('Calendar settings could not be unlocked. Import your desktop OAuth JSON again.'); }
  }
  write(value) {
    if (!this.safeStorage.isEncryptionAvailable()) throw new Error('Secure local storage is unavailable; credentials were not saved.');
    fs.mkdirSync(path.dirname(this.file), {recursive:true});
    fs.writeFileSync(this.file + '.tmp', this.safeStorage.encryptString(JSON.stringify(value)));
    fs.renameSync(this.file + '.tmp', this.file);
  }
  status() {
    const data = this.read();
    return { configured:!!data.credentials, connected:!!data.tokens?.refresh_token, calendars:data.calendars || [], selected:data.selected || [], lastSync:data.lastSync || null, connecting:!!this.pending };
  }
  configure(json) {
    if (this.busy) throw new Error('Finish the current calendar operation first.');
    const credentials = credentialsFrom(json);
    this.write({credentials});
    return this.status();
  }
  async tokenRequest(params) {
    const response = await this.fetch(TOKEN_URL, {method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams(params).toString(),signal:AbortSignal.timeout(20000),redirect:'error'});
    const json = await response.json();
    if (!response.ok || !json.access_token) throw new Error(json.error === 'invalid_grant' ? 'Google authorization expired or was revoked. Disconnect and connect again.' : 'Google could not authorize this app. Check the desktop OAuth setup and try again.');
    return json;
  }
  async connect() {
    if (this.busy) throw new Error('A calendar operation is already in progress.');
    const data = this.read();
    if (!data.credentials) throw new Error('Google sign-in is not configured in this development build. The app developer must register Worktimer’s Google client first.');
    this.busy = true;
    try {
      this.pending = await authorizationCode(this.openExternal, data.credentials.client_id);
      const {code,verifier,redirect_uri} = await this.pending.result;
      const token = await this.tokenRequest({...data.credentials,code,redirect_uri,code_verifier:verifier,grant_type:'authorization_code'});
      if (!token.refresh_token || !SCOPES.every(scope => (token.scope || '').split(' ').includes(scope))) throw new Error('Both read-only calendar permissions are needed. Connect again and approve both.');
      data.tokens = {...token, expires_at:this.now() + token.expires_in * 1000};
      this.write(data);
      await this.updateCalendars();
      return this.status();
    } finally { this.pending = null; this.busy = false; }
  }
  cancel() { this.pending?.cancel(); }
  async accessToken() {
    const data = this.read();
    if (!data.tokens?.refresh_token) throw new Error('Connect Google Calendar first.');
    if (data.tokens.expires_at > this.now() + 60000) return data.tokens.access_token;
    const token = await this.tokenRequest({...data.credentials,refresh_token:data.tokens.refresh_token,grant_type:'refresh_token'});
    data.tokens = {...data.tokens,...token,expires_at:this.now() + token.expires_in * 1000};
    this.write(data); return token.access_token;
  }
  async pages(resource, query = {}) {
    const items = [], seen = new Set();
    let pageToken;
    do {
      const url = new URL('https://www.googleapis.com/calendar/v3/' + resource);
      url.search = new URLSearchParams({...query,...(pageToken ? {pageToken} : {})}).toString();
      let response;
      for (let attempt=0; attempt<2; attempt++) {
        const token = await this.accessToken();
        response = await this.fetch(url.href,{headers:{Authorization:'Bearer ' + token},signal:AbortSignal.timeout(20000),redirect:'error'});
        if (response.status !== 401 || attempt) break;
        const data = this.read(); data.tokens.expires_at = 0; this.write(data);
      }
      if (!response.ok) throw new Error(response.status === 403 ? 'Google Calendar access was denied. Enable the Calendar API and check the granted permissions.' : 'Google Calendar could not be refreshed. Try again when you are online.');
      const json = await response.json();
      if (!Array.isArray(json.items || [])) throw new Error('Google returned an unexpected calendar response.');
      items.push(...(json.items || [])); pageToken = json.nextPageToken;
      if (pageToken && seen.has(pageToken)) throw new Error('Google repeated a calendar page; sync was not imported.');
      seen.add(pageToken);
      if (seen.size > 1000) throw new Error('Calendar response is too large; sync was not imported.');
    } while(pageToken);
    return items;
  }
  async updateCalendars() {
    const calendars = (await this.pages('users/me/calendarList',{maxResults:'250',minAccessRole:'reader'})).map(c => ({id:c.id,name:c.summary || c.id,primary:!!c.primary}));
    const data = this.read(); data.calendars = calendars;
    data.selected = Array.isArray(data.selected) ? data.selected.filter(id => calendars.some(c => c.id === id)) : calendars.filter(c => c.primary).map(c => c.id);
    this.write(data); return this.status();
  }
  select(ids) {
    if (this.busy) throw new Error('Finish the current calendar operation first.');
    const data = this.read();
    if (!Array.isArray(ids) || ids.length > 100 || !ids.every(id => data.calendars?.some(c => c.id === id))) throw new Error('Choose calendars from the connected account.');
    data.selected = [...new Set(ids)]; this.write(data); return this.status();
  }
  async sync(importEvents) {
    if (this.busy) throw new Error('A calendar operation is already in progress.');
    this.busy = true;
    try {
      const data = this.read();
      if (!data.selected?.length) throw new Error('Choose at least one calendar to sync.');
      const timeMin = new Date(this.now() - 60*86400000).toISOString();
      const timeMax = new Date(this.now() + 120*86400000).toISOString();
      const events = [];
      for (const id of data.selected) {
        const calendar = data.calendars.find(c => c.id === id);
        if (!calendar) throw new Error('Refresh your calendar list before syncing.');
        const raw = await this.pages(`calendars/${encodeURIComponent(id)}/events`,{singleEvents:'true',timeMin,timeMax,maxResults:'2500',showDeleted:'false'});
        events.push(...raw.map(e => normalizeEvent(e,calendar)).filter(Boolean));
      }
      // Only import after every selected calendar has been fetched successfully.
      if (events.length) await importEvents(events);
      const latest = this.read(); latest.lastSync = new Date(this.now()).toISOString(); this.write(latest);
      return {...this.status(),imported:events.length};
    } finally { this.busy = false; }
  }
  async disconnect() {
    if (this.busy) throw new Error('Finish or cancel the current calendar operation first.');
    const data = this.read();
    if (data.tokens?.refresh_token) {
      const response = await this.fetch('https://oauth2.googleapis.com/revoke',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({token:data.tokens.refresh_token}).toString(),signal:AbortSignal.timeout(20000),redirect:'error'});
      if (!response.ok && response.status !== 400) throw new Error('Could not revoke Google access. Try again when online.');
    }
    this.write(data.credentials ? {credentials:data.credentials} : {});
    return this.status();
  }
}
module.exports = {GoogleCalendar, credentialsFrom, normalizeEvent, authorizationCode, SCOPES};
