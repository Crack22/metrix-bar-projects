const fs = require('fs');
const vm = require('vm');
const assert = require('assert/strict');
const path = require('path');
const xml = fs.readFileSync(path.join(__dirname, 'system-monitor.bar'), 'utf8');
let js = xml.match(/<!\[CDATA\[([\s\S]*?)\]\]>/)[1];
js = js.replace(/import \{signal, computed, effect, effectScope, startBatch, endBatch\} from "https:\/\/esm.sh\/alien-signals@3\.2\.1";/, '');
js = js.replace('export default {', 'globalThis.dashboard = {');
js += '\nglobalThis.hooks = {read, state, readingErrors, unavailableReadings, sampleHardware, hardwareCards, panelProjection, histories, sampleCPU, sampleNetwork, sampleMemory, syncInputs, capabilities};';
function setup() {
  const backend = {supported: true, result: {timestamp: 1, devices: [{id:'fan0', name:'Fan', rpm:2000}]}, error: null, requests: []};
  const signal = v => function(...args) { if (args.length) v = args[0]; return v; };
  const context = {console, performance: {now:() => 1000}, navigator:{languages:['zh-Hans']},
    signal, computed: f => f, effect:f => f(), effectScope:f => {f();return ()=>{};}, startBatch:()=>{}, endBatch:()=>{},
    $metrix:{platform:'darwin', caniuse:async()=>backend.supported, invalidate:()=>{},
      system:async(name,args)=>{backend.requests.push({name,args}); if(backend.error) throw backend.error; return backend.result;}}};
  vm.createContext(context);
  vm.runInContext(js, context, {filename:'system-monitor.js'});
  return {h:context.hooks,b:backend};
}
const flatten = n => n == null ? '' : Array.isArray(n) ? n.map(flatten).join(' ') : typeof n !== 'object' ? String(n) : (n.props?.text || '') + ' ' + flatten(n.children);
let passed=0;
async function test(name, fn) { await fn(); passed++; console.log('PASS', name); }
(async()=>{
 await test('Exact missing SMC fan key returns null, not global error or fabricated RPM',async()=>{
   const {h,b}=setup(); b.error=new Error('SMC key unavailable');
   assert.equal(await h.read('metrics.sensors.fans'),null); assert.equal(h.state.errors,false);
   assert.equal(h.unavailableReadings.has('metrics.sensors.fans'),true);
   const text=flatten(h.hardwareCards()); assert.match(text,/系统未提供 SMC 风扇键/); assert.doesNotMatch(text,/0 RPM/);
 });
 await test('The same message on CPU is still a genuine error',async()=>{
   const {h,b}=setup(); b.error=new Error('SMC key unavailable'); await h.read('metrics.cpu.times');
   assert.equal(h.state.errors,true); assert.equal(h.unavailableReadings.size,0);
 });
 for(const message of ['permission denied','query timed out','SMC connection failed','SMC key unavailable: access denied']) {
   await test('Fan failure remains visible: '+message,async()=>{
     const {h,b}=setup(); b.error=new Error(message); await h.read('metrics.sensors.fans');
     assert.equal(h.state.errors,true); assert.equal(h.readingErrors.has('metrics.sensors.fans'),true);
     assert.equal(h.unavailableReadings.size,0);
   });
 }
 await test('Successful fan read clears unavailable state and preserves real RPM',async()=>{
   const {h,b}=setup(); b.error=new Error('SMC key unavailable'); await h.read('metrics.sensors.fans');
   b.error=null; const result=await h.read('metrics.sensors.fans'); h.state.hardware.fans=result;
   assert.equal(h.unavailableReadings.size,0); assert.equal(h.state.errors,false);
   assert.match(flatten(h.hardwareCards()),/2000 RPM/); assert.doesNotMatch(flatten(h.hardwareCards()),/SMC 风扇键/);
 });
 await test('A zero-RPM real fan is preserved rather than treated as missing',async()=>{
   const {h,b}=setup(); b.result={timestamp:1,devices:[{id:'fan0',name:'Fan',rpm:0}]};
   h.state.hardware.fans=await h.read('metrics.sensors.fans'); assert.match(flatten(h.hardwareCards()),/0 RPM/);
   assert.equal(h.unavailableReadings.size,0); assert.equal(h.state.errors,false);
 });
 await test('Empty fan list is legitimate and creates no error',async()=>{
   const {h,b}=setup(); b.result={timestamp:1,devices:[]}; await h.read('metrics.sensors.fans');
   assert.equal(h.state.errors,false); assert.equal(h.unavailableReadings.size,0);
 });
 await test('Unsupported capability clears notice without sampling hardware',async()=>{
   const {h,b}=setup(); b.error=new Error('SMC key unavailable'); await h.read('metrics.sensors.fans');
   b.supported=false; const count=b.requests.length; await h.read('metrics.sensors.fans');
   assert.equal(b.requests.length,count); assert.equal(h.unavailableReadings.size,0); assert.equal(h.state.errors,false);
 });
 await test('Another real sensor failure is not masked by missing fan key',async()=>{
   const {h,b}=setup(); b.error=new Error('SMC key unavailable'); await h.read('metrics.sensors.fans');
   b.error=new Error('permission denied'); await h.read('metrics.sensors.temperatures');
   assert.equal(h.state.errors,true); assert.equal(h.readingErrors.has('metrics.sensors.temperatures'),true);
 });
 await test('Fan missing-to-failed-to-recovered transitions remain accurate',async()=>{
   const {h,b}=setup(); b.error=new Error('permission denied'); await h.read('metrics.sensors.fans'); assert.equal(h.state.errors,true);
   b.error=new Error('SMC key unavailable'); await h.read('metrics.sensors.fans'); assert.equal(h.state.errors,false);
   b.error=new Error('query timed out'); await h.read('metrics.sensors.fans'); assert.equal(h.state.errors,true); assert.equal(h.unavailableReadings.size,0);
   b.error=null; await h.read('metrics.sensors.fans'); assert.equal(h.state.errors,false);
 });
 await test('Panel publication tracks optional availability even without error boolean changes',async()=>{
   const {h,b}=setup(); await h.read('metrics.sensors.fans'); const before=JSON.stringify(h.panelProjection()); b.error=new Error('SMC key unavailable');
   await h.read('metrics.sensors.fans'); const missing=JSON.stringify(h.panelProjection()); assert.notEqual(before,missing);
   b.error=null; await h.read('metrics.sensors.fans'); assert.equal(JSON.stringify(h.panelProjection()),before);
 });
 console.log('All '+passed+' regression tests passed.');
})().catch(e=>{console.error(e);process.exit(1);});
