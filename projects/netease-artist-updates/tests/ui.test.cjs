'use strict';
const fs = require('fs');
const assert = require('assert/strict');
const vmModule = require('vm');
const path = require('node:path');
const root = path.resolve(__dirname, '..') + path.sep;
const source = fs.readFileSync(root + 'ui.js', 'utf8');
const types = fs.readFileSync(root + 'docs/runtime-types.d.ts', 'utf8');
let tests = 0, rendered = 0, nodesChecked = 0;
const report = [];
function test(name, fn) { fn(); tests++; report.push('PASS ' + name); }
const context = vmModule.createContext({URL, console: {log() {throw Error('logging forbidden');}},
  fetch() {throw Error('fetch forbidden');}, setTimeout() {throw Error('timers forbidden');},
  setInterval() {throw Error('timers forbidden');}, $metrix: new Proxy({}, {get() {throw Error('host forbidden');}}),
  localStorage: new Proxy({}, {get() {throw Error('storage forbidden');}})});
vmModule.runInContext(source, context, {timeout: 1000});
const render = context.renderUI;
const base = {
  tab: 0, loggedIn: false, accountBusy: false, nickname: '', authError: '', authNotice: '',
  loginMode: 'qr', qrState: 'idle', qrSvg: '', smsBusy: false, smsWait: 0,
  canSend: false, canLogin: false, formKey: 0, syncing: false, progress: '', lastSync: 0,
  issue: '', auto: true, interval: 60, artists: [], selected: [], draft: [], query: '',
  searchBusy: false, searchResults: [], followedMore: false, followingBusy: false,
  filter: 'all', unreadOnly: false, releases: [], unread: 0, total: 0, logoutConfirm: false
};
function freeze(x) { if (x && typeof x === 'object') {Object.values(x).forEach(freeze);Object.freeze(x);} return x; }
const calls = [];
const actions = new Proxy({}, {get(_, name) {return (...args) => {calls.push([name, ...args]);};}});
function tree(patch) {
  const model = freeze(Object.assign({}, base, patch));
  const out = render(model, actions);
  rendered++;
  validate(out);
  return out;
}
function flatten(node) { return !node || typeof node !== 'object' ? [] : [node, ...node.children.flatMap(flatten)]; }
const key = (out, name) => flatten(out.panel).find(n => n.key === name);
const get = (out, name) => {const n=key(out,name);assert(n, 'missing key '+name);return n;};
const keys = out => flatten(out.panel).map(n => n.key);
const plain = out => JSON.stringify(out);
const baseBlock = types.split('interface BaseProps {')[1].split('\ntype Direction')[0];
const specialBlock = types.split('interface SpecialProps {')[1].split('\ntype StateProps')[0];
const baseProps = new Set([...baseBlock.matchAll(/"([A-Za-z][A-Za-z0-9]*)"\?:/g)].map(m=>m[1]));
const specialProps = new Set([...specialBlock.matchAll(/\b([A-Za-z][A-Za-z0-9]*)\?\s*:/g)].map(m=>m[1]));
const components = new Map();
for (const m of types.matchAll(/^ "([A-Za-z]+)": Omit<[^\n]+> & \{([\s\S]*?)^ \};/gm)) {
  components.set(m[1], new Set([...baseProps, ...specialProps, ...[...m[2].matchAll(/"([A-Za-z][A-Za-z0-9]*)"\?:/g)].map(p=>p[1])]));
}
assert(components.has('Tabs') && components.has('Loading') && components.has('TextInput'));
function validate(out) {
  assert.deepEqual(Object.keys(out).sort(), ['panel','tray']);
  assert.equal(out.panel.props.preferredWidth, 420);
  assert.equal(out.panel.props.preferredHeight, 600);
  const seen = new Set();
  for (const n of flatten(out.panel)) {
    assert(components.has(n.type), 'unknown component '+n.type);
    assert.equal(typeof n.key, 'string');assert(!seen.has(n.key),'duplicate key '+n.key);seen.add(n.key);
    for (const [p,v] of Object.entries(n.props)) {
      assert(components.get(n.type).has(p), n.type+'.'+p+' not in runtime types');
      if (/^on[A-Z]/.test(p)) assert.equal(typeof v, 'function',p);
      if (typeof v === 'number') assert(Number.isFinite(v),p+' finite');
      if (p==='size' && n.type!=='Loading') assert(Array.isArray(v),'invalid size');
    }
    assert(!['QRCode','ScrollView','Card'].includes(n.type));
    if (n.type==='Image' && n.props.src) {
      const u=new URL(n.props.src);assert.equal(u.protocol,'https:');assert(/^p[1-4]\.music\.126\.net$/.test(u.hostname));
      assert(!u.username&&!u.password&&!u.port);assert(!n.props.tooltip);
    }
    nodesChecked++;
  }
}
const a = {id:'1',name:'甲歌手',pic:'https://p1.music.126.net/public/a.jpg',source:'followed'};
const b = {id:'2',name:'乙歌手',pic:'',source:'manual'};
const c = {id:'3',name:'丙歌手',pic:'https://bad.example/c.jpg',source:'manual'};
const releases = [
  {key:'song:11',kind:'song',id:'11',name:'新单曲',artists:'甲歌手',artistIds:['1'],pic:a.pic,date:1760000000000,unread:true},
  {key:'album:12',kind:'album',id:'12',name:'新专辑',artists:'乙歌手',artistIds:['2'],pic:'http://p4.music.126.net/public/b.jpg?MUSIC_U=bad',date:1770000000000,unread:false}
];
const qr = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 21 21"><path fill="#000" d="M0 0h7v7H0z"/></svg>';
test('global function; no import/export or effects during render', () => {
  assert.equal(typeof render,'function');assert(!/^\s*(import|export)\b/m.test(source));
  calls.length=0;tree({});tree({tab:2});tree({tab:2,loginMode:'sms'});assert.equal(calls.length,0);
});
test('zero artists has explicit artist and account entry actions', () => {
  const t=tree({});get(t,'release-no-selection-action').props.onClick();assert.deepEqual(calls.pop(),['tab',1]);
  get(t,'empty-account').props.onClick();assert.deepEqual(calls.pop(),['tab',2]);
  assert.equal(get(t,'refresh').props.disabled,true);
});
test('tabs index and action contract', () => {
  const n=get(tree({}),'tabs');n.props.onChange(2);assert.deepEqual(calls.pop(),['tab',2]);
  const before=calls.length;n.props.onChange('2');assert.equal(calls.length,before);
});
test('local artist filter preserves hidden selections and draft', () => {
  const t=tree({tab:1,artists:[a,b],selected:['1','2'],draft:['1','2'],query:'甲'});
  assert(key(t,'artist-check-1'));assert(!key(t,'artist-check-2'));assert(get(t,'artist-selection-count').props.text.includes('2'));
  get(t,'artist-check-1').props.onChange(false);assert.deepEqual(calls.pop(),['toggleArtist','1',false]);
  get(t,'artist-query').props.onChange('乙');assert.deepEqual(calls.pop(),['query','乙']);
});
test('manual search is explicitly initiated and works logged out', () => {
  calls.length=0;const t=tree({tab:1,query:'丙',searchResults:[c]});assert.equal(calls.length,0);
  get(t,'artist-search').props.onClick();assert.deepEqual(calls.pop(),['search']);
  get(t,'result-add-3').props.onClick();const call=calls.pop();assert.equal(call[0],'addArtist');assert.equal(call[1].id,'3');
  assert.equal(get(t,'account-load').props.disabled,true);
});
test('save/cancel and duplicate results guards', () => {
  const t=tree({tab:1,artists:[a,b,a],selected:['1'],draft:['2'],searchResults:[a,a]});
  get(t,'artist-save').props.onClick();assert.deepEqual(calls.pop(),['saveSelection']);
  get(t,'artist-cancel').props.onClick();assert.deepEqual(calls.pop(),['cancelSelection']);
  assert.equal(get(t,'result-add-1').props.disabled,true);
  assert.equal(get(tree({tab:1,artists:[a],selected:['1'],draft:['1']}),'artist-save').props.disabled,true);
});
test('followed import available in both signed-in pages', () => {
  for (const tab of [1,2]) {
    const n=get(tree({tab,loggedIn:true}),'account-load');assert.equal(n.props.disabled,false);
    n.props.onClick();assert.deepEqual(calls.pop(),['loadFollowed']);
  }
});
test('filter/unread state values and original release open key', () => {
  const model={releases,selected:['1','2'],draft:['1','2'],unread:1,total:2};
  const t=tree(model);assert(key(t,'release:album:12'));assert(key(t,'release:song:11'));
  assert(keys(t).indexOf('release:album:12')<keys(t).indexOf('release:song:11'));
  get(t,'release-open-song:11').props.onClick();assert.deepEqual(calls.pop(),['openRelease','song:11']);
  get(t,'filter').props.onChange('song');assert.deepEqual(calls.pop(),['filter','song']);
  get(t,'unread-only').props.onChange(true);assert.deepEqual(calls.pop(),['unreadOnly',true]);
  assert(!key(tree({...model,filter:'song'}),'release:album:12'));
  assert(!key(tree({...model,unreadOnly:true}),'release:album:12'));
});
test('CDN whitelist; HTTP upgrade; URL query stripping; no URL tooltip', () => {
  const t=tree({releases,selected:['1','2']});
  const image=get(t,'cover-album:12');assert(image.props.src.startsWith('https://p4.music.126.net/'));
  assert(!plain(t).includes('MUSIC_U=bad'));
  for(const url of ['https://p5.music.126.net/a.jpg','https://evil.example/a.jpg','https://u:p@p1.music.126.net/a.jpg','https://p1.music.126.net:8443/a.jpg','data:image/png;base64,AA==']) {
    const v=tree({releases:[{...releases[0],pic:url}]});assert.equal(get(v,'cover-song:11').type,'Box');
  }
});
test('QR idle does not start authentication; waiting uses only SVG', () => {
  calls.length=0;const idle=tree({tab:2});assert.equal(calls.length,0);assert(!key(idle,'qr-image'));
  get(idle,'start-qr').props.onClick();assert.deepEqual(calls.pop(),['startQR']);
  const waiting=tree({tab:2,qrState:'waiting',qrSvg:qr});const image=get(waiting,'qr-image');
  assert.equal(image.props.svg,qr);assert.equal(image.props.width,216);assert.equal(image.props.height,216);
  assert.equal(image.props.background,'#ffffff');assert(!image.props.src&&!image.props.tooltip);
  get(waiting,'cancel-qr').props.onClick();assert.deepEqual(calls.pop(),['cancelQR']);
  for(const qrState of ['idle','loading','expired','error']) assert(!key(tree({tab:2,qrState,qrSvg:qr}),'qr-image'));
});
test('SMS strings, masking and formKey remount; no sensitive echo', () => {
  const hidden='13912345678', code='001234';
  const t=tree({tab:2,loginMode:'sms',formKey:9,phone:hidden,captcha:code,cookie:'sentinel-cookie',canSend:true,canLogin:true});
  const phone=get(t,'phone-input-9'), captcha=get(t,'captcha-input-9');
  assert.equal(phone.type,'TextInput');assert.equal(phone.props.value,'');assert.equal(captcha.props.value,'');
  assert.equal(captcha.props.password,true);assert.equal(get(t,'country-input-9').props.value,'86');
  assert(!plain(t).includes(hidden)&&!plain(t).includes(code)&&!plain(t).includes('sentinel-cookie'));
  phone.props.onChange(hidden);assert.deepEqual(calls.pop(),['phone',hidden]);
  captcha.props.onChange(code);assert.deepEqual(calls.pop(),['captcha',code]);
  get(t,'send-sms').props.onClick();assert.deepEqual(calls.pop(),['sendSMS']);
  get(t,'login-sms').props.onClick();assert.deepEqual(calls.pop(),['loginSMS']);
  const next=tree({tab:2,loginMode:'sms',formKey:10});assert(!key(next,'phone-input-9'));get(next,'phone-input-10');
});
test('busy/disabled controls stay visible and suppress click actions', () => {
  const t=tree({tab:2,loginMode:'sms',smsBusy:true,smsWait:42,canSend:true,canLogin:true});
  for(const k of ['send-sms','login-sms']) {
    const n=get(t,k);assert.equal(n.props.disabled,true);const before=calls.length;n.props.onClick();assert.equal(calls.length,before);
  }
  assert(get(t,'send-sms').props.text.includes('42'));
  const running=tree({selected:['1'],syncing:true});assert.equal(get(running,'refresh').props.disabled,true);
});
test('raw errors/notices and unsafe progress never enter output', () => {
  const token='MUSIC_U=secret12345678901234567890';
  const t=tree({tab:2,authError:token,authNotice:'https://private.invalid/'+token,issue:token,phone:token});
  assert(!plain(t).includes(token)&&!plain(t).includes('private.invalid'));
  assert(!plain(tree({syncing:true,progress:'13912345678'})).includes('13912345678'));
});
test('refresh interval seconds; all settings callbacks; logout confirm', () => {
  const t=tree({tab:2,loggedIn:true,logoutConfirm:true});const n=get(t,'interval');assert.equal(n.props.value,60);
  n.props.onChange(300);assert.deepEqual(calls.pop(),['interval',300]);
  get(t,'auto').props.onChange(false);assert.deepEqual(calls.pop(),['auto',false]);
  get(t,'logout-confirm').props.onClick();assert.deepEqual(calls.pop(),['logout']);
  get(t,'logout-cancel').props.onClick();assert.deepEqual(calls.pop(),['logoutCancel']);
  assert.equal(get(tree({tab:2,auto:false}),'interval').props.disabled,true);
});
test('1000+ artists capped at 200 without reducing selection count', () => {
  const many=Array.from({length:1400},(_,i)=>({id:String(i),name:'歌手'+i,pic:a.pic,source:'followed'}));
  const t=tree({tab:1,artists:many,selected:many.map(x=>x.id),draft:many.map(x=>x.id)});
  assert.equal(flatten(t.panel).filter(n=>n.type==='Checkbox').length,200);
  assert(get(t,'artist-selection-count').props.text.includes('1400'));get(t,'artist-display-limit');
  assert.equal(get(t,'artist-select-visible').props.text,'全选搜索匹配');assert(Buffer.byteLength(plain(t))<2*1024*1024);
});
test('600 releases capped at 80 after filters, no data mutation', () => {
  const many=Array.from({length:600},(_,i)=>({...releases[i%2],key:'r'+i,id:String(i),date:1760000000000+i}));
  const t=tree({releases:many,selected:['1','2'],unread:300,total:600});
  assert.equal(keys(t).filter(k=>k.startsWith('release:')).length,80);get(t,'release-display-limit');
  assert(Buffer.byteLength(plain(t))<2*1024*1024);assert.equal(many[0].key,'r0');
});
test('state matrix: native props/unique keys, no effects or unsupported surfaces', () => {
  const before=calls.length;
  for(const tab of [0,1,2]) for(const loggedIn of [false,true]) for(const syncing of [false,true]) {
    for(const loginMode of ['qr','sms']) for(const qrState of ['idle','loading','waiting','confirm','expired','error']) {
      tree({tab,loggedIn,syncing,loginMode,qrState,qrSvg:qr,artists:[a,b],selected:['1'],draft:['1','2'],
        searchResults:[c],query:'甲',followedMore:true,releases,unread:1,logoutConfirm:true,lastSync:1760000000000});
    }
  }
  assert.equal(calls.length,before);
});
report.push(`RESULT ${tests} tests passed; ${rendered} trees; ${nodesChecked} native nodes checked against runtime-types.d.ts.`);
console.log(report.join('\n'));
fs.writeFileSync(root+'tests/ui-test-results.txt',report.join('\n')+'\n');
