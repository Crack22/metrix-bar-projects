// Website availability monitor; manual targets only, no default websites.
// Native list/header/refresh composition references Metrix.Bar's official
// github-repo.bar (AGPL-3.0-only); no GitHub service logic or credentials reused.
const API_BASE='http://127.0.0.1:6387';
const CUSTOM_MAX=10;
let customSites=[],currentInputs={},instanceId='',inputKey='';
let formName='',formUrl='',configBusy=false,configMessage='',configError='',actionMessage='',actionError='';
let showCustom=localStorage.getItem('custom-form-open-v1')==='1';
let displayLimit=Math.max(0,Math.min(80,Math.trunc(Number(localStorage.getItem('display-limit-v1')||0)||0)));
const TIMEOUT = 10000;
const STALE = 150000;
const h = (type,props,...children)=>({type,props:props||{},children:children.flat().filter(v=>v!==null&&v!==undefined&&v!==false)});
const tx = (text,props={})=>{const {color,...rest}=props;return h('Text',{text:String(text),...rest,...(color?{textColor:color}:{})});};
const clean = (v,n=150)=>String(v??'').replace(/[\x00-\x1f]/g,' ').slice(0,n);
// Only explicit custom inputs are monitoring targets. Legacy catalog cache is ignored.
let sites=[];
function mergeSites(){const map=new Map();for(const s of customSites)if(!map.has(s.url))map.set(s.url,s);sites=[...map.values()];}
function syncEnv(env){
  if(!env)return;
  if(typeof env.id==='string'&&env.id)instanceId=env.id;
  const next=env.inputs||{};const key=JSON.stringify(next);if(key===inputKey)return;
  inputKey=key;currentInputs={...next};customSites=[];
  for(let i=1;i<=CUSTOM_MAX;i++){
    const raw=String(next['custom_url_'+i]||'').trim();if(!raw)continue;
    let url=raw,invalid='';
    try{const u=new URL(raw);u.hash='';if(u.protocol!=='https:'||u.username||u.password)throw new Error('仅支持不含账号密码的HTTPS网址');url=u.href;}catch(e){invalid=clean(e.message||'网址无效');}
    customSites.push({id:'custom-'+i,customSlot:i,name:clean(next['custom_name_'+i]||url,70),url,type:'自定义',invalid});
  }
  mergeSites();if(!sites.length){monitorError='';finishedAt=0;}
}
const results=new Map();
let busy=false,inflight=null,monitorError='',finishedAt=0,startedAt=0,done=0;
const entry = s=>{
  if(!results.has(s.url)) results.set(s.url,{kind:'unknown',code:null,ms:null,checkedAt:0,lastSuccess:0,error:''});
  return results.get(s.url);
};
function state(s) {
  if(s.invalid) return {kind:'down',label:'待授权',error:s.invalid};
  const r=entry(s);
  if(!r.checkedAt) return {kind:'unknown',label:busy?'待检测':'未知',error:''};
  if(Date.now()-r.checkedAt>STALE) return {kind:'unknown',label:'结果过期',error:'超过150秒未获得新结果，请重测'};
  return {kind:r.kind,label:r.kind==='up'?'正常':'异常',error:r.error};
}
function summary() {
  const states=sites.map(s=>state(s));
  const up=states.filter(s=>s.kind==='up').length, down=states.filter(s=>s.kind==='down').length;
  const unknown=states.length-up-down;
  return {up,down,unknown,total:states.length,kind:down||monitorError?'down':unknown||!states.length?'unknown':'up'};
}
const message=e=>clean(e&&e.message||e||'请求失败');
async function probe(s) {
  if(s.invalid) {done++;$metrix.invalidate();return;}
  const r=entry(s),begin=Date.now();
  r.checking=true;$metrix.invalidate();
  let response;
  try {
    response=await fetch(s.url,{method:'GET',redirect:'follow',signal:AbortSignal.timeout(TIMEOUT)});
    const ms=Math.max(0,Date.now()-begin),code=response.status;
    try{await response.body?.cancel();}catch{}
    r.kind=code>=200&&code<300?'up':'down';r.code=code;r.ms=ms;r.checkedAt=Date.now();
    r.error=r.kind==='up'?'':code===401?'HTTP 401：需要认证':code===403?'HTTP 403：访问受限或被安全规则拦截':code===429?'HTTP 429：请求受到限流':'HTTP '+code+'：未返回成功响应';
    if(r.kind==='up')r.lastSuccess=r.checkedAt;
  } catch(e) {
    r.kind='down';r.code=null;r.ms=null;r.checkedAt=Date.now();
    const msg=message(e);
    r.error=/timeout|timed out|abort/i.test(msg)||Date.now()-begin>=TIMEOUT-150?'10秒内未完成响应，检测超时':'检测失败：'+msg;
  } finally {r.checking=false;done++;$metrix.invalidate();}
}
async function cycle() {
  try {
    let cursor=0;
    const targets=sites.slice();
    async function worker(){for(;;){const i=cursor++;if(i>=targets.length)return;await probe(targets[i]);}}
    await Promise.all(Array.from({length:Math.min(4,targets.length)},()=>worker()));
    finishedAt=Date.now();
    monitorError='';
  } catch(e){monitorError='巡检未完成：'+message(e);}
  finally {busy=false;inflight=null;$metrix.invalidate();}
}
async function launch() {
  if(busy||!sites.length)return;
  busy=true;done=0;startedAt=Date.now();monitorError='';$metrix.invalidate();
  // Defer I/O, but register its Promise synchronously before any await.
  // Capability support alone does not guarantee an active Worker callback.
  const task=new Promise(resolve=>setTimeout(resolve,0)).then(()=>cycle());
  inflight=task;
  try {
    if(typeof $metrix.waitUntil==='function') {
      try {
        $metrix.waitUntil(task);
        return;
      } catch {
        // Keep busy and await this same task if registration is unavailable.
      }
    }
    await task;
  } catch(e){busy=false;inflight=null;monitorError='无法启动巡检：'+message(e);$metrix.invalidate();}
}
const refresh=()=>launch();
const time=t=>{if(!t)return'尚未检测';const d=new Date(t);return [d.getHours(),d.getMinutes(),d.getSeconds()].map(n=>String(n).padStart(2,'0')).join(':');};
const open=s=>()=>{
  actionError='';actionMessage='';
  try{const u=new URL(s.url);if(u.protocol!=='https:'||u.username||u.password)throw new Error('仅允许打开不含账号密码的HTTPS网站');$metrix.openURL(u.href);actionMessage='已请求浏览器打开：'+clean(s.name||u.hostname,70);}
  catch(e){actionError='无法打开链接：'+message(e);}
  $metrix.invalidate();
};
function setDisplayLimit(value){const n=Number(value);if(!Number.isFinite(n))return;displayLimit=Math.max(0,Math.min(80,Math.trunc(n)));try{localStorage.setItem('display-limit-v1',String(displayLimit));}catch{};}
function toggleCustom(){showCustom=!showCustom;try{localStorage.setItem('custom-form-open-v1',showCustom?'1':'0');}catch{}}
async function saveOwnInputs(patch){
  if(configBusy)return false;
  configBusy=true;configError='';configMessage='正在保存配置…';$metrix.invalidate();
  try{
    if(!instanceId)throw new Error('当前实例标识不可用');
    let token='';try{token=$metrix.secret('management_token');}catch{}
    if(!token)throw new Error('本机API管理密钥尚未配置，不能自动授权新域名');
    const response=await fetch(API_BASE+'/v0/dashboards/'+encodeURIComponent(instanceId)+'/inputs',{method:'POST',headers:{'Authorization':'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({inputs:patch}),redirect:'error',signal:AbortSignal.timeout(10000)});
    const code=response.status;await response.text();
    if(code<200||code>=300)throw new Error(code===401?'本机API管理密钥已失效':'保存配置失败，HTTP '+code);
    configMessage='配置已保存，生效后自动更新检测结果。';return true;
  }catch(e){configMessage='';configError=message(e);return false;}
  finally{configBusy=false;$metrix.invalidate();}
}
async function addCustom(){
  if(configBusy||busy)return;
  configError='';configMessage='';
  try{
    let raw=formUrl.trim();if(!/^[a-z][a-z0-9+.-]*:/i.test(raw))raw='https://'+raw;
    const u=new URL(raw);u.hash='';
    if(u.protocol!=='https:'||u.username||u.password)throw new Error('请输入不含账号密码的HTTPS网址');
    if(sites.some(s=>s.url===u.href)&&!sites.some(s=>s.url===u.href&&s.invalid))throw new Error('此网址已在监控清单中，无需重复添加');
    let slot=0;for(let i=1;i<=CUSTOM_MAX;i++)if(!String(currentInputs['custom_url_'+i]||'').trim()){slot=i;break;}
    if(!slot)throw new Error('最多保存10个自定义网站，请先删除一个');
    const patch={};patch['custom_url_'+slot]=u.href;patch['custom_name_'+slot]=clean(formName.trim()||u.hostname,70);
    const submittedName=formName,submittedUrl=formUrl;
    if(await saveOwnInputs(patch)&&formName===submittedName&&formUrl===submittedUrl){formName='';formUrl='';}
  }catch(e){configError=message(e);$metrix.invalidate();}
}
async function removeCustom(slot){const patch={};patch['custom_url_'+slot]='';patch['custom_name_'+slot]='';await saveOwnInputs(patch);}
function customForm(){
  return h('Box',{key:'custom-form',padding:12,radius:10,background:'surface',border:[1,'border'],tw:'w-full'},
    h('Column',{gap:8,tw:'w-full min-w-0'},
      tx('自定义检测网站',{fontSize:13,fontWeight:600}),
      h('TextInput',{key:'custom-name',value:formName,placeholder:'网站名称（可选）',label:'自定义网站名称',onChange:v=>{formName=String(v||'');},tw:'w-full'}),
      h('TextInput',{key:'custom-url',value:formUrl,placeholder:'https://example.com/health',label:'自定义检测网址',onChange:v=>{formUrl=String(v||'');},onSubmit:v=>{if(configBusy||busy)return;formUrl=String(v??'');return addCustom();},tw:'w-full'}),
      h('Row',{gap:8,alignItems:'center'},h('Button',{key:'add-custom',text:configBusy?'正在保存…':'添加并检测',onClick:addCustom,disabled:configBusy||busy||!formUrl.trim()}),h('Spacer'),tx(customSites.length+'/10 自定义',{fontSize:11,color:'textMuted'})),
      tx('填写公开HTTPS网址。跨域跳转需把最终域名也加入授权。',{fontSize:10,color:'textMuted',wrap:true}),
      customSites.length?h('Column',{gap:6,tw:'w-full'},customSites.map(s=>h('Row',{key:'manage-'+s.customSlot,gap:6,alignItems:'center',tw:'w-full min-w-0'},
        tx(s.name,{fontSize:11,tw:'grow min-w-0 truncate',tooltip:s.url}),h('Button',{key:'remove-custom-'+s.customSlot,text:'删除',onClick:()=>removeCustom(s.customSlot),disabled:configBusy||busy,fontSize:11,label:'删除自定义网站 '+s.name})))):null));
}
const palette={up:'#22c55e',down:'#f87171',unknown:'#94a3b8'};
function trayIcon(kind){
  const color=palette[kind],bg=kind==='down'?'#08090c':kind==='up'?'#15803d':'#374151';
  const mark=kind==='up'?'<path d="m6.5 11 3 3 6-6" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>':kind==='down'?'<path d="M11 5.5v7" stroke="#f87171" stroke-width="2.4" stroke-linecap="round"/><circle cx="11" cy="16" r="1.3" fill="#f87171"/>':'<circle cx="7" cy="11" r="1" fill="#cbd5e1"/><circle cx="11" cy="11" r="1" fill="#cbd5e1"/><circle cx="15" cy="11" r="1" fill="#cbd5e1"/>';
  return 'data:image/svg+xml,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="22" height="22" viewBox="0 0 22 22"><circle cx="11" cy="11" r="9.5" fill="'+bg+'" stroke="'+color+'" stroke-width="1.5"/>'+mark+'</svg>');
}
function tray(){
  const s=summary();
  const detail=monitorError||sites.filter(x=>state(x).kind==='down').slice(0,3).map(x=>x.name+'：'+state(x).error).join('；');
  const pending=s.unknown?' · '+s.unknown+'待检测':'';
  const title=!s.total?'网站监控 · 待添加':s.kind==='up'?'正常 '+s.up+'/'+s.total:s.down?'异常 '+s.down+'/'+s.total:monitorError?'监控异常':busy?'检测中':'待检测';
  return {icon:trayIcon(s.kind),iconTemplate:false,title,tooltip:'网站状态监控\n'+(s.total?s.up+'/'+s.total+'正常 · '+s.down+'异常'+pending:'尚未添加网站，请在面板中添加')+'\n'+(busy?'正在巡检 '+done+'/'+s.total:'最近完成：'+time(finishedAt))+(detail?'\n'+detail:''),error:monitorError,menu:[{label:busy?'正在检测…':'立即检测全部',onClick:refresh,disabled:busy||!sites.length}]};
}
function siteCard(site){
  const a=state(site),r=entry(site),bad=a.kind==='down',color=palette[a.kind];
  const foreground=bad?'#f4f4f5':'text',muted=bad?'#c4c4cc':'textMuted';
  const status=bad?'红黑异常':a.kind==='up'?'绿色正常':a.label;
  let code=r.code===null?'无HTTP响应':'HTTP '+r.code;
  if(!r.checkedAt)code=site.invalid?'尚未授权':'等待首次响应';
  const detail=(site.type||'网站')+' · '+code+(r.ms!==null?' · '+r.ms+' ms':'');
  return h('Box',{key:site.url,padding:12,radius:10,background:bad?'#0b0b0d':'surface',border:[1,bad?'#7f1d1d':a.kind==='up'?'#1d6b42':'border'],label:site.name+'，'+status,tooltip:site.url,tw:'w-full'},
    h('Column',{gap:5,tw:'w-full min-w-0'},
      h('Row',{gap:8,alignItems:'center',tw:'w-full min-w-0'},
        h('Box',{width:8,height:8,radius:4,background:color,tw:'shrink-0'}),
        tx(site.name,{fontSize:13,fontWeight:600,color:foreground,tw:'min-w-0 shrink truncate'}),
        h('Spacer'),
        h('Box',{radius:6,paddingX:6,paddingY:2,background:bad?'#301016':a.kind==='up'?'#123622':'surfaceHover',tw:'shrink-0'},tx(a.label,{fontSize:11,fontWeight:600,color})),
        h('Button',{key:'open:'+site.url,text:'打开 ↗',fontSize:11,textColor:bad?'#fca5a5':'accent',background:bad?'#251014':'surfaceHover',onClick:open(site),label:'在浏览器打开 '+site.name,tooltip:site.url,tw:'shrink-0'})), 
      h('Row',{gap:6,tw:'w-full min-w-0'},tx(detail,{fontSize:11,color:muted,tw:'min-w-0 shrink truncate'}),h('Spacer'),tx(r.checking?'检测中…':time(r.checkedAt),{fontSize:11,color:muted,tw:'shrink-0',tooltip:'本机时间；最近一次检测'})),
      a.error?tx(a.error,{fontSize:11,color:bad?'#fca5a5':'textMuted',wrap:true}):null));
}
function panel(){
  const s=summary(),color=palette[s.kind];
  const rank={down:0,unknown:1,up:2};
  const sorted=sites.slice().sort((a,b)=>rank[state(a).kind]-rank[state(b).kind]);
  const visible=displayLimit>0?sorted.slice(0,displayLimit):sorted;
  const headline=!s.total?'尚未添加监控网站':s.kind==='up'?'所有网站运行正常':s.down?s.down+' 个网站检测异常':monitorError?'网站巡检异常':'正在确认网站状态';
  return h('Column',{preferredWidth:460,preferredHeight:640,safeArea:true,tw:'size-full min-w-0 min-h-0 text-text'},
    h('Column',{padding:14,gap:10,tw:'w-full'},
      h('Row',{gap:8,alignItems:'center',tw:'w-full'},tx('网站状态监控',{fontSize:15,fontWeight:700}),h('Spacer'),h('Button',{key:'toggle-custom',text:!sites.length?'添加网站':showCustom?'收起':'自定义',onClick:toggleCustom,label:'展开或收起自定义网站'}),h('Button',{text:busy?'检测中…':'立即检测',disabled:busy||!sites.length,onClick:refresh,label:'立即检测全部网站'})),
      h('Row',{gap:8,alignItems:'center'},h('Box',{width:10,height:10,radius:5,background:color}),tx(headline,{fontSize:14,fontWeight:600,color})),
      h('Row',{gap:8,tw:'w-full'},tx(s.total?s.up+'/'+s.total+' 正常':'0 个监控网站',{fontSize:12,color:s.total?'#22c55e':'textMuted'}),tx(s.down+' 异常',{fontSize:12,color:s.down?'#f87171':'textMuted'}),s.unknown?tx(s.unknown+' 待确认',{fontSize:12,color:'textMuted'}):null,h('Spacer'),tx(!s.total?'等待添加':busy?'巡检 '+done+'/'+s.total:'完成 '+time(finishedAt),{fontSize:11,color:'textMuted'})),
      h('Row',{gap:6,alignItems:'center',tw:'w-full'},tx('显示条数',{fontSize:11,color:'textMuted'}),h('NumberInput',{key:'display-limit',value:displayLimit,min:0,max:80,step:1,width:112,onChange:setDisplayLimit,label:'列表显示网站数量，零表示全部'}),tx('0 = 全部',{fontSize:10,color:'textMuted'}),h('Spacer'),tx('显示 '+visible.length+' / '+s.total,{fontSize:11,color:'textMuted'}))),
    h('Divider'),
    monitorError?h('Box',{padding:10,background:'#1f1013'},tx(monitorError,{fontSize:11,color:'#fca5a5',wrap:true})):null,
    h('Scroll',{tw:'grow min-h-0 w-full'},h('Column',{padding:12,gap:8,tw:'w-full min-w-0'},
      showCustom||!sites.length?customForm():null,
      configError||configMessage?h('Box',{key:'config-notice',padding:8,radius:6,background:configError?'#301016':'surface'},tx(configError||configMessage,{fontSize:11,color:configError?'#fca5a5':'textMuted',wrap:true})):null,
      actionError||actionMessage?h('Box',{key:'open-notice',padding:8,radius:6,background:actionError?'#301016':'surface'},tx(actionError||actionMessage,{fontSize:11,color:actionError?'#fca5a5':'textMuted',wrap:true})):null,
      visible.map(siteCard))),
    h('Divider'),
    h('Column',{padding:12,gap:4,tw:'w-full'},
      tx('每60秒巡检 · 单站超时10秒 · 耗时截至响应头',{fontSize:10,color:'textMuted',wrap:true}),
      tx('本机可访问性检测，不代表完整业务健康。点“打开”跳转。',{fontSize:10,color:'textMuted',wrap:true}),
      tx('只监控你手动添加的网站 · 隐藏项仍继续检测',{fontSize:10,color:'textMuted'})));
}
let activated=false;
export default {
  // Staging preflight stays unknown; only active Workers start live checks.
  // A normal start synchronizes inputs in scheduled(initial); reloads already
  // synchronized them during preflight before the lifecycle start event.
  async scheduled(env){syncEnv(env);if(env&&env.reason==='initial'&&!activated)return;await launch();},
  render(env){syncEnv(env);return {tray:tray(),panel:panel()};},
  async event(name,payload){
    if(name==='refresh-now')await launch();
    if(name==='open-panel')await $metrix.panel.open();
    if(name==='lifecycle'&&payload&&payload.type==='start'){
      activated=true;
      if(inputKey&&!busy&&Date.now()-finishedAt>30000)await launch();
    }
    if(name==='lifecycle'&&payload&&payload.type==='expand'&&!busy&&Date.now()-finishedAt>60000)await launch();
  },
};
