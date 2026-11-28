const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const b=__dirname+'/';let code=fs.readFileSync(b+'dashboard.js','utf8').replace('export default {','globalThis.monitor={');code+='\nglobalThis.api={summary,tray,sites:()=>sites,probe,state};';
const oldCatalog=JSON.stringify([{name:'旧默认站点',url:'https://old-default.example/'}]);let calls=0,mode='ok';
const ctx=vm.createContext({URL,Map,Set,Date,Promise,JSON,Array,String,Number,Math,Error,AbortSignal,AbortController,DOMException,Response,setTimeout,clearTimeout,localStorage:{getItem:k=>k==='catalog-v1'?oldCatalog:null,setItem:()=>{}},$metrix:{invalidate:()=>{},caniuse:async()=>false,openURL:()=>{}},fetch:async()=>{calls++;if(mode==='network')throw new Error('Network unreachable');return new Response(null,{status:200});}});
vm.runInContext(code,ctx);
(async()=>{
 const empty={id:'instance-test',reason:'initial',inputs:{}};
 await ctx.monitor.event('lifecycle',{type:'start'});await ctx.monitor.scheduled(empty);await ctx.monitor.event('refresh-now');await ctx.monitor.scheduled({...empty,reason:'interval'});
 assert.equal(calls,0);assert.equal(ctx.api.sites().length,0);assert.equal(ctx.api.summary().kind,'unknown');assert.equal(ctx.api.tray().title,'网站监控 · 待添加');assert(!JSON.stringify(ctx.monitor.render(empty)).includes('旧默认站点'));
 const custom={id:'instance-test',reason:'inputs-changed',inputs:{custom_url_1:'https://example.com/',custom_name_1:'我的网站'}};
 await ctx.monitor.scheduled(custom);assert.equal(calls,1);assert.equal(ctx.api.summary().kind,'up');assert.equal(ctx.api.sites().length,1);
 mode='network';await ctx.api.probe(ctx.api.sites()[0]);assert.equal(ctx.api.summary().kind,'down');mode='ok';await ctx.api.probe(ctx.api.sites()[0]);assert.equal(ctx.api.summary().kind,'up');
 const count=calls;await ctx.monitor.scheduled({...empty,reason:'inputs-changed'});assert.equal(calls,count);assert.equal(ctx.api.sites().length,0);assert.equal(ctx.api.summary().kind,'unknown');
 const view=JSON.stringify(ctx.monitor.render(empty));assert(view.includes('网站状态监控'));assert(!view.includes('Cloudflare'));assert(!view.includes('CF '));
 const result={passed:true,tests:['old-catalog-cache-ignored','empty-state-neutral-not-green','empty-start-refresh-interval-no-network','custom-only-requests','network-failure-red-and-recovery','delete-last-site-empty-no-network','all-visible-titles-renamed']};fs.writeFileSync(b+'tests/unit-manual.json',JSON.stringify(result,null,2));console.log(JSON.stringify(result,null,2));
})().catch(e=>{console.error(e);process.exitCode=1;});
