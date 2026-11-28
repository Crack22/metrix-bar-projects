'use strict';
// Isolated controller tests. No real fetch, Local API, credentials, or network.
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const root = path.resolve(__dirname);
const assert = require('node:assert/strict');

const labels = [];
function ok(condition, label) { if (!condition) throw new Error(label); }
function equal(actual, expected, label) { if (actual !== expected) throw new Error(label); }
function includes(text, part, label) { if (!String(text).includes(part)) throw new Error(label); }
function excludes(text, part, label) { if (String(text).includes(part)) throw new Error(label); }
function json(value) { return JSON.parse(JSON.stringify(value)); }
function defer() { let resolve, reject; const promise = new Promise((a,b) => { resolve=a; reject=b; }); return {promise,resolve,reject}; }
async function drain() { for (let i=0;i<50;i++) await Promise.resolve(); }

function harness({saved={}, secrets={}}={}) {
  const storage = new Map(Object.entries(saved));
  const secure = new Map(Object.entries(secrets));
  const timers = new Map(); let timerID=0, calls=[], invalidates=0, qrMakes=0, failTimer=false;
  const handlers = Object.create(null);
  const NE = {};
  for (const name of ['account','qrKey','qrCheck','sendCaptcha','loginCaptcha','followed','searchArtists','artistSongs','artistAlbums','album']) {
    NE[name] = (...args) => {
      calls.push({name,args});
      const fn = handlers[name];
      if (typeof fn !== 'function') return Promise.reject(new Error('fixture-missing'));
      return fn(...args);
    };
  }
  const ctx = {
    NE, renderUI: (model, actions) => ({tray:{title:'test'},panel:{type:'Test',props:{},children:[]},model,actions}),
    localStorage: {
      getItem:k => storage.has(k) ? storage.get(k) : null,
      setItem:(k,v) => storage.set(k,String(v)), removeItem:k => storage.delete(k)
    },
    $metrix: {
      invalidate(){invalidates++;}, schedule(){}, secret(name){if(!secure.has(name))throw Error('unset');return secure.get(name);},
      async setSecret(name,value){secure.set(name,value);}, async deleteSecret(name){secure.delete(name);},
      outputs(){return {panel:true}}, async openURL(){}, log(){throw Error('unexpected log')}
    },
    qrcode(){qrMakes++;return {addData(){},make(){},getModuleCount(){return 1},isDark(){return true}};},
    setTimeout(fn,ms=0){if(failTimer)throw Error('timer unavailable');const id=++timerID;timers.set(id,{id,fn,ms,at:Date.now()+ms});return id;},
    clearTimeout(id){timers.delete(id);}, TextEncoder, TextDecoder, URL, AbortController,
    console:{log(){},warn(){},error(){}}, Date, Math, Set, Map, Promise, JSON
  };
  ctx.globalThis=ctx;
  ctx.__bridge={getSecure:()=>Object.fromEntries(secure),getStorage:()=>Object.fromEntries(storage),getCalls:()=>calls.slice(),getQrMakes:()=>qrMakes,getInvalidates:()=>invalidates,getTimers:()=>Array.from(timers.values()),failTimer(v){failTimer=v;}};
  let ui=fs.readFileSync(path.join(root,'ui.js'),'utf8')+'\nglobalThis.renderUI=renderUI;';
  vm.runInNewContext(ui,ctx,{filename:'ui.js'});
  let source=fs.readFileSync(path.join(root,'controller.js'),'utf8');
  if (!/export default\s*\{/.test(source)) throw new Error('controller export missing');
  source=source.replace(/export default\s*\{/, 'globalThis.worker = {');
  source+='\nglobalThis.__test={S,A,finishLogin,startLive,stopLive,readState,getAuthEpoch:()=>authEpoch,getSessionCookie:()=>sessionCookie,getDrafts:()=>({phoneDraft,codeDraft,countryDraft}),getTimers:()=>__bridge.getTimers(),failTimer(v){__bridge.failTimer(v);}, getSecure:()=>__bridge.getSecure(), getStorage:()=>__bridge.getStorage(), getCalls:()=>__bridge.getCalls(), getQrMakes:()=>__bridge.getQrMakes(), getInvalidates:()=>__bridge.getInvalidates()};';
  vm.runInNewContext(source,ctx,{filename:'controller.js'});
  return {ctx,storage,secure,timers,handlers,NE, test:ctx.__test, worker:ctx.worker,
    calls:()=>calls, runTimer:async(id)=>{const t=timers.get(id);if(!t)return false;timers.delete(id);t.fn();await drain();return true;},
    runNext:async(ms)=>{const ts=[...timers.values()].filter(t=>ms===undefined||t.ms===ms).sort((a,b)=>a.at-b.at||a.id-b.id);if(!ts.length)return false;return (await (async()=>{const t=ts[0];const x=timers.get(t.id);if(!x)return false;timers.delete(t.id);x.fn();await drain();return true;})());},
    async settle(){await drain();}, get invalidates(){return invalidates;}
  };
}
function entry(h,name,fn){h.handlers[name]=fn;}
function artist(id,name='Singer'){return {id:String(id),name};}
function song(id,name,ar){return {id:String(id),name,ar:ar||[{id:1,name:'Singer A'}],al:{id:100,picUrl:''},publishTime:1000};}
function album(id,name){return {id:String(id),name,artists:[{id:1,name:'Singer A'}],publishTime:2000};}
function seeded(ids, extra={}) {
  const arts=ids.map(id=>artist(id,'Singer '+id));
  return {'netease-artists-v1':JSON.stringify({version:1,owner:'',auto:true,interval:60,artists:arts,selected:ids.map(String),lastSync:0,releases:[],baseline:{}}),...extra};
}
function treeText(tree){return JSON.stringify(tree);}

const tests=[];
tests.push(['cold scheduled and uncredentialed activation are inert',async()=>{
  const h=harness(); await h.worker.scheduled({reason:'initial'}); await h.settle();
  equal(h.calls().length,0,'scheduled-before-start-network');
  await h.worker.event('lifecycle',{type:'start'}); await h.settle();
  equal(h.calls().length,0,'activation-no-account-request'); equal(h.test.getQrMakes(),0,'activation-no-qr');
  ok(!h.test.S.loggedIn,'not-logged-in');
}]);
tests.push(['manual search and multi-select survive filter changes',async()=>{
  const h=harness(); await h.worker.event('lifecycle',{type:'start'});
  entry(h,'searchArtists',async()=>({data:{code:200,result:{artists:[artist(11,'Alpha'),artist(22,'Beta')]}}}));
  h.test.A.query('Alpha'); await h.test.A.search(); await h.settle();
  h.test.A.addArtist({id:'11',name:'Alpha'}); h.test.A.addArtist({id:'22',name:'Beta'});
  h.test.A.query('Alpha'); h.test.A.selectVisible();
  h.test.A.query('Beta'); h.test.A.toggleArtist('22',true);
  ok(h.test.S.draft.includes('11')&&h.test.S.draft.includes('22'),'draft-selection-survives-filter');
  h.test.A.saveSelection(); await h.runNext(0); await h.settle();
  ok(h.test.S.selected.includes('11')&&h.test.S.selected.includes('22'),'saved-multiselect');
}]);
tests.push(['feed baseline, collaboration dedupe, partial failure and cache retention',async()=>{
  const h=harness({saved:seeded([1,2])}); let round=0;
  entry(h,'artistSongs',async id=>{
    id=String(id);
    if(round===0)return {data:{code:200,songs:[song(500,'Collab',[{id:1,name:'Singer 1'},{id:2,name:'Singer 2'}])]}};
    if(id==='1')return {data:{code:200,songs:[song(500,'Collab',[{id:1,name:'Singer 1'},{id:2,name:'Singer 2'}]),song(501,'New Collab',[{id:1,name:'Singer 1'},{id:2,name:'Singer 2'}])]}};
    throw new Error('fixture network failure');
  });
  entry(h,'artistAlbums',async id=>({data:{code:200,hotAlbums:round===0?[album(id==='1'?700:800,'Album '+id)]:[album(700,'Album 1'),...(id==='1'?[album(701,'New album')]:[])]}}));
  await h.worker.event('lifecycle',{type:'start'}); await h.runNext(0); await h.settle();
  equal(h.test.S.syncing,false,'first-round-completes');
  ok(h.test.S.releases.every(r=>r.unread===false),'first-round-is-baseline');
  const shared=h.test.S.releases.filter(r=>r.key==='song:500'); equal(shared.length,1,'collaboration-deduped');
  ok(shared[0].artistIds.includes('1')&&shared[0].artistIds.includes('2'),'collaborator-ownership-merged');
  round=1; h.test.A.refresh(); await h.runNext(0); await h.settle();
  equal(h.test.S.syncing,false,'second-round-completes');
  equal(h.test.S.releases.filter(r=>r.key==='song:500').length,1,'second-round-still-deduped');
  ok(h.test.S.releases.some(r=>r.key==='song:501'&&r.unread),'new-song-unread');
  ok(h.test.S.releases.some(r=>r.key==='album:701'&&r.unread),'new-album-unread');
  ok(h.test.S.releases.some(r=>r.key==='album:800'),'failed-artist-album-cache-retained');
  ok(h.test.S.issue.includes('暂未同步'),'partial-failure-reported');
}]);
tests.push(['persisted baseline prevents false unread after worker restart',async()=>{
  const saved=seeded([1]);
  const h1=harness({saved});
  entry(h1,'artistSongs',async()=>({data:{code:200,songs:[song(500,'Existing')]}}));
  entry(h1,'artistAlbums',async()=>({data:{code:200,hotAlbums:[album(700,'Existing album')]}}));
  await h1.worker.event('lifecycle',{type:'start'}); await h1.runNext(0); await h1.settle();
  const persisted=h1.test.getStorage();
  const h2=harness({saved:persisted});
  entry(h2,'artistSongs',async()=>({data:{code:200,songs:[song(500,'Existing')]}}));
  entry(h2,'artistAlbums',async()=>({data:{code:200,hotAlbums:[album(700,'Existing album')]}}));
  await h2.worker.event('lifecycle',{type:'start'}); await h2.runNext(0); await h2.settle();
  ok(h2.test.S.releases.every(r=>!r.unread),'restart-does-not-realert');
}]);
tests.push(['logout clears local history and all declared secrets on success',async()=>{
  const h=harness({saved:seeded([1]),secrets:{musicSession:'fixture-session',csrfSession:'fixture-csrf',extraSession:'fixture-extra'}});
  await h.worker.event('lifecycle',{type:'start'}); await h.test.A.logout(); await h.settle();
  equal(Object.keys(h.test.getSecure()).length,0,'all-secrets-deleted');
  equal(h.test.S.artists.length,0,'artist-cache-cleared'); equal(h.test.S.releases.length,0,'release-cache-cleared');
  equal(h.test.S.selected.length,0,'selection-cleared');
  const persisted=JSON.parse(h.test.getStorage()['netease-artists-v1']); equal(persisted.artists.length,0,'cleared-cache-persisted');
}]);
tests.push(['QR cancellation rejects stale key result',async()=>{
  const h=harness(); await h.worker.event('lifecycle',{type:'start'});
  const old=defer(); entry(h,'qrKey',()=>old.promise);
  h.test.A.startQR(); await h.settle(); h.test.A.cancelQR(); old.resolve({data:{code:200,unikey:'stale-key'}}); await h.settle();
  equal(h.test.S.qrState,'idle','cancel-state-remains-idle'); equal(h.test.S.qrSvg,'','stale-qr-not-rendered');
  entry(h,'qrKey',async()=>({data:{code:200,unikey:'fresh-key'}})); h.test.A.startQR(); await h.settle();
  equal(h.test.S.qrState,'waiting','fresh-qr-started'); includes(h.test.S.qrSvg,'<svg','qr-generated-only-on-click');
}]);
tests.push(['QR security validation exposes only stage and numeric code',async()=>{
  const h=harness();await h.worker.event('lifecycle',{type:'start'});h.test.A.tab(2);
  entry(h,'qrKey',async()=>({data:{code:200,unikey:'fixture-key'}}));
  entry(h,'qrCheck',async()=>({data:{code:461}}));
  await h.test.A.startQR();await h.runNext(2400);await h.settle();
  equal(h.test.S.authStage,'qrCheck','qr-check-stage-captured');equal(h.test.S.authCode,461,'qr-return-code-captured');
  equal(h.test.S.qrState,'error','qr-error-stops-polling');
}]);
tests.push(['SMS is explicit, throttled and passes only the matching temporary cookie',async()=>{
  const h=harness(); await h.worker.event('lifecycle',{type:'start'}); h.test.A.tab(2); h.test.A.loginMode('sms');
  h.test.A.phone('15500001234'); h.test.A.captcha('938271');
  equal(h.calls().filter(c=>c.name==='sendCaptcha').length,0,'no-sms-before-button');
  const smsCookie='NMTID=sms-fixture; __csrf=sms-csrf';let sent=0,submitted='';
  entry(h,'sendCaptcha',async()=>{sent++;return {data:{code:200},cookie:smsCookie};});
  entry(h,'loginCaptcha',async(...args)=>{submitted=args[3];return {data:{code:502}};});
  await h.test.A.sendSMS(); await h.settle(); equal(sent,1,'one-explicit-sms');
  ok(h.test.S.smsWait>0,'cooldown-active');
  const rendered=h.worker.render();
  excludes(treeText(rendered),'15500001234','phone-not-in-ui-tree'); excludes(treeText(rendered),'938271','code-not-in-ui-tree');
  excludes(JSON.stringify(h.test.getStorage()),'15500001234','phone-not-in-storage'); excludes(JSON.stringify(h.test.getStorage()),'938271','code-not-in-storage');
  equal(h.calls().filter(c=>c.name==='sendCaptcha').length,1,'no-automatic-resend');
  await h.test.A.loginSMS(); await h.settle();equal(submitted,smsCookie,'sms-challenge-cookie-forwarded');
  equal(h.test.S.authStage,'smsLogin','login-failure-stage-captured');equal(h.test.S.authCode,502,'numeric-response-captured');
  equal(h.test.getDrafts().codeDraft,'','one-time-code-cleared');
}]);
tests.push(['SMS challenge is invalidated when phone or country changes',async()=>{
  const h=harness();await h.worker.event('lifecycle',{type:'start'});h.test.A.tab(2);h.test.A.loginMode('sms');
  h.test.A.phone('15500001234');entry(h,'sendCaptcha',async()=>({data:{code:200},cookie:'NMTID=old-session'}));
  await h.test.A.sendSMS();await h.settle();h.test.A.phone('15500001235');h.test.A.captcha('938271');
  h.test.A.loginSMS();await h.settle();
  equal(h.calls().filter(c=>c.name==='loginCaptcha').length,0,'changed-phone-requires-new-sms-session');
}]);
tests.push(['SMS login without MUSIC_U never authenticates',async()=>{
  const h=harness(); await h.worker.event('lifecycle',{type:'start'}); h.test.A.tab(2); h.test.A.loginMode('sms');
  h.test.A.phone('15500001234');
  entry(h,'sendCaptcha',async()=>({data:{code:200},cookie:'NMTID=fixture-only'}));
  await h.test.A.sendSMS();await h.settle();h.test.A.captcha('938271');
  entry(h,'loginCaptcha',async()=>({data:{code:200},cookie:'NMTID=fixture-only'}));
  entry(h,'account',async()=>({data:{account:{id:77},profile:{userId:77,nickname:'Fixture'}}}));
  await h.test.A.loginSMS(); await h.runNext(0); await h.settle();
  ok(!h.test.S.loggedIn,'missing-music-u-not-authenticated');
  equal(Object.keys(h.test.getSecure()).length,0,'no-session-secret-saved');
  const drafts=h.test.getDrafts();equal(drafts.phoneDraft,'15500001234','retry-phone-retained');equal(drafts.codeDraft,'','code-cleared-after-login');equal(drafts.countryDraft,'86','country-retained-after-failure');
  equal(h.test.S.authStage,'sessionSave','missing-session-stage-captured');
}]);
tests.push(['closing login invalidates pending QR response',async()=>{
  const h=harness(); await h.worker.event('lifecycle',{type:'start'}); const d=defer(); entry(h,'qrKey',()=>d.promise);
  h.test.A.startQR(); await h.settle(); await h.worker.event('lifecycle',{type:'stop'});
  d.resolve({data:{code:200,unikey:'late-key'}}); await h.settle();
  equal(h.test.S.qrSvg,'','closed-view-not-mutated'); equal(h.test.S.qrState,'idle','closed-qr-not-reopened');
}]);
tests.push(['secret write failure rolls back an already-written credential segment',async()=>{
  const h=harness(); await h.worker.event('lifecycle',{type:'start'});
  entry(h,'account',async()=>({data:{account:{id:8},profile:{userId:8,nickname:'Fixture'}}}));
  let writes=0; h.ctx.$metrix.setSecret=async(name,value)=>{writes++;if(name==='csrfSession')throw Error('fixture failure');h.secure.set(name,value);};
  await h.test.finishLogin('MUSIC_U=fixture-session; __csrf=fixture-csrf',h.test.getAuthEpoch()); await h.settle();
  ok(!h.test.S.loggedIn,'partial-commit-not-authenticated'); equal(writes,2,'failed-after-first-secret-write');
  equal(Object.keys(h.test.getSecure()).length,0,'partial-secret-rolled-back'); equal(h.test.S.accountBusy,false,'credential-failure-releases-busy');
}]);
tests.push(['secret delete failure still attempts every slot and releases logout busy',async()=>{
  const h=harness({secrets:{musicSession:'fixture',csrfSession:'fixture',extraSession:'fixture'}});
  await h.worker.event('lifecycle',{type:'start'}); let deletes=0;
  h.ctx.$metrix.deleteSecret=async name=>{deletes++;if(name==='musicSession')throw Error('fixture failure');h.secure.delete(name);};
  await h.test.A.logout(); await h.settle();
  equal(deletes,3,'logout-attempts-all-declared-secrets'); equal(Object.keys(h.test.getSecure()).length,1,'only-failed-secret-remains');
  equal(h.test.S.accountBusy,false,'logout-failure-releases-busy');ok(h.test.S.authError.includes('未能删除'),'partial-delete-prompts-retry');
}]);
tests.push(['feed batch respects two-artists/four-request concurrency ceiling',async()=>{
  const ids=[1,2,3,4,5], h=harness({saved:seeded(ids)}); let inFlight=0,max=0, pending=[];
  for(const method of ['artistSongs','artistAlbums']) entry(h,method,()=>{inFlight++;max=Math.max(max,inFlight);const d=defer();pending.push(d);return d.promise.finally(()=>inFlight--);});
  await h.worker.event('lifecycle',{type:'start'}); await h.runNext(0); await drain();
  equal(pending.length,4,'first-batch-four-requests'); equal(max,4,'max-four-in-flight');
  pending.splice(0).forEach(d=>d.resolve({data:{code:200,songs:[],hotAlbums:[]}})); await drain();
  ok(h.test.S.progress.includes('2 / 5'),'progress-counts-completed-artists');
  await h.runNext(100); await drain(); equal(pending.length,4,'second-batch-four-requests');
  pending.splice(0).forEach(d=>d.resolve({data:{code:200,songs:[],hotAlbums:[]}})); await drain();
  ok(h.test.S.progress.includes('4 / 5'),'progress-advances-over-full-queue');
  await h.runNext(100); await drain(); equal(pending.length,2,'last-batch-one-artist');
  pending.splice(0).forEach(d=>d.resolve({data:{code:200,songs:[],hotAlbums:[]}})); await drain();
  equal(h.test.S.syncing,false,'queue-terminates'); equal(max,4,'batch-concurrency-bound');
}]);
tests.push(['timer scheduling failure releases syncing state and permits retry',async()=>{
  const h=harness({saved:seeded([1,2,3])});
  for(const method of ['artistSongs','artistAlbums']) entry(h,method,async()=>({data:{code:200,songs:[],hotAlbums:[]}}));
  h.test.failTimer(true);await h.worker.event('lifecycle',{type:'start'});await drain();
  equal(h.test.S.syncing,false,'initial-timer-failure-releases-syncing');ok(h.test.S.issue,'timer-failure-has-safe-message');
  h.test.failTimer(false);h.test.A.refresh();await h.runNext(0);await drain();
  equal(h.test.S.syncing,true,'batch-queued-for-more-artists');h.test.failTimer(true);
  await h.runNext(100);await drain();
  equal(h.test.S.syncing,false,'last-batch-completes-after-initial-retry');
  h.test.A.refresh();await drain();equal(h.test.S.syncing,false,'retry-timer-failure-never-strands-syncing');
}]);

(async()=>{
  let passed=0;
  for (const [name,run] of tests) {
    try { await run(); passed++; labels.push(name); }
    catch (e) { console.log('FAIL '+name+' ['+String(e?.message||'unknown')+']'); process.exitCode=1; }
  }
  for (const name of labels) console.log('PASS '+name);
  console.log('RESULT '+passed+'/'+tests.length);
})().catch(()=>{console.log('FAIL harness');process.exitCode=1;});
