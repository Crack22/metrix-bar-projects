// 网易云歌手动态 — controller. AGPL-3.0-only.
// Authentication material is memory-only until explicitly committed to secrets.
const STORE_KEY = 'netease-artists-v1';
const SECRET_NAMES = ['musicSession', 'csrfSession', 'extraSession'];
const ALLOWED_COVERS = new Set(['p1.music.126.net','p2.music.126.net','p3.music.126.net','p4.music.126.net']);
const S = {
 tab:0, loggedIn:false, accountBusy:false, nickname:'', authError:'', authNotice:'', authStage:'', authCode:null,
 loginMode:'qr', qrState:'idle', qrSvg:'', smsBusy:false, smsWait:0,
 formKey:0, syncing:false, progress:'', lastSync:0, issue:'', auto:true, interval:60,
 artists:[], selected:[], draft:[], query:'', searchBusy:false, searchResults:[],
 followedMore:false, followingBusy:false, filter:'all', unreadOnly:false,
 releases:[], logoutConfirm:false, active:false, loaded:false,
 owner:'', baseline:{}, lastAttempt:0, failures:0
};
let sessionCookie='', tempCookie='', smsCookie='', smsPhone='', smsCountry='', qrKey='', phoneDraft='', codeDraft='', countryDraft='86';
let authEpoch=0, syncEpoch=0, searchEpoch=0, followEpoch=0, followOffset=0;
let qrTimer=null, smsTimer=null, syncTimer=null, startTimer=null;
let authAbort=null, syncAbort=null, searchAbort=null, restorePending=false;
let smsDeadline=0, qrDeadline=0, savingSession=false;

