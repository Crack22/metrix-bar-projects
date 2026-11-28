const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const base='/var/minis/workspace/cf-status/';
const seed=JSON.parse(fs.readFileSync(base+'site/sites.json','utf8')).sites;
let mode='ok';const target=seed[0].url;
const ctx=vm.createContext({URL,Map,Set,Date,Promise,JSON,Array,String,Number,Math,Error,AbortSignal,AbortController,DOMException,Response,setTimeout,clearTimeout,localStorage:{getItem:()=>null,setItem:()=>{}},$metrix:{invalidate:()=>{},caniuse:async()=>false,openURL:()=>{}},fetch:async(url,opts)=>{
  if(url===target&&mode==='network')throw new Error('Network unreachable');
  if(url===target&&mode==='timeout')return new Promise((resolve,reject)=>{const fail=()=>reject(new DOMException('The operation was aborted','AbortError'));if(opts.signal.aborted)fail();else opts.signal.addEventListener('abort',fail,{once:true});});
  return new Response(null,{status:200});
}});
let source=fs.readFileSync(base+'dashboard.js','utf8').replace('__SEED_SITES__',JSON.stringify(seed)).replace('export default {','globalThis.monitor = {');
source+='\nglobalThis.testAPI={probe,state,summary,tray,sites:()=>sites};';
vm.runInContext(source,ctx);
(async()=>{
  const api=ctx.testAPI,site=api.sites().find(s=>s.url===target);
  assert.equal(api.summary().kind,'unknown');
  await Promise.all(api.sites().map(s=>api.probe(s)));
  assert.equal(api.summary().kind,'up');
  mode='network';await api.probe(site);assert.equal(api.state(site).kind,'down');assert.match(api.state(site).error,/Network unreachable/);
  mode='ok';await api.probe(site);assert.equal(api.summary().kind,'up');assert.equal(api.tray().error,'');
  mode='timeout';const keepAlive=setTimeout(()=>{},12000);const begin=Date.now();await api.probe(site);clearTimeout(keepAlive);
  assert(Date.now()-begin>=9900);assert.equal(api.state(site).kind,'down');assert.match(api.state(site).error,/10秒/);assert.match(decodeURIComponent(api.tray().icon),/#08090c/);
  mode='ok';await api.probe(site);assert.equal(api.summary().kind,'up');assert.equal(api.tray().error,'');assert.match(decodeURIComponent(api.tray().icon),/#15803d/);
  const real=Date.now();ctx.Date=class extends Date{static now(){return real+200000;}};
  assert.equal(api.summary().kind,'unknown');assert.notEqual(api.summary().kind,'up');
  const report={passed:true,tests:['initial-not-green','all-2xx-green','network-error-red','network-recovery-clears-error','real-10s-abort-red','timeout-recovery-green','stale-results-not-green']};
  fs.writeFileSync(base+'tests/unit-runtime.json',JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));
})().catch(e=>{console.error(e.message);process.exitCode=1;});
