'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const {GoogleCalendar, credentialsFrom, normalizeEvent, authorizationCode, SCOPES} = require('../src/google-calendar');
const credentials = {installed:{client_id:'123-test.apps.googleusercontent.com',client_secret:'fixture-client-secret'}};
const storage = {isEncryptionAvailable:()=>true,encryptString:s=>Buffer.from(Buffer.from(s).toString('base64')),decryptString:b=>Buffer.from(b.toString(),'base64').toString()};
const reply = (json,status=200) => ({ok:status>=200 && status<300,status,json:async()=>json});
function fixture(t, fetchImpl) {
  const directory = fs.mkdtempSync(path.join(process.env.WORKTIMER_TEST_TMP || os.tmpdir(),'worktimer-google-'));
  t.after(()=>fs.rmSync(directory,{recursive:true,force:true}));
  const google = new GoogleCalendar({directory,safeStorage:storage,openExternal:async()=>{},fetchImpl,now:()=>Date.parse('2026-11-04T12:00:00Z')});
  google.configure(credentials);
  google.write({...google.read(),tokens:{refresh_token:'fixture-refresh',access_token:'fixture-access',expires_at:Date.parse('2027-01-01T00:00:00Z')},calendars:[{id:'primary-id',name:'Primary',primary:true},{id:'other',name:'Other',primary:false}],selected:['primary-id']});
  return google;
}
function get(url) { return new Promise((resolve,reject)=>http.get(url,response=>{response.resume();response.on('end',()=>resolve(response.statusCode));}).on('error',reject)); }

