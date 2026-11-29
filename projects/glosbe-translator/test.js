// Deterministic offline tests; no live fetch, personal text or clipboard access.
const assert=require('node:assert/strict'), fs=require('node:fs'), vm=require('node:vm');
const source=fs.readFileSync(__dirname+'/controller.js','utf8');
const create=vm.runInNewContext(source+'\ncreateTranslatorController;',{AbortController,Set,JSON,Array,Promise,Error,Number});
const languages=JSON.parse(fs.readFileSync(__dirname+'/languages.json','utf8'));
const delay=ms=>new Promise(r=>setTimeout(r,ms));
const response=(translation,input)=>({ok:true,status:200,text:async()=>JSON.stringify({translation,input})});
function setup(options={}) {
 const calls=[], saved=new Map(Object.entries(options.saved||{})), tasks=[], writes=[];
 const deps={languages,storage:{getItem:k=>saved.get(k)||null,setItem:(k,v)=>{if(options.storageFail)throw Error('disk');saved.set(k,v);writes.push([k,v]);}},setTimeout,clearTimeout,invalidate(){},debounceMs:8,timeoutMs:35,
  fetch:async(url,init)=>{calls.push({url,init});return options.fetch?options.fetch(url,init,calls.length):response('translated: '+init.body,init.body);},
  waitUntil:options.background==='missing'?undefined:p=>{if(options.background==='reject')throw Error('waitUntil requires an active Worker callback');tasks.push(p);}};
 const c=create(deps);if(options.start!==false)c.start();return {c,calls,saved,tasks,writes};
}
async function waitFor(predicate) {for(let i=0;i<100;i++){if(predicate())return;await delay(1);}throw Error('condition timed out');}
const tests=[];function test(name,fn){tests.push([name,fn]);}
test('start/empty/refresh never sends a request',async()=>{const {c,calls}=setup({start:false});c.input('not active');c.start();await c.flush();assert.equal(calls.length,0);assert.equal(c.state.text,'');});
test('default language direction is Chinese to English',()=>{const {c}=setup();assert.equal(c.state.source,'zh');assert.equal(c.state.target,'en');});
test('automatic debounce coalesces rapid edits',async()=>{const {c,calls}=setup();c.input('old');await delay(2);c.input('new');await c.flush();assert.equal(calls.length,1);assert.equal(calls[0].init.body,'new');assert.equal(c.state.translation,'translated: new');});
test('one registered supervisor handles all pending edits',async()=>{const {c,tasks}=setup();c.input('a');c.input('b');c.input('c');await c.flush();assert.equal(tasks.length,1);c.input('d');await c.flush();assert.equal(tasks.length,2);});
test('IME composition does not send intermediate pinyin',async()=>{const {c,calls}=setup();c.composition(true);c.input('nihao');await c.flush();await delay(12);assert.equal(calls.length,0);c.input('你好');c.composition(false);await c.flush();assert.equal(calls.length,1);assert.equal(calls[0].init.body,'你好');});
test('old in-flight response cannot replace newer text',async()=>{let first;const {c,calls}=setup({fetch:(_u,i,n)=>n===1?new Promise(r=>first=r):response('new result',i.body)});c.input('first');await waitFor(()=>calls.length===1);c.input('second');assert.equal(calls[0].init.signal.aborted,true);first(response('old result','first'));await c.flush();assert.equal(calls.length,2);assert.equal(c.state.translation,'new result');});
test('clear aborts work and removes obsolete output',async()=>{let finish;const {c,calls}=setup({fetch:()=>new Promise(r=>finish=r)});c.input('sample');await waitFor(()=>calls.length===1);c.clear();finish(response('obsolete','sample'));await c.flush();assert.equal(c.state.text,'');assert.equal(c.state.translation,'');assert.equal(c.ready(),false);});
test('copy readiness resets immediately on edit',async()=>{const {c}=setup();c.input('first');await c.flush();assert.equal(c.ready(),true);c.input('second');assert.equal(c.ready(),false);assert.equal(c.state.translation,'');await c.flush();});
test('network timeout is explicit and retryable',async()=>{const {c}=setup({fetch:(_u,i)=>new Promise((_,reject)=>i.signal.addEventListener('abort',()=>reject(Error('aborted'))))});c.input('sample');await c.flush();assert.equal(c.state.status,'error');assert.match(c.state.error,/超时/);});
test('background registration rejection waits for same task',async()=>{const {c,calls}=setup({background:'reject'});const result=c.input('sample');assert.equal(typeof result.then,'function');await result;assert.equal(calls.length,1);assert.equal(c.state.status,'done');});
test('missing background API retains functional fallback',async()=>{const {c,calls}=setup({background:'missing'});await c.input('sample');assert.equal(calls.length,1);assert.equal(c.state.status,'done');});
test('only language preferences are persisted',async()=>{const {c,writes}=setup();c.input('PRIVATE ORIGINAL');await c.flush();c.language('target','fr');await c.flush();assert.equal(writes.length,1);for(const [,value] of writes){assert.deepEqual(Object.keys(JSON.parse(value)).sort(),['source','target']);assert.ok(!value.includes('PRIVATE'));assert.ok(!value.includes('translated'));}});
test('invalid restored languages and old text are ignored',()=>{const {c}=setup({saved:{'glosbe-translator.preferences.v1':JSON.stringify({source:'invalid',target:'ja',text:'OLD PRIVATE TEXT',translation:'OLD'})}});assert.equal(c.state.source,'zh');assert.equal(c.state.target,'ja');assert.equal(c.state.text,'');assert.equal(c.state.translation,'');});
test('language swap retranslates latest original text',async()=>{const {c,calls}=setup();c.input('hello');await c.flush();c.swap();await c.flush();assert.equal(c.state.source,'en');assert.equal(c.state.target,'zh');assert.ok(calls[1].url.endsWith('sourceLang=en&targetLang=zh'));assert.equal(calls[1].init.body,'hello');});
test('same language explicitly returns original without request',async()=>{const {c,calls}=setup();c.language('source','en');c.input('same');await c.flush();assert.equal(calls.length,0);assert.equal(c.state.translation,'same');assert.equal(c.state.status,'identity');});
test('unknown language values are never used',()=>{const {c,writes}=setup();c.language('target','https://evil.invalid');assert.equal(c.state.target,'en');assert.equal(writes.length,0);});
test('Unicode character limit counts code points not UTF16',async()=>{const {c,calls}=setup();c.input('🙂'.repeat(5000));await c.flush();assert.equal(c.count(),5000);assert.equal(calls.length,1);c.input('🙂'.repeat(5001));await c.flush();assert.equal(calls.length,1);assert.match(c.state.error,/5000/);});
for(const [name,status] of [['limit',429],['forbidden',403],['server',500]])test('safe HTTP '+name+' error',async()=>{const {c}=setup({fetch:async()=>({ok:false,status,text:async()=>'<html>PRIVATE ORIGINAL SHOULD NOT APPEAR</html>'})});c.input('input');await c.flush();assert.equal(c.state.status,'error');assert.ok(!c.state.error.includes('PRIVATE'));assert.equal(c.state.translation,'');});
for(const body of ['not json','{}','{"translation":""}','{"translation":"wrong","input":"other"}'])test('malformed or mismatched payload '+body,async()=>{const {c}=setup({fetch:async()=>({ok:true,status:200,text:async()=>body})});c.input('sample');await c.flush();assert.equal(c.state.status,'error');assert.equal(c.ready(),false);});
test('request is exact HTTPS origin, plain text and no credentials',async()=>{const {c,calls}=setup();c.input('line one\nline two');await c.flush();const {url,init}=calls[0];assert.ok(url.startsWith('https://translator-api.glosbe.com/'));assert.equal(init.method,'POST');assert.equal(init.redirect,'error');assert.equal(init.headers['Content-Type'],'text/plain;charset=UTF-8');assert.equal(init.body,'line one\nline two');assert.equal(Object.keys(init.headers).some(k=>/cookie|authorization/i.test(k)),false);});
test('stop discards late replies and all session text',async()=>{let finish;const {c,calls}=setup({fetch:()=>new Promise(r=>finish=r)});c.input('private');await waitFor(()=>calls.length===1);c.stop();finish(response('late','private'));await c.flush();assert.equal(c.state.text,'');assert.equal(c.state.translation,'');assert.equal(c.state.active,false);});
test('restart clears interrupted IME composition',async()=>{const {c,calls}=setup();c.composition(true);c.input('unfinished');c.stop();c.start();c.input('fresh');await c.flush();assert.equal(calls.length,1);assert.equal(c.state.status,'done');});
test('preference write failure remains visible',()=>{const {c}=setup({storageFail:true});c.language('target','ja');assert.match(c.state.notice,/未能保存/);});
test('empty and whitespace-only inputs never fetch',async()=>{const {c,calls}=setup();c.input(' \n\t ');await c.flush();assert.equal(calls.length,0);assert.equal(c.state.status,'idle');});
test('UI is native, controlled and only writes clipboard on click',async()=>{
 const tasks=[], writes=[];const storage=new Map();
 const context={AbortController,Set,JSON,Array,Promise,Error,Number,Blob,setTimeout,clearTimeout,LANGUAGES:languages,TRANSLATE_ICON:'data:image/svg+xml,test',
  localStorage:{getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,v)},fetch:async(_u,i)=>response('example translation',i.body),
  $metrix:{invalidate(){},waitUntil:p=>tasks.push(p),panel:{open(){}}},
  ClipboardItem:class{constructor(representations){this.representations=representations;}},navigator:{clipboard:{write:async items=>writes.push(items)}}};
 vm.createContext(context);const view=fs.readFileSync(__dirname+'/dashboard.js','utf8').replace('export default {','globalThis.dashboardExport = {');
 vm.runInContext(source+'\n'+view,context);
 const app=context.dashboardExport;app.event('lifecycle',{type:'start'});
 const flatten=node=>!node?[]:[node,...(node.children||[]).flatMap(flatten)];
 const find=key=>flatten(app.render().panel).find(n=>n.props?.key===key);
 assert.equal('rows' in find('source-text').props,false);assert.equal('rows' in find('translation-text').props,false);
 assert.equal(find('translation-text').props.readOnly,true);assert.equal(find('copy-translation').props.disabled,true);assert.equal(writes.length,0);
 find('source-text').props.onChange('hello');await tasks[tasks.length-1];
 assert.equal(find('translation-text').props.value,'example translation');assert.equal(find('copy-translation').props.disabled,false);assert.equal(writes.length,0);
 await find('copy-translation').props.onClick();assert.equal(writes.length,1);assert.equal(await writes[0][0].representations['text/plain'].text(),'example translation');
 find('clear-text').props.onClick();assert.equal(find('translation-text').props.value,'');assert.equal(find('copy-translation').props.disabled,true);
});
test('self-contained source has minimal origin and no account inputs',()=>{const bar=fs.readFileSync(__dirname+'/glosbe-translator.bar','utf8');assert.equal((bar.match(/<network /g)||[]).length,1);assert.ok(bar.includes('origin="https://translator-api.glosbe.com"'));assert.ok(!bar.includes('<input '));assert.ok(!bar.includes('refresh="'));assert.ok(!bar.includes('apis="all"'));assert.equal(languages.length,new Set(languages.map(x=>x.value)).size);});
(async()=>{let failed=0;for(const [name,fn] of tests){try{await fn();console.log('PASS',name);}catch(e){failed++;console.error('FAIL',name,e.message);}}console.log(JSON.stringify({tests:tests.length,passed:tests.length-failed,failed}));if(failed)process.exitCode=1;})();
