'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');
const box={URL,Date,Math,Set,Map,Number,String,Array,Object,encodeURIComponent};
vm.runInNewContext(fs.readFileSync(path.join(__dirname,'..','ui.js'),'utf8'),box);
function nodes(n){return n?[n,...(n.children||[]).flatMap(nodes)]:[];}
function render(patch){return box.renderUI({tab:2,auto:true,interval:60,...patch},{});}
function text(out,key){return nodes(out.panel).find(n=>n.key===key)?.props.text;}
const safe='部分安全凭据未能删除，请在看板设置中确认或重试退出。';
assert.equal(text(render({authError:safe}),'auth-error-copy'),safe);
assert.equal(text(render({authNotice:'验证码已请求，请在本机输入。'}),'auth-notice-copy'),'验证码已请求，请在本机输入。');
for(const value of ['https://example.invalid/private','MUSIC_U=fictional','Cookie: fictional','Bearer fictional','token: fictional','验证码 123456','13800000000']){
 const out=render({authError:value,authNotice:value});
 assert.ok(!JSON.stringify(out).includes(value),'unsafe value must not be reflected');
}
assert.ok(Array.from(text(render({authError:'长'.repeat(500)}),'auth-error-copy')).length<=240);
assert.equal(text(render({}),'app-title'),'网易云歌手动态');
const confirm=text(render({loggedIn:true,logoutConfirm:true}),'logout-confirmation-copy');
assert.ok(confirm.includes('追踪选择和缓存')&&confirm.includes('不会退出网易云'));
const diagnostic='阶段：提交验证码；返回码：502';
assert.equal(text(render({authError:'登录未完成。',authDiagnostic:diagnostic}),'auth-error-diagnostic'),diagnostic);
assert.equal(text(render({authError:'登录未完成。',authDiagnostic:'阶段：提交验证码；返回码：123456'}),'auth-error-diagnostic'),'认证阶段信息不可用。');
console.log('PASS safe local messages, diagnostics, unsafe response filtering, title and logout impact');