test('accepts Desktop OAuth credentials and ignores arbitrary endpoint overrides',()=>{
  assert.deepEqual(credentialsFrom({...credentials,web:{client_id:'bad'}}),credentials.installed);
  assert.throws(()=>credentialsFrom({web:credentials.installed}),/Desktop/);
  assert.throws(()=>credentialsFrom({installed:{client_id:'https://evil',client_secret:'x'}}),/Desktop/);
});
test('normalization retains primary IDs, separates secondary IDs and expands all-day fields',()=>{
  const event={id:'same',summary:'Lecture',start:{date:'2026-11-04'},end:{date:'2026-11-05'}};
  assert.equal(normalizeEvent(event,{primary:true}).id,'same');
  assert.equal(normalizeEvent(event,{id:'secondary'}).id,'secondary:same');
  assert.equal(normalizeEvent(event,{primary:true}).start,'2026-11-04');
  assert.equal(normalizeEvent({...event,status:'cancelled'},{primary:true}),null);
});
test('secure storage is required, public status never exposes tokens or client secrets',t=>{
  const google=fixture(t);
  const status=JSON.stringify(google.status());
  assert.doesNotMatch(status,/fixture-access|fixture-refresh|fixture-client-secret/);
  assert.doesNotMatch(fs.readFileSync(google.file,'utf8'),/fixture-refresh/);
  google.safeStorage={isEncryptionAvailable:()=>false};
  assert.throws(()=>google.configure(credentials),/Secure local storage/);
});
test('OAuth uses ephemeral loopback, PKCE and state; wrong-state callbacks cannot complete it',async()=>{
  let auth;
  const connection=await authorizationCode(async url=>{auth=new URL(url);},'test.apps.googleusercontent.com');
  const redirect=new URL(auth.searchParams.get('redirect_uri'));
  assert.equal(redirect.hostname,'127.0.0.1'); assert.notEqual(redirect.port,'8765');
  assert.equal(auth.searchParams.get('code_challenge_method'),'S256');
  assert.equal(await get(redirect.href+'?state=wrong&code=bad'),400);
  assert.equal(await get(redirect.href+'?'+new URLSearchParams({state:auth.searchParams.get('state'),code:'fixture-code'})),200);
  const result=await connection.result;
  assert.equal(result.code,'fixture-code'); assert.equal(result.redirect_uri,redirect.href); assert.ok(result.verifier.length>=43);
});
test('OAuth cancellation and timeout release their listeners',async()=>{
  const cancelled=await authorizationCode(async()=>{},'test.apps.googleusercontent.com');
  cancelled.cancel(); await assert.rejects(cancelled.result,/cancelled/);
  const timed=await authorizationCode(async()=>{},'test.apps.googleusercontent.com',{timeoutMs:10});
  await assert.rejects(timed.result,/timed out/);
});
test('sync fetches every page before one import, uses read-only requests and a bounded recurrence window',async t=>{
  const calls=[];let imported;
  const google=fixture(t,async (url,options)=>{
    calls.push([new URL(url),options]);
    return calls.length===1 ? reply({items:[{id:'a',start:{dateTime:'2026-11-04T09:00:00Z'},end:{dateTime:'2026-11-04T10:00:00Z'}}],nextPageToken:'next'}) : reply({items:[{id:'b',start:{date:'2026-11-05'},end:{date:'2026-11-06'}}]});
  });
  const status=await google.sync(async events=>{imported=events;});
  assert.equal(status.imported,2); assert.equal(imported.length,2); assert.ok(status.lastSync);
  assert.equal(calls[1][0].searchParams.get('pageToken'),'next');
  assert.equal(calls[0][0].searchParams.get('singleEvents'),'true');
  assert.equal(calls[0][0].searchParams.get('timeMin'),'2026-09-05T12:00:00.000Z');
  assert.ok(calls.every(([,options])=>!options.method));
});
test('failed later calendar never imports a partial result or advances last sync',async t=>{
  let requests=0,imports=0;
  const google=fixture(t,async()=>++requests===1?reply({items:[]}):reply({},403));
  google.select(['primary-id','other']);
  await assert.rejects(google.sync(async()=>imports++),/access was denied/);
  assert.equal(imports,0);assert.equal(google.status().lastSync,null);assert.equal(google.busy,false);
});
test('expired access token is refreshed without losing its refresh token',async t=>{
  const calls=[];
  const google=fixture(t,async(url,options)=>{calls.push([url,options]);return reply({access_token:'new-access',expires_in:3600});});
  const data=google.read();data.tokens.expires_at=0;google.write(data);
  assert.equal(await google.accessToken(),'new-access');
  assert.equal(google.read().tokens.refresh_token,'fixture-refresh');
  assert.equal(new URLSearchParams(calls[0][1].body).get('grant_type'),'refresh_token');
});
test('disconnect revokes access and removes tokens while retaining client configuration',async t=>{
  const google=fixture(t,async(url,options)=>{assert.equal(url,'https://oauth2.googleapis.com/revoke');assert.equal(options.method,'POST');return reply({});});
  const status=await google.disconnect();
  assert.equal(status.connected,false);assert.equal(status.configured,true);assert.equal(google.read().tokens,undefined);
});
test('only the two read-only scopes are requested',()=>{
  assert.equal(SCOPES.length,2);assert.ok(SCOPES.every(scope=>scope.endsWith('.readonly')));
});
test('an app-provided desktop client configures sign-in without per-user JSON import',t=>{
  const directory=fs.mkdtempSync(path.join(process.env.WORKTIMER_TEST_TMP || os.tmpdir(),'worktimer-app-client-'));
  t.after(()=>fs.rmSync(directory,{recursive:true,force:true}));
  const google=new GoogleCalendar({directory,safeStorage:storage,applicationCredentials:credentials,openExternal:async()=>{}});
  assert.equal(google.status().configured,true);
  assert.equal(google.status().connected,false);
  assert.deepEqual(google.read().credentials,credentials.installed);
  assert.equal(fs.existsSync(google.file),false,'no user setup file is required');
});
test('complete desktop flow exchanges PKCE code, saves refresh token and defaults to primary calendar',async t=>{
  const google=fixture(t,async(url,options)=>{
    if(url.includes('/token')) {
      const form=new URLSearchParams(options.body);
      assert.equal(form.get('code'),'accepted-code');assert.ok(form.get('code_verifier').length>=43);
      assert.equal(form.get('grant_type'),'authorization_code');
      return reply({access_token:'oauth-access',refresh_token:'oauth-refresh',expires_in:3600,scope:SCOPES.join(' ')});
    }
    return reply({items:[{id:'primary-id',summary:'Primary',primary:true},{id:'second',summary:'Other'}]});
  });
  google.write({credentials:credentials.installed});
  google.openExternal=async target=>{
    const url=new URL(target);const callback=new URL(url.searchParams.get('redirect_uri'));
    callback.search=new URLSearchParams({state:url.searchParams.get('state'),code:'accepted-code'}).toString();
    await get(callback.href);
  };
  const status=await google.connect();
  assert.equal(status.connected,true);assert.deepEqual(status.selected,['primary-id']);assert.equal(status.calendars.length,2);
  assert.equal(google.busy,false);assert.equal(google.pending,null);assert.doesNotMatch(JSON.stringify(status),/oauth-refresh|oauth-access/);
});
