'use strict';
const path=require('node:path'),fs=require('node:fs'),{spawn}=require('node:child_process');
function writeSnapshot(config,days){return new Promise((resolve,reject)=>{
  const script=path.join(config.directory,'sync_timer.py'),db=path.join(config.directory,'tracker.sqlite3');
  if(!fs.existsSync(script)||!fs.existsSync(db)){reject(new Error('Study sync is not available.'));return;}
  const args=[...(config.python==='py'?['-3']:[]),script,'--db',db];
  const child=spawn(config.python,args,{cwd:config.directory,windowsHide:true,stdio:['pipe','ignore','pipe']});
  let failure='';const timeout=setTimeout(()=>{child.kill();reject(new Error('Study sync timed out.'));},20000);
  child.stderr.on('data',part=>{if(failure.length<4096)failure+=part.toString();});
  child.once('error',()=>{clearTimeout(timeout);reject(new Error('Could not start Study sync.'));});
  child.once('exit',code=>{clearTimeout(timeout);code===0?resolve():reject(new Error('Study sync could not save its update.'));});
  child.stdin.on('error',()=>{});child.stdin.end(JSON.stringify(days));
});}
module.exports={writeSnapshot};
