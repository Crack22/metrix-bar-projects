const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),path=require('node:path');
const sourcePath=process.argv[2]||path.join(__dirname,'website-status-monitor.bar');
const source=fs.readFileSync(sourcePath,'utf8');
const script=source.match(/<!\[CDATA\[([\s\S]*?)\]\]>/)[1].replace('export default {','globalThis.monitor={')+'\nglobalThis.api={launch,tray,summary,sites:()=>sites,status:()=>({busy,done,finishedAt,monitorError}),setError:v=>{monitorError=v}};';
const tick=()=>new Promise(r=>setTimeout(r,0));
function sandbox(mode='supported',options={}){
 let active=false,attempts=0,accepted=0,capCalls=0,calls=[],background=[],pending=[],peak=0,running=0,status=options.status||200;
 const metrix={invalidate(){},openURL(){},caniuse:async()=>{capCalls++;return true;}};
 if(mode!=='absent')metrix.waitUntil=task=>{attempts++;if(mode==='rejected'||!active)throw Error('waitUntil requires an active Worker callback');accepted++;background.push(task);};
 const ctx=vm.createContext({URL,Map,Set,Date,Promise,JSON,Array,String,Number,Math,Error,AbortSignal,AbortController,DOMException,Response,setTimeout,clearTimeout,
  localStorage:{getItem:k=>k==='catalog-v1'?'[{"name":"old-default","url":"https://old.example/"}]':null,setItem(){}},$metrix:metrix,
  fetch:async url=>{calls.push(url);running++;peak=Math.max(peak,running);try{if(options.slow)await new Promise(r=>pending.push(r));if(status==='network')throw Error('Network unreachable');return new Response(null,{status});}finally{running--;}}
 });
 vm.runInContext(script,ctx);
 const invoke=fn=>{active=true;try{return fn();}finally{active=false;}};
 const env=(count=2,reason='interval')=>({id:'instance-test',reason,inputs:Object.fromEntries(Array.from({length:count},(_,i)=>[['custom_url_'+(i+1),'https://site'+(i+1)+'.example/'],['custom_name_'+(i+1),'网站'+(i+1)]]).flat())});
 const drain=async()=>{await tick();await Promise.all(background);await tick();};
 return {ctx,invoke,env,drain,calls,release(){const p=pending;pending=[];p.forEach(r=>r());},setStatus(v){status=v;},stats:()=>({attempts,accepted,capCalls,peak,pending:pending.length})};
}
const passed=[];
async function test(name,fn){await fn();passed.push(name);console.log('PASS '+name);}
(async()=>{
 await test('synchronous-registration-before-await',async()=>{const s=sandbox();s.ctx.monitor.render(s.env());await s.invoke(()=>s.ctx.api.launch());await s.drain();assert.equal(s.stats().accepted,1);assert.equal(s.stats().capCalls,0);assert.equal(s.ctx.api.tray().error,'');assert.equal(s.calls.length,2);});
 await test('supported-background-no-overlap-and-busy-until-finish',async()=>{const s=sandbox('supported',{slow:true});s.ctx.monitor.render(s.env());await s.invoke(()=>s.ctx.monitor.event('refresh-now'));await tick();assert.equal(s.ctx.api.status().busy,true);await s.invoke(()=>s.ctx.monitor.scheduled(s.env()));await s.invoke(()=>s.ctx.api.tray().menu[0].onClick());assert.equal(s.stats().attempts,1);assert.equal(s.calls.length,2);s.release();await s.drain();assert.equal(s.ctx.api.status().busy,false);assert.equal(s.ctx.api.status().done,2);});
 for(const mode of ['absent','rejected'])await test(mode+'-awaits-same-task-without-duplicate-cycle',async()=>{const s=sandbox(mode,{slow:true});s.ctx.monitor.render(s.env());let ended=false;const p=s.invoke(()=>s.ctx.api.launch()).then(()=>{ended=true;});await tick();assert.equal(ended,false);assert.equal(s.ctx.api.status().busy,true);await s.invoke(()=>s.ctx.api.launch());assert.equal(s.calls.length,2);s.release();await p;await s.drain();assert.equal(s.ctx.api.status().done,2);assert.equal(s.ctx.api.status().busy,false);assert.equal(s.ctx.api.tray().error,'');assert.equal(s.calls.length,2);});
 await test('late-context-registration-rejection-is-not-fatal',async()=>{const s=sandbox();s.ctx.monitor.render(s.env());await Promise.resolve();await s.ctx.api.launch();assert.equal(s.stats().attempts,1);assert.equal(s.stats().accepted,0);assert.equal(s.calls.length,2);assert.equal(s.ctx.api.tray().error,'');});
 await test('stale-startup-error-clears-after-success',async()=>{const s=sandbox();s.ctx.monitor.render(s.env());s.ctx.api.setError('无法启动巡检：waitUntil requires an active Worker callback');await s.invoke(()=>s.ctx.api.launch());await s.drain();assert.equal(s.ctx.api.tray().error,'');assert.equal(s.ctx.api.summary().up,2);assert.equal(s.ctx.api.tray().title,'正常 2/2');});
 await test('empty-inputs-ignore-old-catalog-and-make-no-requests',async()=>{const s=sandbox();await s.invoke(()=>s.ctx.monitor.scheduled(s.env(0,'initial')));await s.invoke(()=>s.ctx.monitor.event('lifecycle',{type:'start'}));await s.invoke(()=>s.ctx.monitor.event('refresh-now'));await s.invoke(()=>s.ctx.monitor.scheduled(s.env(0)));await s.drain();assert.equal(s.calls.length,0);assert.equal(s.stats().attempts,0);assert.equal(s.ctx.api.tray().error,'');assert.equal(s.ctx.api.tray().title,'网站监控 · 待添加');});
 await test('staging-preflight-does-not-launch',async()=>{const s=sandbox();await s.invoke(()=>s.ctx.monitor.scheduled(s.env(2,'initial')));await tick();assert.equal(s.calls.length,0);assert.equal(s.stats().attempts,0);});
 await test('lifecycle-start-launches-once',async()=>{const s=sandbox();s.ctx.monitor.render(s.env());await s.invoke(()=>s.ctx.monitor.event('lifecycle',{type:'start'}));await s.drain();assert.equal(s.calls.length,2);assert.equal(s.ctx.api.summary().up,2);});
 await test('max-ten-targets-with-four-concurrent-requests',async()=>{const s=sandbox('supported',{slow:true});s.ctx.monitor.render(s.env(10));await s.invoke(()=>s.ctx.api.launch());for(let i=0;i<5;i++){await tick();assert(s.stats().peak<=4);s.release();}await s.drain();assert.equal(s.calls.length,10);assert.equal(s.stats().peak,4);assert.equal(s.ctx.api.status().done,10);});
 for(const status of [500,403,429,'network'])await test('site-'+status+'-stays-in-card-not-worker-error',async()=>{const s=sandbox('supported',{status});s.ctx.monitor.render(s.env());await s.invoke(()=>s.ctx.api.launch());await s.drain();assert.equal(s.ctx.api.summary().down,2);assert.equal(s.ctx.api.tray().error,'');assert.equal(s.ctx.api.tray().title,'异常 2/2');assert(s.ctx.api.tray().tooltip.includes('网站1：'));});
 await test('repeated-manual-and-interval-refreshes-complete',async()=>{const s=sandbox();for(let i=0;i<3;i++){await s.invoke(()=>s.ctx.monitor.scheduled(s.env()));await s.drain();}assert.equal(s.calls.length,6);assert.equal(s.stats().accepted,3);assert.equal(s.ctx.api.status().busy,false);assert.equal(s.ctx.api.tray().error,'');});
 await test('internal-errors-are-still-visible-until-new-attempt',async()=>{const s=sandbox();s.ctx.monitor.render(s.env());s.ctx.api.setError('巡检未完成：internal failure');assert.equal(s.ctx.api.tray().error,'巡检未完成：internal failure');});
 console.log(JSON.stringify({passed:true,count:passed.length,tests:passed},null,2));
})().catch(e=>{console.error(e);process.exitCode=1;});
