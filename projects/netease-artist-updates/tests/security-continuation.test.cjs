'use strict';
// Independent, network-free security continuation. Never imports production transport.
const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const path = require('node:path');
const sourcePath = path.join(__dirname, '..', 'controller.js');
const source = fs.readFileSync(sourcePath, 'utf8');
const originalHash = crypto.createHash('sha256').update(source).digest('hex');
const names = ['musicSession', 'csrfSession', 'extraSession'];
const oldParts = ['MUSIC_U=old_mock', '__csrf=old_mock', 'NMTID=old_mock'];
const newParts = ['MUSIC_U=new_mock', '__csrf=new_mock', 'NMTID=new_mock'];
const cookie = newParts.join('; ');
const account = {data:{account:{id:42}, profile:{userId:42,nickname:'Mock user'}}};
const deferred = () => { let resolve, reject; const promise = new Promise((a,b)=>{resolve=a;reject=b;}); return {promise,resolve,reject}; };
const settle = async () => { for(let i=0;i<20;i++) await Promise.resolve(); };
function same(a,b,message){ assert.ok(JSON.stringify(a)===JSON.stringify(b),message); }
function harness(options={}) {
 const secrets = new Map(options.secrets || []), storage = new Map(options.storage || []);
 const calls = {network:[],write:[],deleted:[],aborted:0,render:0,storage:[]};
 const timers = new Map(); let timerId=0, timerFailure=!!options.timerFailure;
 const net = options.net || {};
 const NE = new Proxy({}, {get(_, name){return (...args)=>{calls.network.push(name); if(!net[name])return Promise.reject(new Error('unmocked-network-disabled'));return net[name](...args);};}});
 class MockAbortController {constructor(){this.signal={aborted:false};}abort(){this.signal.aborted=true;calls.aborted++;}}
 const metrix = {
  invalidate(){}, schedule(){}, outputs(){return {panel:true};},
  secret(name){return secrets.get(name)||'';},
  async setSecret(name,value){calls.write.push(name);if(options.setSecret)await options.setSecret(name,value,calls);secrets.set(name,value);},
  async deleteSecret(name){calls.deleted.push(name);if(options.deleteSecret)await options.deleteSecret(name,calls);secrets.delete(name);},
  async openURL(){throw new Error('external-open-disabled');}
 };
 const sandbox = {
  module:{exports:{}}, TextEncoder, URL, NE, $metrix:metrix, AbortController:MockAbortController,
  localStorage:{getItem:k=>storage.get(k)||null,setItem(k,v){calls.storage.push(k);storage.set(k,v);}},
  setTimeout(fn,ms){if(timerFailure)throw new Error('mock-timer-unavailable');const id=++timerId;timers.set(id,{fn,ms});return id;},
  clearTimeout(id){timers.delete(id);},
  qrcode(){return {addData(){},make(){},getModuleCount:()=>1,isDark:()=>false};},
  renderUI(model,actions){calls.render++;return {model,actions};}
 };
 const context=vm.createContext(sandbox);
 vm.runInContext(source.replace('export default {','module.exports = {')+'\n;globalThis.audit={S,A,commitSession,finishLogin,loadSession,persist,readState,acceptReleases,later,viewModel,formCanLogin,formCanSend,inspect:()=>({sessionCookie,tempCookie,smsCookie,smsPhone,smsCountry,qrKey,phoneDraft,codeDraft,savingSession,authEpoch})};',context,{filename:'controller.js'});
 const h={...context.audit,api:sandbox.module.exports,secrets,storage,calls,timers,net,
  active(){this.S.active=true;this.S.tab=2;},
  timerFailure(v){timerFailure=v;},
  async runTimer(){const pair=timers.entries().next().value;assert.ok(pair,'expected scheduled mock callback');timers.delete(pair[0]);pair[1].fn();await settle();},
  json(value){return JSON.parse(JSON.stringify(value));}
 };
 return h;
}
const tests=[]; const test=(name,run)=>tests.push({name,run});
for(const transition of ['cancel','mode-switch','collapse','stop','tab-away']) {
 test('pending QR key ignored after '+transition,async()=>{
  const pending=deferred();const h=harness({net:{qrKey:()=>pending.promise}});h.active();
  const task=h.A.startQR();await settle();
  if(transition==='cancel')h.A.cancelQR();
  if(transition==='mode-switch')h.A.loginMode('sms');
  if(transition==='collapse'||transition==='stop')h.api.event('lifecycle',{type:transition});
  if(transition==='tab-away')h.A.tab(0);
  pending.resolve({data:{code:200,unikey:'mock_key'},cookie});await task;
  assert.ok(!h.S.qrSvg&&!h.inspect().qrKey&&!h.inspect().tempCookie,'stale auth response must not be adopted');
  assert.equal(h.secrets.size,0);assert.ok(h.calls.aborted>0,'pending request must receive abort');
  assert.ok(!h.S.accountBusy&&!h.S.smsBusy,'cancelled auth must release busy flags');
 });
}
for(const transition of ['cancel','collapse','stop','tab-away']) {
 test('pending SMS login ignored after '+transition,async()=>{
  const pending=deferred();const h=harness({net:{sendCaptcha:async()=>({data:{code:200},cookie}),loginCaptcha:()=>pending.promise}});h.active();
  h.A.phone('12345678901');await h.A.sendSMS();h.A.captcha('123456');const task=h.A.loginSMS();await settle();
  if(transition==='cancel')h.A.cancelQR();
  if(transition==='collapse'||transition==='stop')h.api.event('lifecycle',{type:transition});
  if(transition==='tab-away')h.A.tab(0);
  pending.resolve({data:{code:200},cookie});await task;
  assert.equal(h.secrets.size,0);assert.ok(!h.S.loggedIn&&!h.S.accountBusy&&!h.S.smsBusy);
  assert.ok(!h.calls.network.includes('account'),'stale SMS response must not queue account validation');
 });
}
test('busy SMS mode-switch stays guarded until cancel',async()=>{
 const pending=deferred();const h=harness({net:{sendCaptcha:async()=>({data:{code:200},cookie}),loginCaptcha:()=>pending.promise}});h.active();h.S.loginMode='sms';
 h.A.phone('12345678901');await h.A.sendSMS();h.A.captcha('123456');const task=h.A.loginSMS();
 h.A.loginMode('qr');assert.equal(h.S.loginMode,'sms','busy mode switch intentionally ignored');
 h.A.cancelQR();h.A.loginMode('qr');assert.equal(h.S.loginMode,'qr');pending.resolve({data:{code:200},cookie});await task;
 assert.equal(h.secrets.size,0);
});
for(const transition of ['cancel','collapse','stop','tab-away']) {
 test('account verification cannot commit after '+transition,async()=>{
  const pending=deferred();const h=harness({net:{account:()=>pending.promise}});h.active();
  const task=h.finishLogin(cookie,h.inspect().authEpoch);await settle();assert.ok(h.S.accountBusy);
  if(transition==='cancel')h.A.cancelQR();
  if(transition==='collapse'||transition==='stop')h.api.event('lifecycle',{type:transition});
  if(transition==='tab-away')h.A.tab(0);
  pending.resolve(account);await task;assert.equal(h.calls.write.length,0);assert.ok(!h.S.loggedIn&&!h.S.accountBusy);
 });
}
test('second secret write failure restores all prior secret slots',async()=>{
 const h=harness({secrets:names.map((n,i)=>[n,oldParts[i]]),setSecret(name,value,calls){if(calls.write.length===2)throw new Error('mock-second-write-failure');}});h.active();
 await assert.rejects(h.commitSession(cookie,h.inspect().authEpoch),/secure-storage-failed/);
 same(names.map(n=>h.secrets.get(n)),oldParts,'all prior slots must be restored');
 assert.ok(!h.inspect().savingSession,'save mutex must release after rollback');
 assert.equal(h.calls.write.length,5,'two attempted writes plus all three rollback writes');
});
test('second secret write failure removes newly created secret slots',async()=>{
 const h=harness({setSecret(name,value,calls){if(calls.write.length===2)throw new Error('mock-second-write-failure');}});h.active();
 await assert.rejects(h.commitSession(cookie,h.inspect().authEpoch));assert.equal(h.secrets.size,0);
 same(h.calls.deleted,names,'rollback must attempt each previously absent slot');
});
test('savingSession guards concurrent commit login and logout through cancellation',async()=>{
 const pending=deferred();const h=harness({secrets:names.map((n,i)=>[n,oldParts[i]]),setSecret(name,value,calls){if(calls.write.length===1)return pending.promise;}});h.active();
 const task=h.commitSession(cookie,h.inspect().authEpoch);await settle();assert.ok(h.inspect().savingSession);
 h.api.event('lifecycle',{type:'collapse'});h.A.phone('12345678901');h.A.captcha('123456');
 assert.ok(!h.formCanSend()&&!h.formCanLogin(),'save guard must survive cleared visual busy flags');
 await assert.rejects(h.commitSession(cookie,h.inspect().authEpoch),/secure-storage-busy/);
 await h.A.startQR();await h.A.loginSMS();await h.A.logout();
 assert.equal(h.calls.network.length,0);assert.equal(h.calls.deleted.length,0);assert.equal(h.calls.write.length,1);
 pending.resolve();await assert.rejects(task,/secure-storage-failed/);
 same(names.map(n=>h.secrets.get(n)),oldParts,'cancelled first commit must roll back');
 assert.ok(!h.inspect().savingSession&&!h.S.accountBusy&&!h.S.loggedIn);
});
test('failed secure commit does not adopt account or expose auth',async()=>{
 const h=harness({net:{account:async()=>account},setSecret(name,value,calls){if(calls.write.length===2)throw new Error('mock-second-write-failure');}});h.active();
 await h.finishLogin(cookie,h.inspect().authEpoch);assert.ok(!h.S.loggedIn&&!h.S.accountBusy&&!h.inspect().savingSession);
 assert.equal(h.inspect().sessionCookie,'');assert.equal(h.secrets.size,0);assert.ok(h.S.authError);
});
for(const failedIndex of [0,1,2])test('logout attempts every slot when deletion '+(failedIndex+1)+' fails',async()=>{
 const h=harness({secrets:names.map((n,i)=>[n,oldParts[i]]),deleteSecret(name){if(name===names[failedIndex])throw new Error('mock-delete-failure');}});h.active();h.S.loggedIn=true;
 await h.A.logout();same(h.calls.deleted,names,'failure must not short-circuit remaining deletes');
 assert.equal(h.secrets.size,1);assert.ok(h.S.authError&&!h.S.accountBusy,'failure must be visible and retryable');
 assert.ok(h.S.loggedIn,'must not falsely report complete logout');
});
test('successful logout clears auth secrets private drafts and persisted cache',async()=>{
 const h=harness({secrets:names.map((n,i)=>[n,oldParts[i]]),net:{account:async()=>account,followed:async()=>({data:{code:200,data:[]}})}});h.active();
 await h.finishLogin(cookie,h.inspect().authEpoch);h.A.phone('12345678901');h.A.captcha('123456');
 await h.A.logout();assert.equal(h.secrets.size,0);assert.ok(!h.S.loggedIn&&!h.S.accountBusy);
 const privateState=h.inspect();assert.ok(!privateState.sessionCookie&&!privateState.phoneDraft&&!privateState.codeDraft);
 const cache=JSON.parse(h.storage.get('netease-artists-v1'));assert.equal(cache.owner,'');assert.equal(cache.releases.length,0);assert.equal(cache.selected.length,0);
});
test('unavailable setTimeout releases every busy state and cancels QR',async()=>{
 const h=harness({timerFailure:true,net:{qrKey:async()=>({data:{code:200,unikey:'mock_key'},cookie})}});h.active();
 await h.A.startQR();assert.equal(h.S.qrState,'error');assert.ok(!h.inspect().qrKey&&!h.inspect().tempCookie&&!h.S.qrSvg);
 for(const key of ['syncing','accountBusy','smsBusy','searchBusy','followingBusy'])h.S[key]=true;h.S.progress='mock progress';
 h.later(()=>{});for(const key of ['syncing','accountBusy','smsBusy','searchBusy','followingBusy'])assert.ok(!h.S[key],key+' must release');
 assert.equal(h.S.progress,'');assert.ok(h.S.issue);
});
test('rejecting scheduled callback releases every busy state',async()=>{
 const h=harness();h.active();for(const key of ['syncing','accountBusy','smsBusy','searchBusy','followingBusy'])h.S[key]=true;
 h.later(async()=>{throw new Error('mock-callback-rejected');});await h.runTimer();
 for(const key of ['syncing','accountBusy','smsBusy','searchBusy','followingBusy'])assert.ok(!h.S[key],key+' must release');assert.ok(h.S.issue);
});
test('SMS finish timer unavailable releases account and SMS busy',async()=>{
 const h=harness({timerFailure:true,net:{sendCaptcha:async()=>({data:{code:200},cookie}),loginCaptcha:async()=>({data:{code:200},cookie})}});h.active();
 h.A.phone('12345678901');await h.A.sendSMS();h.A.captcha('123456');await h.A.loginSMS();assert.ok(!h.S.accountBusy&&!h.S.smsBusy);assert.equal(h.calls.write.length,0);
});
test('render snapshots and localStorage contain no authentication material',async()=>{
 const smsTemporary='NMTID=sms_mock; __csrf=sms_mock';
 const h=harness({net:{account:async()=>account,qrKey:async()=>({data:{code:200,unikey:'mock_sensitive_qr'},cookie}),sendCaptcha:async()=>({data:{code:200},cookie:smsTemporary})}});h.active();
 h.A.loginMode('sms');h.A.phone('12345678901');h.A.captcha('123456');await h.A.sendSMS();
 assert.equal(h.inspect().smsCookie,smsTemporary,'sms-cookie-retained-in-memory');
 const smsView=JSON.stringify(h.api.render().model);assert.ok(!smsView.includes(smsTemporary)&&!JSON.stringify([...h.storage.values()]).includes(smsTemporary),'sms-cookie-not-in-view-or-cache');
 await h.A.startQR();
 const before=JSON.stringify(h.api.render().model);assert.ok(!before.includes(cookie)&&!before.includes('12345678901'),'pending forms/cookies must be private');
 h.A.cancelQR();await h.finishLogin(cookie,h.inspect().authEpoch);h.persist();
 const exposed=JSON.stringify([h.api.render().model,[...h.storage.values()]]);
 for(const token of [...oldParts,...newParts,smsTemporary,'12345678901','sessionCookie','tempCookie','smsCookie','smsPhone','smsCountry','codeDraft','phoneDraft'])assert.ok(!exposed.includes(token),'auth values/private state keys must not reach snapshots/cache');
 assert.equal(h.secrets.size,3);
});
test('cache restart preserves baseline readiness and unread semantics',async()=>{
 const h=harness();h.active();const artist={id:'7',name:'Mock artist',pic:'',source:'manual'};
 h.S.artists=[artist];h.S.selected=['7'];h.S.draft=['7'];
 const release=(id,kind='song')=>({key:kind+':'+id,kind,id,name:'Mock release',artists:'Mock artist',artistIds:['7'],pic:'',date:1,unread:false});
 h.acceptReleases(artist,'song',[release('71')]);h.acceptReleases(artist,'album',[]);h.persist();
 const restored=harness({storage:[...h.storage]});restored.api.render();
 assert.ok(restored.S.baseline['7'].ready.song&&restored.S.baseline['7'].ready.album);
 assert.equal(restored.S.baseline['7'].retryAt,0);assert.ok(!restored.S.releases[0].unread);
 restored.acceptReleases(artist,'song',[release('71'),release('72')]);
 assert.ok(!restored.S.releases.find(r=>r.id==='71').unread,'known cached release remains read');
 assert.ok(restored.S.releases.find(r=>r.id==='72').unread,'new release after restart becomes unread');
 restored.persist();const next=harness({storage:[...restored.storage]});next.api.render();assert.ok(next.S.releases.find(r=>r.id==='72').unread,'unread flag survives restart');
});
for(const transition of ['mode-switch','collapse','cancel'])test('pending QR confirmation ignored after '+transition,async()=>{
 const pending=deferred();const h=harness({net:{qrKey:async()=>({data:{code:200,unikey:'mock_key'}}),qrCheck:()=>pending.promise}});h.active();
 await h.A.startQR();await h.runTimer();
 if(transition==='mode-switch')h.A.loginMode('sms');
 if(transition==='collapse')h.api.event('lifecycle',{type:'collapse'});
 if(transition==='cancel')h.A.cancelQR();
 pending.resolve({data:{code:803},cookie});await settle();assert.equal(h.calls.write.length,0);assert.ok(!h.S.loggedIn&&!h.inspect().tempCookie&&!h.inspect().qrKey);
 assert.ok(!h.calls.network.includes('account'),'cancelled QR confirmation must not validate account');
});
for(const position of [1,2,3])test('collapse during secret write '+position+' rolls back without account adoption',async()=>{
 const pending=deferred();const h=harness({secrets:names.map((n,i)=>[n,oldParts[i]]),net:{account:async()=>account},setSecret(name,value,calls){if(calls.write.length===position)return pending.promise;}});h.active();
 const task=h.finishLogin(cookie,h.inspect().authEpoch);await settle();assert.ok(h.inspect().savingSession);
 h.api.event('lifecycle',{type:'collapse'});pending.resolve();await task;
 same(names.map(n=>h.secrets.get(n)),oldParts,'cancelled save must restore complete prior session');assert.ok(!h.S.loggedIn&&!h.S.accountBusy&&!h.inspect().savingSession);
});
test('lifecycle stop releases pending followed busy flag for restart',async()=>{
 const pending=deferred();const h=harness({net:{account:async()=>account,followed:()=>pending.promise}});h.active();
 await h.finishLogin(cookie,h.inspect().authEpoch);await h.runTimer();assert.ok(h.S.followingBusy);
 h.api.event('lifecycle',{type:'stop'});pending.resolve({data:{code:200,data:[]}});await settle();
 h.api.event('lifecycle',{type:'start'});await h.runTimer();await h.runTimer();
 assert.ok(!h.S.followingBusy,'followingBusy remains stuck after stop invalidates pending request; restart cannot sync follows');
});
test('lifecycle stop releases pending search busy flag for restart',async()=>{
 const pending=deferred();const h=harness({net:{searchArtists:()=>pending.promise}});h.active();h.A.query('mock artist');
 const task=h.A.search();assert.ok(h.S.searchBusy);h.api.event('lifecycle',{type:'stop'});
 pending.resolve({data:{code:200,result:{artists:[]}}});await task;h.api.event('lifecycle',{type:'start'});
 assert.ok(!h.S.searchBusy,'searchBusy remains stuck after stop invalidates pending request');
});
(async()=>{
 let failures=0;
 for(const {name,run} of tests){try{await run();console.log('PASS '+name);}catch(error){failures++;console.error('FAIL '+name+' :: '+error.message);}}
 const finalHash=crypto.createHash('sha256').update(fs.readFileSync(sourcePath)).digest('hex');
 if(finalHash!==originalHash){failures++;console.error('FAIL production controller changed during audit');}
 console.log('RESULT '+(tests.length-failures)+'/'+tests.length+' PASS; source unchanged='+String(finalHash===originalHash)+'; real network/auth/account calls=0');
 process.exitCode=failures?1:0;
})();