function redraw(){ try {$metrix.invalidate();} catch {} }
function later(fn, ms=0){
 try{return setTimeout(()=>{Promise.resolve().then(fn).catch(()=>{
  S.issue='操作未完成，请重试。';S.syncing=false;S.accountBusy=false;S.smsBusy=false;S.searchBusy=false;S.followingBusy=false;redraw();
 });},ms);}catch{
  S.issue='后台任务暂时无法启动，请重试或重新启用此看板。';
  S.syncing=false;S.progress='';S.accountBusy=false;S.smsBusy=false;S.searchBusy=false;S.followingBusy=false;
  if(qrKey||S.qrState==='loading'){cancelQR(false);S.qrState='error';S.authError='扫码任务未能启动，请重新生成二维码。';}
  redraw();return null;
 }
}
function plain(v,max=180){return String(v??'').replace(/[\u0000-\u001f\u007f]/g,' ').slice(0,max);}
function safeID(v){const id=String(v??'');return /^\d{1,20}$/.test(id)?id:'';}
function cover(v){try {const u=new URL(String(v));if(ALLOWED_COVERS.has(u.hostname)&&!u.username&&!u.password){u.protocol='https:';u.port='';u.search='param=120y120';return u.toString();}} catch{} return '';}
function ownerKey(v){let n=2166136261;for(const c of String(v))n=Math.imul(n^c.charCodeAt(0),16777619);return (n>>>0).toString(16);}
function artistValue(v,source='manual'){
 const id=safeID(v?.id); if(!id)return null;
 return {id,name:plain(v.name||'未知歌手',100),pic:cover(v.pic||v.picUrl||v.img1v1Url),source};
}
function unionArtists(items){const map=new Map();for(const v of items){if(!v?.id)continue;const old=map.get(v.id);map.set(v.id,{...old,...v,source:old?.source==='manual'?'manual':v.source});}return [...map.values()].slice(0,5000);}
function readState(){
 if(S.loaded)return; S.loaded=true;
 try{
  const value=JSON.parse(localStorage.getItem(STORE_KEY)||'null');
  if(!value||value.version!==1)return;
  S.auto=value.auto!==false;S.interval=validInterval(value.interval);
  S.owner=typeof value.owner==='string'?value.owner:'';
  S.artists=Array.isArray(value.artists)?value.artists.map(a=>artistValue(a,a.source==='followed'?'followed':'manual')).filter(Boolean):[];
  const known=new Set(S.artists.map(a=>a.id));
  S.selected=Array.isArray(value.selected)?[...new Set(value.selected.map(safeID).filter(id=>id&&known.has(id)))]:[];
  S.draft=S.selected.slice();S.lastSync=Number(value.lastSync)||0;
  S.releases=Array.isArray(value.releases)?value.releases.filter(r=>r&&safeID(r.id)&&(r.kind==='song'||r.kind==='album')).slice(0,600).map(r=>({key:r.kind+':'+safeID(r.id),kind:r.kind,id:safeID(r.id),name:plain(r.name),artists:plain(r.artists),artistIds:Array.isArray(r.artistIds)?r.artistIds.map(safeID).filter(Boolean):[],pic:cover(r.pic),date:Number(r.date)||0,unread:r.unread===true})):[];
  if(value.baseline&&typeof value.baseline==='object')for(const id of S.selected){const b=value.baseline[id];if(b&&Array.isArray(b.keys))S.baseline[id]={keys:b.keys.filter(k=>/^(song|album):\d{1,20}$/.test(k)).slice(-1000),ready:{song:b.ready?.song===true,album:b.ready?.album===true},retryAt:0,failures:0};}
 }catch{S.issue='本机缓存无法读取，已使用空白配置。';}
}
function persist(){
 try {
  const selected=new Set(S.selected);
  const artists=S.artists.filter(a=>a.source==='manual'||selected.has(a.id));
  const baseline={};for(const id of S.selected)if(S.baseline[id])baseline[id]={keys:S.baseline[id].keys.slice(-1000),ready:S.baseline[id].ready||{song:false,album:false}};
  localStorage.setItem(STORE_KEY,JSON.stringify({version:1,owner:S.owner,auto:S.auto,interval:S.interval,artists,selected:S.selected,releases:S.releases,lastSync:S.lastSync,baseline}));
 }catch{S.issue='本机缓存保存失败；当前数据仍保留在内存。';}
}
function validInterval(v){const n=Number(v);return Number.isFinite(n)?Math.max(60,Math.min(3600,Math.round(n))):60;}
function setSchedule(){try{$metrix.schedule(S.auto?S.interval*1000:86400000);}catch{}}
function draftForms(){phoneDraft='';codeDraft='';countryDraft='86';clearSmsChallenge();S.formKey++;}
function cancelQR(reset=true){
 authEpoch++;clearTimeout(qrTimer);qrTimer=null;authAbort?.abort();authAbort=null;
 qrKey='';tempCookie='';qrDeadline=0;S.qrSvg='';S.accountBusy=false;S.smsBusy=false;if(reset)S.qrState='idle';
}
function authMessage(code,kind='login'){
 if(code===301||code===302)return '登录已失效，请重新扫码登录。';
 if(code===400||code===501||code===502||code===509)return '手机号或验证码错误、已过期，请检查后重试。';
 if(code===405||code===406||code===407||code===415||code===429)return '操作过于频繁，请稍后重试或改用扫码登录。';
 if(code===460||code===461||code===8821||code===-462||code===-460)return '网易云要求额外安全验证，请在官方客户端处理后重试扫码。';
 return kind==='sms'?'验证码未能发送，可能需要安全验证，请稍后重试或使用扫码。':'登录未完成，请重新扫码或在官方客户端完成安全验证。';
}
const AUTH_STAGE_LABELS=Object.freeze({qrKey:'生成二维码',qrCheck:'扫码确认',smsSend:'发送验证码',smsLogin:'提交验证码',accountVerify:'验证登录会话',sessionSave:'保存登录会话',accountRestore:'恢复登录状态'});
function setAuthFailure(stage,code,message){
 const raw=code===null||code===undefined?'':String(code);
 S.authStage=Object.prototype.hasOwnProperty.call(AUTH_STAGE_LABELS,stage)?stage:'';
 S.authCode=/^-?\d{1,5}$/.test(raw)?Number(raw):null;
 S.authError=message;
}
function clearAuthDiagnostic(){S.authStage='';S.authCode=null;}
function authDiagnostic(){
 const label=AUTH_STAGE_LABELS[S.authStage];if(!label)return '';
 return '阶段：'+label+'；'+(S.authCode===null?'未收到数值返回码':'返回码：'+S.authCode);
}
function clearSmsChallenge(){smsCookie='';smsPhone='';smsCountry='';}
function minCookieParts(cookie){
 const parts=String(cookie).split(';').map(v=>v.trim()).filter(Boolean);
 return [parts.filter(v=>/^MUSIC_U=/.test(v)).join('; '),parts.filter(v=>/^__csrf=/.test(v)).join('; '),parts.filter(v=>!/^(__csrf|MUSIC_U)=/.test(v)).join('; ')];
}
async function commitSession(cookie,epoch){
 const pieces=minCookieParts(cookie), previous=minCookieParts(loadSession());
 if(!pieces[0])throw new Error('no-session');
 if(pieces.some(v=>new TextEncoder().encode(v).length>2560))throw new Error('session-too-large');
 if(savingSession)throw new Error('secure-storage-busy');
 savingSession=true;
 try{
  for(let i=0;i<SECRET_NAMES.length;i++){
   if(epoch!==authEpoch||!S.active)throw new Error('cancelled');
   if(pieces[i])await $metrix.setSecret(SECRET_NAMES[i],pieces[i]);
   else await $metrix.deleteSecret(SECRET_NAMES[i]);
  }
  if(epoch!==authEpoch||!S.active)throw new Error('cancelled');
 }catch{
  for(let i=0;i<SECRET_NAMES.length;i++)try{
   if(previous[i])await $metrix.setSecret(SECRET_NAMES[i],previous[i]);
   else await $metrix.deleteSecret(SECRET_NAMES[i]);
  }catch{}
  throw new Error('secure-storage-failed');
 }finally{savingSession=false;}
}
function loadSession(){return SECRET_NAMES.map(name=>{try{return $metrix.secret(name)||'';}catch{return '';}}).filter(Boolean).join('; ');}
function stopSync(){syncEpoch++;clearTimeout(syncTimer);syncTimer=null;syncAbort?.abort();syncAbort=null;S.syncing=false;S.progress='';}
function adoptAccount(data){
 const profile=data.profile||{};const account=data.account||{};
 const id=profile.userId||account.id;
 if(!id||!data.account)return false;
 const next=ownerKey(id);
 if(S.owner&&S.owner!==next){stopSync();S.artists=S.artists.filter(a=>a.source==='manual');S.selected=[];S.draft=[];S.releases=[];S.baseline={};S.lastSync=0;}
 S.owner=next;S.nickname=plain(profile.nickname||'网易云用户',80);S.loggedIn=true;S.authError='';clearAuthDiagnostic();S.qrSvg='';S.qrState='idle';persist();return true;
}
async function finishLogin(cookie,epoch){
 if(epoch!==authEpoch||!S.active)return;
 S.accountBusy=true;redraw();let responseCode=null,stage='accountVerify';
 try{
  const r=await NE.account(cookie);if(epoch!==authEpoch||!S.active)return;responseCode=r.data?.code;
  if(!r.data?.account||!safeID(r.data.profile?.userId||r.data.account?.id))throw new Error('not-authenticated');
  const merged=r.cookie||cookie;
  stage='sessionSave';await commitSession(merged,epoch);if(epoch!==authEpoch||!S.active)return;
  sessionCookie=merged;adoptAccount(r.data);draftForms();S.authNotice='登录成功，正在读取你关注的歌手。';S.tab=1;
  later(()=>loadFollowed(false));
 }catch(error){
  if(epoch===authEpoch){setAuthFailure(stage,responseCode,stage==='sessionSave'?'登录会话已验证，但未能安全保存，请检查看板安全存储后重试。':'登录会话未能验证，请检查网络或在官方客户端完成安全验证后重试。');S.qrState='error';}
 }finally{if(epoch===authEpoch){S.accountBusy=false;S.qrSvg='';redraw();}}
}

