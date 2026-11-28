const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const path=require('node:path');
const root=__dirname,source=fs.readFileSync(path.join(root,'website-status-monitor.bar'),'utf8');
let script=source.match(/<!\[CDATA\[([\s\S]*?)\]\]>/)[1].replace('export default {','globalThis.monitor={');
script+='\nglobalThis.api={tray,summary,probe,sites:()=>sites,setMonitorError:v=>{monitorError=v}};';
let calls=0,mode=200;
const ctx=vm.createContext({URL,Map,Set,Date,Promise,JSON,Array,String,Number,Math,Error,AbortSignal,AbortController,DOMException,Response,setTimeout,clearTimeout,localStorage:{getItem:()=>null,setItem:()=>{}},$metrix:{invalidate:()=>{},caniuse:async()=>false,openURL:()=>{}},fetch:async()=>{calls++;if(mode==='network')throw new Error('Network unreachable');if(mode==='timeout')throw new Error('timeout');return new Response(null,{status:mode});}});
vm.runInContext(script,ctx);
const tests=[];
function pass(name){tests.push(name)}
(async()=>{
 const empty={id:'instance-test',reason:'initial',inputs:{}};
 await ctx.monitor.scheduled(empty);await ctx.monitor.event('lifecycle',{type:'start'});await ctx.monitor.event('refresh-now');
 assert.equal(calls,0);assert.equal(ctx.api.tray().error,'');pass('empty-neutral-and-no-network');
 const env={id:'instance-test',reason:'inputs-changed',inputs:{custom_url_1:'https://one.example/',custom_name_1:'网站一',custom_url_2:'https://two.example/',custom_name_2:'网站二'}};
 ctx.monitor.render(env);
 for(const next of [500,403,429,'network','timeout',200]){
  mode=next;await ctx.monitor.scheduled(env);const view=ctx.monitor.render(env),serialized=JSON.stringify(view.panel);
  assert.equal(view.tray.error,'');assert.equal(ctx.api.summary().down,next===200?0:2);
  if(next===200){assert(serialized.includes('所有网站运行正常'));}
  else {assert(serialized.includes('2 个网站检测异常'));assert(serialized.includes('#0b0b0d'));assert(view.tray.tooltip.includes('网站一：'));assert.equal(view.tray.title,'异常 2/2');}
  if(typeof next==='number'&&next!==200)assert(serialized.includes('HTTP '+next));
  pass(String(next)+'-keeps-results-without-dashboard-error');
 }
 ctx.api.setMonitorError('巡检未完成：test internal failure');assert.equal(ctx.api.tray().error,'巡检未完成：test internal failure');pass('internal-worker-failure-still-reported');
 const result={passed:true,tests};fs.writeFileSync(path.join(root,'unit-result.json'),JSON.stringify(result,null,2));console.log(JSON.stringify(result,null,2));
})().catch(e=>{console.error(e);process.exitCode=1;});
