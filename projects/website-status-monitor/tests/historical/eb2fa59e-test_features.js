const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const base='/var/minis/workspace/cf-status/';
const seed=JSON.parse(fs.readFileSync(base+'site/sites.json','utf8')).sites;
let code=fs.readFileSync(base+'dashboard.js','utf8').replace('__SEED_SITES__',JSON.stringify(seed)).replace('export default {','globalThis.monitor={');
code+='\nglobalThis.test={panel,summary,setDisplayLimit,syncEnv,toggleCustom,open,addCustom,removeCustom,setBusy:v=>{busy=v;},actionError:()=>actionError,configError:()=>configError};';
function sandbox(store=new Map()){
  const calls=[],opened=[];let failOpen=false;
  const ctx=vm.createContext({URL,Map,Set,Date,Promise,JSON,Array,String,Number,Math,Error,AbortSignal,AbortController,DOMException,Response,setTimeout,clearTimeout,localStorage:{getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v)},$metrix:{invalidate:()=>{},caniuse:async()=>false,secret:()=> 'fixture-only-token',openURL:u=>{if(failOpen)throw new Error('simulated open failure');opened.push(u);}},fetch:async(url,opts={})=>{calls.push({url,...opts});return new Response(url.endsWith('/api/sites')?JSON.stringify({sites:seed}):'{}',{status:200});}});
  vm.runInContext(code,ctx);return {ctx,calls,opened,store,failOpen:v=>failOpen=v};
}
function node(tree,key){if(tree?.props?.key===key)return tree;for(const c of tree?.children||[]){const n=node(c,key);if(n)return n;}}
const env={id:'instance-test',reason:'initial',inputs:{}};
(async()=>{
  let s=sandbox();await s.ctx.monitor.scheduled(env);assert.equal(s.calls.length,0);assert.equal(s.ctx.test.summary().kind,'unknown');
  await s.ctx.monitor.event('lifecycle',{type:'start'});assert.equal(s.calls.length,16);assert.equal(s.ctx.test.summary().kind,'up');
  const normal=sandbox();await normal.ctx.monitor.event('lifecycle',{type:'start'});assert.equal(normal.calls.length,0);await normal.ctx.monitor.scheduled(env);assert.equal(normal.calls.length,16);
  s.ctx.test.open({url:seed[0].url,name:'own-site'})();assert.equal(s.opened[0],seed[0].url);
  s.failOpen(true);s.ctx.test.open({url:seed[0].url})();assert.match(s.ctx.test.actionError(),/simulated open failure/);
  const credentialUrl=new URL('https://example.com/');credentialUrl.username='fixture-user';credentialUrl.password='fixture-password';s.failOpen(false);s.ctx.test.open({url:credentialUrl.href})();assert.equal(s.opened.length,1);assert.match(s.ctx.test.actionError(),/账号密码/);
  s.ctx.test.setDisplayLimit(3);assert.equal(node(s.ctx.test.panel(),'display-limit').props.value,3);assert.equal(s.store.get('display-limit-v1'),'3');
  const restored=sandbox(s.store);assert.equal(node(restored.ctx.test.panel(),'display-limit').props.value,3);s.ctx.test.setDisplayLimit(0);
  s.ctx.test.toggleCustom();let n=node(s.ctx.test.panel(),'custom-url');
  s.ctx.test.setBusy(true);const before=s.calls.length;await n.props.onSubmit('https://example.com/');assert.equal(s.calls.length,before);
  s.ctx.test.setBusy(false);n=node(s.ctx.test.panel(),'custom-url');await n.props.onSubmit('https://example.com/');
  const posted=s.calls.filter(v=>v.method==='POST');assert.equal(posted.length,1);assert.equal(posted[0].url,'http://127.0.0.1:6387/v0/dashboards/instance-test/inputs');
  assert.equal(JSON.parse(posted[0].body).inputs.custom_url_1,'https://example.com/');
  const result={passed:true,tests:['preflight-no-network-or-false-green','reload-activation-immediate-sweep','normal-start-syncs-inputs-before-sweep','browser-open-dispatched','open-error-visible','credential-url-rejected','display-limit-persists','busy-enter-no-write','enter-uses-submitted-value','writes-only-own-instance']};
  fs.writeFileSync(base+'tests/unit-features.json',JSON.stringify(result,null,2));console.log(JSON.stringify(result,null,2));
})().catch(e=>{console.error(e);process.exitCode=1;});