function qrImage(key){
 const qr=qrcode(0,'M');qr.addData('https://music.163.com/login?codekey='+encodeURIComponent(key),'Byte');qr.make();
 const n=qr.getModuleCount(),size=n+8;let path='';
 for(let y=0;y<n;y++)for(let x=0;x<n;x++)if(qr.isDark(y,x))path+='M'+(x+4)+' '+(y+4)+'h1v1h-1z';
 return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 '+size+' '+size+'"><rect width="'+size+'" height="'+size+'" fill="white"/><path d="'+path+'" fill="black"/></svg>';
}
async function startQR(){
 if(!S.active||S.accountBusy||S.smsBusy||S.loggedIn||savingSession)return;
 cancelQR();const epoch=authEpoch;S.loginMode='qr';S.qrState='loading';S.authError='';S.authNotice='';clearAuthDiagnostic();redraw();
 authAbort=new AbortController();let responseCode=null;
 try{
  const r=await NE.qrKey('',authAbort.signal);if(epoch!==authEpoch||!S.active)return;responseCode=r.data?.code;
  const key=r.data?.unikey||r.data?.data?.unikey;
  if(Number(responseCode)!==200||typeof key!=='string'||!key||key.length>1024)throw new Error('invalid-qr');
  qrKey=key;tempCookie=r.cookie||'';qrDeadline=Date.now()+180000;
  S.qrSvg=qrImage(key);S.qrState='waiting';redraw();
  qrTimer=later(()=>pollQR(epoch),2400);
 }catch{if(epoch===authEpoch){S.qrState='error';setAuthFailure('qrKey',responseCode,'二维码获取失败，请检查网络后重试。');redraw();}}
}
async function pollQR(epoch){
 qrTimer=null;if(epoch!==authEpoch||!S.active||S.tab!==2||S.loginMode!=='qr'||!qrKey)return;
 if(Date.now()>=qrDeadline){expireQR();return;}
 try{
  const r=await NE.qrCheck(qrKey,tempCookie,authAbort?.signal);if(epoch!==authEpoch||!S.active)return;
  tempCookie=r.cookie||tempCookie;const code=Number(r.data?.code);
  if(code===803){
   const cookie=tempCookie;qrKey='';S.qrSvg='';S.qrState='loading';S.authNotice='已确认，正在安全保存登录会话…';
   later(()=>finishLogin(cookie,epoch));redraw();return;
  }
  if(code===800){expireQR();return;}
  if(code===801||code===802){S.qrState=code===802?'confirm':'waiting';S.authError='';clearAuthDiagnostic();}
  else{S.qrState='error';S.qrSvg='';qrKey='';setAuthFailure('qrCheck',code,authMessage(code));redraw();return;}
 }catch{if(epoch!==authEpoch)return;setAuthFailure('qrCheck',null,'扫码状态暂时无法同步，正在重试…');}
 redraw();if(epoch===authEpoch&&qrKey)qrTimer=later(()=>pollQR(epoch),3000);
}
function expireQR(){cancelQR(false);S.qrState='expired';S.authError='二维码已过期，请点击重新生成。';redraw();}
function formCanSend(){return /^\d{1,4}$/.test(countryDraft)&&/^\d{6,16}$/.test(phoneDraft)&&!S.smsBusy&&!S.accountBusy&&!savingSession&&Date.now()>=smsDeadline;}
function formCanLogin(){return /^[0-9]{1,4}$/.test(countryDraft)&&/^[0-9]{6,16}$/.test(phoneDraft)&&/^[0-9]{4,8}$/.test(codeDraft)&&smsPhone===phoneDraft&&smsCountry===countryDraft&&!S.smsBusy&&!S.accountBusy&&!savingSession;}
function smsTick(){
 clearTimeout(smsTimer);smsTimer=null;S.smsWait=Math.max(0,Math.ceil((smsDeadline-Date.now())/1000));redraw();
 if(S.smsWait&&S.active&&S.tab===2&&S.loginMode==='sms')smsTimer=later(smsTick,1000);
}
async function sendSMS(){
 if(!S.active||S.loggedIn||!formCanSend())return;
 const epoch=authEpoch,phone=phoneDraft,country=countryDraft;clearSmsChallenge();
 S.smsBusy=true;S.authError='';S.authNotice='';clearAuthDiagnostic();smsDeadline=Date.now()+60000;smsTick();authAbort=new AbortController();
 try{
  const r=await NE.sendCaptcha(phone,country,'',authAbort.signal);
  if(epoch!==authEpoch||phone!==phoneDraft||country!==countryDraft||!S.active)return;
  const responseCode=r.data?.code;
  if(Number(responseCode)===200){smsCookie=typeof r.cookie==='string'?r.cookie:'';smsPhone=phone;smsCountry=country;S.authNotice='验证码已请求，请在本机输入。';}
  else setAuthFailure('smsSend',responseCode,authMessage(Number(responseCode),'sms'));
 }catch{if(epoch===authEpoch)setAuthFailure('smsSend',null,'发送结果无法确认，请稍后查看短信；不会自动重发。');}
 finally{if(epoch===authEpoch){S.smsBusy=false;redraw();}}
}
async function loginSMS(){
 if(!S.active||S.loggedIn||!formCanLogin())return;
 const epoch=authEpoch,phone=phoneDraft,country=countryDraft,code=codeDraft;
 const challengeCookie=smsCookie;
 S.smsBusy=true;S.authError='';S.authNotice='';clearAuthDiagnostic();authAbort=new AbortController();redraw();
 try{
  const r=await NE.loginCaptcha(phone,country,code,challengeCookie,authAbort.signal);
  if(epoch!==authEpoch||!S.active)return;
  const responseCode=r.data?.code;
  if(Number(responseCode)===200&&r.cookie){S.authNotice='正在验证并安全保存登录会话…';S.accountBusy=true;later(()=>finishLogin(r.cookie||challengeCookie,epoch));}
  else{if(typeof r.cookie==='string'&&r.cookie)smsCookie=r.cookie;setAuthFailure('smsLogin',responseCode,authMessage(Number(responseCode)));}
 }catch{if(epoch===authEpoch)setAuthFailure('smsLogin',null,'登录请求未完成，请稍后重试或使用扫码。');}
 finally{if(epoch===authEpoch){S.smsBusy=false;codeDraft='';redraw();}}
}
async function restoreAccount(){
 if(!S.active||restorePending||!sessionCookie)return;
 restorePending=true;S.accountBusy=true;redraw();
 const epoch=authEpoch,cookie=sessionCookie;
 try{
  const r=await NE.account(cookie);if(epoch!==authEpoch||!S.active)return;
  if(!adoptAccount(r.data)){S.loggedIn=false;S.authError='登录已失效，请重新扫码登录。';sessionCookie='';}
  else{sessionCookie=r.cookie||cookie;later(()=>loadFollowed(false));}
 }catch{if(epoch===authEpoch)S.authError='暂时无法验证登录状态，请检查网络后重新同步账号。';}
 finally{restorePending=false;if(epoch===authEpoch){S.accountBusy=false;redraw();}}
}
async function loadFollowed(more=false){
 if(!S.active||!S.loggedIn||S.followingBusy)return;
 const epoch=++followEpoch,auth=authEpoch;S.followingBusy=true;S.authError='';
 const offset=more?followOffset:0;redraw();
 try{
  const r=await NE.followed(sessionCookie,offset);if(epoch!==followEpoch||auth!==authEpoch||!S.active)return;
  if(Number(r.data?.code)===301){S.loggedIn=false;S.authError=authMessage(301);return;}
  if(Number(r.data?.code)!==200||!Array.isArray(r.data?.data))throw new Error('followed-failed');
  sessionCookie=r.cookie||sessionCookie;
  const items=r.data.data.map(a=>artistValue(a,'followed')).filter(Boolean);
  const old=more?S.artists:S.artists.filter(a=>a.source==='manual'||S.selected.includes(a.id)||S.draft.includes(a.id));
  S.artists=unionArtists([...old,...items]);followOffset=offset+r.data.data.length;
  S.followedMore=r.data.hasMore===true||r.data.more===true||(Number(r.data.count)>followOffset);
  S.authNotice=items.length?'已同步关注歌手；勾选后点击“保存并刷新”。':'暂无关注歌手，也可搜索其他歌手追踪。';
 }catch{if(epoch===followEpoch&&auth===authEpoch)S.authError='关注歌手同步失败，请稍后重试；原选择保持不变。';}
 finally{if(epoch===followEpoch){S.followingBusy=false;redraw();}}
}
async function searchArtists(){
 const query=S.query.trim();if(!S.active||!query||S.searchBusy)return;
 const epoch=++searchEpoch;S.searchBusy=true;S.authError='';searchAbort?.abort();searchAbort=new AbortController();redraw();
 try{
  const r=await NE.searchArtists(query,searchAbort.signal);if(epoch!==searchEpoch||!S.active)return;
  if(Number(r.data?.code)!==200||!Array.isArray(r.data?.result?.artists))throw new Error('search-failed');
  S.searchResults=r.data.result.artists.map(a=>artistValue(a,'manual')).filter(Boolean);
  if(!S.searchResults.length)S.authNotice='未找到匹配的歌手，请换个关键词。';
 }catch{if(epoch===searchEpoch)S.authError='歌手搜索失败，请检查网络或稍后重试。';}
 finally{if(epoch===searchEpoch){S.searchBusy=false;redraw();}}
}

