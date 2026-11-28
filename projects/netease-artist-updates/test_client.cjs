'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const nodeCrypto = require('node:crypto');
const requests = [];
let replies = [];
let failFetch = null;
const fakeCrypto = {getRandomValues(a) { a.fill(0); return a; }};
const context = {
  crypto: fakeCrypto, TextEncoder, TextDecoder, URLSearchParams,
  AbortController, setTimeout, clearTimeout,
  fetch: async (url, init) => {
    if (failFetch) throw failFetch;
    requests.push({url, init});
    const next = replies.length ? replies.shift() : {code: 200};
    return {
      status: 200,
      headers: {getSetCookie: () => next.setCookies || []},
      text: async () => typeof next.body === 'string' ? next.body : JSON.stringify(next.body || {code: 200})
    };
  }
};
context.globalThis = context;
const bundle = '(function(){\n' + fs.readFileSync('./vendor/aes-js-3.1.2.js', 'utf8') + '\n}).call(globalThis);\n' + fs.readFileSync('./netease_client.js', 'utf8') + '\nglobalThis.NE_TEST = NE;';
vm.runInNewContext(bundle, context, {filename: 'netease_client.bundle.js'});
const NE = context.NE_TEST;
function unpad(a) { const n = a[a.length - 1]; assert.ok(n > 0 && n <= 16); return a.slice(0, -n); }
function decodeWeapi(form) {
  const preset = Buffer.from('0CoJUm6Qyw8W8jud');
  const iv = Buffer.from('0102030405060708');
  const k = Buffer.from('aaaaaaaaaaaaaaaa');
  const d2 = nodeCrypto.createDecipheriv('aes-128-cbc', k, iv);
  const innerB64 = Buffer.concat([d2.update(Buffer.from(form.params, 'base64')), d2.final()]).toString('utf8');
  const d1 = nodeCrypto.createDecipheriv('aes-128-cbc', preset, iv);
  const json = Buffer.concat([d1.update(Buffer.from(innerB64, 'base64')), d1.final()]).toString('utf8');
  return JSON.parse(json);
}
function expectPost(index, path) {
  const r = requests[index];
  assert.equal(r.url, 'https://music.163.com' + path);
  assert.equal(r.init.method, 'POST');
  assert.equal(r.init.redirect, 'error');
  assert.equal(r.init.headers.Referer, 'https://music.163.com/');
  assert.equal(r.init.headers.Cookie, undefined);
  return new URLSearchParams(r.init.body);
}
(async () => {
  // AES / RSA deterministic known-input tests: decrypt both AES layers and check textbook RSA.
  replies.push({body: {code: 200}});
  await NE.account('');
  const f = expectPost(0, '/weapi/w/nuser/account/get');
  const plain = decodeWeapi({params: f.get('params')});
  assert.deepEqual(plain, {e_r: false, csrf_token: ''});
  const N = BigInt('0xe0b509f6259df8642dbc35662901477df22677ec152b5ff68ace615bb7b725152b3ab17a876aea8a5aa76d2e417629ec4ee341f56135fccf695280104e0312ecbda92557c93870114af6c9d05c4f7f0c3685b7a46bee255932575cce10b424d813cfe4875d3e82047b97ddef52741d546b8e289dc6935b3ece0462db0a22b8e7');
  const expected = BigInt('0x' + Buffer.from('aaaaaaaaaaaaaaaa').reverse().toString('hex'));
  assert.equal(f.get('encSecKey'), (expected ** 65537n % N).toString(16).padStart(256, '0'));
  assert.equal(f.get('encSecKey').length, 256);

  // Required host endpoints, exact methods and parameters.
  replies.push({body: {code: 200, unikey: 'mock-key'}, setCookies: ['NMTID=n1; Path=/; Domain=music.163.com; Expires=Wed, 21 Oct 2037 07:28:00 GMT', 'ignored=x; Path=/']});
  const q = await NE.qrKey();
  assert.equal(requests[1].url, 'https://music.163.com/api/login/qrcode/unikey');
  assert.equal(new URLSearchParams(requests[1].init.body).get('type'), '3');
  assert.equal(q.cookie, 'NMTID=n1');
  replies.push({body: {code: 800, message: 'expired'}, setCookies: ['NMTID=; Max-Age=0; Path=/']});
  const qc = await NE.qrCheck('mock-key', q.cookie);
  assert.equal(requests[2].init.headers.Cookie, 'NMTID=n1');
  assert.equal(new URLSearchParams(requests[2].init.body).get('key'), 'mock-key');
  assert.equal(qc.data.code, 800);
  assert.equal(qc.cookie, '');

  replies.push({body: {code: 200, data: [{id: 42}]}});
  const followedResult = await NE.followed('MUSIC_U=m; __csrf=c; PATH=x', 100);
  assert.deepEqual(JSON.parse(JSON.stringify(followedResult.data.data)), [{id: 42}]);
  const fol = decodeWeapi(Object.fromEntries(new URLSearchParams(requests[3].init.body)));
  assert.equal(fol.limit, 100); assert.equal(fol.offset, 100); assert.equal(fol.total, true);
  assert.equal(fol.csrf_token, 'c'); assert.equal(fol.e_r, false);
  assert.equal(requests[3].init.headers.Cookie, 'MUSIC_U=m; __csrf=c');

  replies.push({body: {code: 200}});
  await NE.sendCaptcha('1234567890', '86');
  const sms = decodeWeapi(Object.fromEntries(new URLSearchParams(requests[4].init.body)));
  assert.equal(requests[4].url, 'https://music.163.com/weapi/sms/captcha/sent');
  assert.equal(sms.cellphone, '1234567890'); assert.equal(sms.ctcode, '86');
  assert.equal(sms.secrete, 'music_middleuser_pclogin');
  replies.push({body: {code: 200}});
  await NE.loginCaptcha('1234567890', '86', '123456');
  const login = decodeWeapi(Object.fromEntries(new URLSearchParams(requests[5].init.body)));
  assert.equal(requests[5].url, 'https://music.163.com/weapi/w/login/cellphone');
  assert.equal(login.captcha, '123456'); assert.equal(login.phone, '1234567890');
  assert.equal(login.countrycode, '86'); assert.equal(login.type, '1');

  replies.push({body: {code: 200, songs: []}}); await NE.artistSongs(6452);
  assert.equal(requests[6].url, 'https://music.163.com/api/v1/artist/songs?id=6452&private_cloud=true&work_type=1&order=time&offset=0&limit=30');
  replies.push({body: {code: 200, hotAlbums: []}}); await NE.artistAlbums(6452);
  assert.equal(requests[7].url, 'https://music.163.com/api/artist/albums/6452?limit=10&offset=0');
  replies.push({body: {code: 200, result: {artists: []}}}); await NE.searchArtists('test');
  assert.equal(requests[8].url, 'https://music.163.com/weapi/search/get');
  const search = decodeWeapi(Object.fromEntries(new URLSearchParams(requests[8].init.body)));
  assert.equal(search.type, 100); assert.equal(search.s, 'test');
  replies.push({body: {code: 200, songs: []}}); await NE.album(32311);
  assert.equal(requests[9].url, 'https://music.163.com/weapi/v1/album/32311');

  assert.equal(NE.cookieHeader('MUSIC_U=a; X=secret; __csrf=b; NMTID=n'), 'MUSIC_U=a; __csrf=b; NMTID=n');
  assert.equal(NE.mergeCookies('MUSIC_U=old; __csrf=x', ['MUSIC_U=new; Path=/; HttpOnly', 'MUSIC_A=a; Path=/; Domain=.music.163.com', 'MUSIC_U=; Max-Age=0']), 'MUSIC_A=a; __csrf=x');
  assert.equal(NE.mergeCookies('', 'MUSIC_U=u; Expires=Wed, 21 Oct 2037 07:28:00 GMT; Path=/, __csrf=c; Path=/'), 'MUSIC_U=u; __csrf=c');
  assert.throws(() => NE.artistSongs('https://evil.test'), /NETEASE_INVALID_INPUT/);
  assert.throws(() => NE.loginCaptcha('1234', '86', 'bad'), /NETEASE_INVALID_INPUT/);
  replies.push({body: {code: 301, message: 'not logged in'}});
  const business = await NE.account(''); assert.equal(business.data.code, 301);
  failFetch = new Error('phone=secret cookie=secret https://private.invalid');
  await assert.rejects(NE.account(''), (e) => e.message === 'NETEASE_NETWORK_ERROR' && !/secret|private/.test(e.message));
  failFetch = null;
  replies.push({body: 'not-json'});
  await assert.rejects(NE.account(''), (e) => e.message === 'NETEASE_INVALID_RESPONSE');
  const abort = new AbortController(); abort.abort();
  await assert.rejects(NE.account('', abort.signal), (e) => e.message === 'NETEASE_REQUEST_CANCELLED');
  assert.equal(NE.mergeCookies('MUSIC_U=x', 'MUSIC_U=y; Domain=evil.invalid'), 'MUSIC_U=x');
  assert.equal(NE.mergeCookies('MUSIC_U=x', 'MUSIC_U=gone; Expires=Wed, 21 Oct 2015 07:28:00 GMT'), '');
  assert.equal(NE.mergeCookies('', 'MUSIC_U=keep; Max-Age=30; Expires=Wed, 21 Oct 2015 07:28:00 GMT'), 'MUSIC_U=keep');
  assert.equal(NE.cookieHeader('MUSIC_U=x\r\nX-Injected:y; unknown=z'), '');
  for (const {url, init} of requests) {
    assert.ok(url.startsWith('https://music.163.com/'));
    assert.equal(init.headers['User-Agent'], undefined);
    assert.equal(init.headers['X-Requested-With'], undefined);
    assert.equal(init.redirect, 'error');
  }
  context.fetch = async () => ({headers: {get: () => 'MUSIC_U=u; Expires=Wed, 21 Oct 2037 07:28:00 GMT, __csrf=c; Path=/'}, text: async () => '{"code":200}'});
  assert.equal((await NE.qrKey()).cookie, 'MUSIC_U=u; __csrf=c');
  context.fetch = async (_, init) => new Promise((_, reject) => init.signal.addEventListener('abort', () => reject(new Error('secret abort reason'))));
  const pendingAbort = new AbortController();
  const pending = NE.account('', pendingAbort.signal); pendingAbort.abort('private reason');
  await assert.rejects(pending, (e) => e.message === 'NETEASE_REQUEST_CANCELLED');
  context.setTimeout = (fn, ms) => { assert.equal(ms, 8000); return setTimeout(fn, 1); };
  await assert.rejects(NE.account(''), (e) => e.message === 'NETEASE_REQUEST_TIMEOUT');
  console.log('ok - AES/RSA, cookies, routes, parameters, errors, cancellation, 8s timeout');
})().catch((e) => { console.error(e); process.exitCode = 1; });