function songRelease(v,artist,albumDates){
 const id=safeID(v?.id);if(!id)return null;const album=v.al||v.album||{};const ar=v.ar||v.artists||[];
 const ids=[...new Set([artist.id,...ar.map(a=>safeID(a.id)).filter(Boolean)])];
 return {key:'song:'+id,kind:'song',id,name:plain(v.name||'未知歌曲'),artists:plain(ar.map(a=>a.name).filter(Boolean).join(' / ')||artist.name),artistIds:ids,pic:cover(album.picUrl||album.pic),date:Number(v.publishTime||album.publishTime||albumDates[String(album.id)]||0),unread:false};
}
function albumRelease(v,artist){const id=safeID(v?.id);if(!id)return null;const ar=v.artists||[v.artist||artist];return {key:'album:'+id,kind:'album',id,name:plain(v.name||'未知专辑'),artists:plain(ar.map(a=>a.name).filter(Boolean).join(' / ')||artist.name),artistIds:[artist.id],pic:cover(v.picUrl),date:Number(v.publishTime)||0,unread:false};}
function acceptReleases(artist,kind,items){
 const b=S.baseline[artist.id]||(S.baseline[artist.id]={keys:[],ready:{song:false,album:false},retryAt:0,failures:0});
 if(!b.ready)b.ready={song:b.keys.length>0,album:b.keys.length>0};
 const seen=new Set(b.keys);const previous=new Map(S.releases.map(r=>[r.key,r]));
 for(const item of items){
  const old=previous.get(item.key);
  if(old){previous.set(item.key,{...item,artistIds:[...new Set([...old.artistIds,...item.artistIds])],unread:old.unread,date:item.date||old.date,pic:item.pic||old.pic});}
  else previous.set(item.key,{...item,unread:b.ready[kind]===true&&!seen.has(item.key)});
  seen.add(item.key);
 }
 b.keys=[...seen].slice(-1000);b.ready[kind]=true;
 const selected=new Set(S.selected);
 S.releases=[...previous.values()].filter(r=>r.artistIds.some(id=>selected.has(id))).sort((a,b)=>b.date-a.date||a.key.localeCompare(b.key)).slice(0,600);
}
function syncNow(force=true){
 if(!S.active||S.syncing)return;
 if(!S.selected.length){S.issue='';S.progress='';redraw();return;}
 if(!force&&!S.auto)return;
 const now=Date.now();
 const queue=S.selected.map(id=>S.artists.find(a=>a.id===id)).filter(a=>a&&(force||!S.baseline[a.id]?.retryAt||S.baseline[a.id].retryAt<=now));
 if(!queue.length)return;
 S.syncing=true;S.issue='';S.lastAttempt=now;const epoch=++syncEpoch;syncAbort=new AbortController();
 let completed=0,failures=0,successes=0;const total=queue.length;
 S.progress='正在检查 0 / '+total+' 位歌手';redraw();
 async function one(artist){
  const [songs,albums]=await Promise.all([
   NE.artistSongs(artist.id,syncAbort.signal).catch(()=>null),
   NE.artistAlbums(artist.id,syncAbort.signal).catch(()=>null)
  ]);
  if(epoch!==syncEpoch||!S.active)return;
  const songData=songs?.data,albumData=albums?.data;
  const songsOK=Number(songData?.code)===200&&Array.isArray(songData?.songs);
  const albumsOK=Number(albumData?.code)===200&&Array.isArray(albumData?.hotAlbums);
  const b=S.baseline[artist.id]||(S.baseline[artist.id]={keys:[],ready:{song:false,album:false},retryAt:0,failures:0});
  const dates={};if(albumsOK)for(const a of albumData.hotAlbums)dates[String(a.id)]=Number(a.publishTime)||0;
  if(songsOK)acceptReleases(artist,'song',songData.songs.map(s=>songRelease(s,artist,dates)).filter(Boolean));
  if(albumsOK)acceptReleases(artist,'album',albumData.hotAlbums.map(a=>albumRelease(a,artist)).filter(Boolean));
  if(songsOK||albumsOK)successes++;
  if(!songsOK||!albumsOK){failures++;b.failures=(b.failures||0)+1;b.retryAt=Date.now()+Math.min(3600000,60000*Math.pow(2,Math.min(6,b.failures)));}
  else{b.failures=0;b.retryAt=0;}
  completed++;S.progress='正在检查 '+completed+' / '+total+' 位歌手';redraw();
 }
 async function batch(){
  if(epoch!==syncEpoch||!S.active)return;
  const slice=queue.splice(0,2);
  try{await Promise.all(slice.map(one));}catch{failures+=slice.length;}
  if(epoch!==syncEpoch||!S.active)return;
  persist();
  if(queue.length){syncTimer=later(batch,100);return;}
  S.syncing=false;S.progress='';syncTimer=null;
  if(successes)S.lastSync=Date.now();
  S.issue=failures?(failures+' 位歌手有数据暂未同步，已保留缓存并自动退避；可手动重试。'):'';
  persist();redraw();
 }
 syncTimer=later(batch);
}
async function logout(){
 if(!S.active||S.accountBusy||savingSession)return;
 cancelQR();stopSync();searchEpoch++;followEpoch++;searchAbort?.abort();clearTimeout(smsTimer);smsTimer=null;
 S.accountBusy=true;redraw();
 let deleteFailures=0;
 for(const name of SECRET_NAMES)try{await $metrix.deleteSecret(name);}catch{deleteFailures++;}
 if(deleteFailures){S.authError='部分安全凭据未能删除，请在看板设置中确认或重试退出。';S.accountBusy=false;S.followingBusy=false;S.searchBusy=false;redraw();return;}
 sessionCookie='';draftForms();S.loggedIn=false;S.nickname='';S.owner='';S.artists=[];S.selected=[];S.draft=[];S.releases=[];S.baseline={};S.lastSync=0;
 S.followingBusy=false;S.searchBusy=false;S.searchResults=[];S.followedMore=false;followOffset=0;
 S.authNotice='已退出，本机追踪选择和缓存已清除。';S.authError='';S.issue='';S.logoutConfirm=false;S.accountBusy=false;S.tab=2;persist();redraw();
}
function selectTab(index){
 const n=Number(index);if(!Number.isInteger(n)||n<0||n>2)return;
 if(S.tab===2&&n!==2){cancelQR();draftForms();clearTimeout(smsTimer);smsTimer=null;S.smsBusy=false;if(!restorePending)S.accountBusy=false;}
 S.tab=n;if(n===2&&S.loginMode==='sms')smsTick();redraw();
}
function visibleArtists(){const q=S.query.trim().toLocaleLowerCase();return S.artists.filter(a=>!q||a.name.toLocaleLowerCase().includes(q));}
const A={
 tab:selectTab,
 loginMode(value){if(S.loggedIn||S.accountBusy||S.smsBusy||!['qr','sms'].includes(value))return;cancelQR();draftForms();S.loginMode=value;S.authError='';S.authNotice='';clearAuthDiagnostic();clearTimeout(smsTimer);smsTimer=null;if(value==='sms')smsTick();redraw();},
 startQR,cancelQR(){cancelQR();redraw();},
 country(value){const next=String(value).replace(/[^0-9]/g,'').slice(0,4);if(next!==countryDraft){clearSmsChallenge();codeDraft='';}countryDraft=next;redraw();},
 phone(value){const next=String(value).replace(/[\s()-]/g,'').slice(0,18);if(next!==phoneDraft){clearSmsChallenge();codeDraft='';}phoneDraft=next;redraw();},
 captcha(value){codeDraft=String(value).replace(/\s/g,'').slice(0,8);redraw();},
 sendSMS,loginSMS,
 logoutPrompt(){S.logoutConfirm=true;redraw();},logoutCancel(){S.logoutConfirm=false;redraw();},logout,
 refresh(){syncNow(true);},
 auto(value){S.auto=value===true;persist();setSchedule();redraw();},
 interval(value){S.interval=validInterval(value);persist();setSchedule();redraw();},
 query(value){S.query=plain(value,80);searchEpoch++;searchAbort?.abort();S.searchBusy=false;S.searchResults=[];redraw();},search:searchArtists,
 loadFollowed(){if(S.loggedIn)return loadFollowed(false);if(sessionCookie){later(restoreAccount);}else{S.tab=2;redraw();}},
 loadMore(){return loadFollowed(true);},
 toggleArtist(id,checked){if(!S.artists.some(a=>a.id===id))return;const set=new Set(S.draft);if(checked)set.add(id);else set.delete(id);S.draft=[...set];redraw();},
 selectVisible(){S.draft=[...new Set([...S.draft,...visibleArtists().map(a=>a.id)])];redraw();},
 clearSelection(){S.draft=[];redraw();},
 cancelSelection(){S.draft=S.selected.slice();redraw();},
 saveSelection(){
  stopSync();S.selected=[...new Set(S.draft)].filter(id=>S.artists.some(a=>a.id===id));
  const ids=new Set(S.selected);S.releases=S.releases.filter(r=>r.artistIds.some(id=>ids.has(id)));
  for(const id of Object.keys(S.baseline))if(!ids.has(id))delete S.baseline[id];
  persist();S.tab=0;syncNow(true);redraw();
 },
 addArtist(artist){const value=artistValue(artist,'manual');if(!value)return;S.artists=unionArtists([...S.artists,value]);S.draft=[...new Set([...S.draft,value.id])];S.authNotice='已加入待追踪选择，点击“保存并刷新”生效。';redraw();},
 filter(value){if(['all','song','album'].includes(value))S.filter=value;redraw();},
 unreadOnly(value){S.unreadOnly=value===true;redraw();},
 markAllRead(){S.releases.forEach(r=>r.unread=false);persist();redraw();},
 async openRelease(key){
  const r=S.releases.find(v=>v.key===key);if(!r||!safeID(r.id))return;
  try{await $metrix.openURL('https://music.163.com/#/'+(r.kind==='song'?'song':'album')+'?id='+r.id);r.unread=false;persist();}
  catch{S.issue='无法打开链接，请在网易云中搜索该作品。';}redraw();
 }
};
function viewModel(){
 const selected=new Set(S.selected);const releases=S.releases.filter(r=>r.artistIds.some(id=>selected.has(id)));
 return {...S,releases,unread:releases.filter(r=>r.unread).length,total:releases.length,
 authDiagnostic:authDiagnostic(),canSend:formCanSend(),canLogin:formCanLogin(),smsWait:Math.max(0,Math.ceil((smsDeadline-Date.now())/1000))};
}
function startLive(){
 if(S.active)return;S.active=true;readState();sessionCookie=loadSession();setSchedule();
 if(sessionCookie)startTimer=later(restoreAccount);
 if(S.selected.length)syncNow(false);
}
function stopLive(){S.active=false;cancelQR();stopSync();searchEpoch++;followEpoch++;searchAbort?.abort();clearTimeout(startTimer);clearTimeout(smsTimer);smsTimer=null;draftForms();S.smsBusy=false;S.followingBusy=false;S.searchBusy=false;}
export default {
 scheduled(env){
  readState();
  if(!S.active)return;
  if(env?.reason==='manual'){if(sessionCookie&&!S.loggedIn)later(restoreAccount);syncNow(true);}
  else if(S.auto&&(Date.now()-S.lastAttempt>=S.interval*1000))syncNow(false);
 },
 event(name,payload){
  if(name==='lifecycle'){
   if(payload?.type==='start')startLive();
   if(payload?.type==='stop')stopLive();
   if(payload?.type==='collapse'){cancelQR();draftForms();S.smsBusy=false;clearTimeout(smsTimer);smsTimer=null;}
  }
  if(name==='outputs'&&qrKey){try{if(!$metrix.outputs().panel)cancelQR();}catch{}}
  if(name==='system'&&payload?.type==='network.change'&&payload.online&&S.auto)syncNow(false);
 },
 render(){readState();return renderUI(viewModel(),A);}
};
