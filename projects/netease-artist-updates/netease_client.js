/* Netease direct client. Load vendor/aes-js-3.1.2.js before this file.
 * No Node, DOM, imports, remote proxies, logging, or embedded user credentials.
 * AES vendor: MIT, Richard Moore; preserve its accompanying license.
 */
const NE = (() => {
  'use strict';
  const ORIGIN = 'https://music.163.com';
  const COOKIE_NAMES = ['MUSIC_U', 'MUSIC_A', '__csrf', 'NMTID'];
  const ALLOWED = new Set(COOKIE_NAMES);
  const IV = new TextEncoder().encode('0102030405060708');
  const PRESET = new TextEncoder().encode('0CoJUm6Qyw8W8jud');
  const ALPHABET = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  const RSA_N = BigInt('0xe0b509f6259df8642dbc35662901477df22677ec152b5ff68ace615bb7b725152b3ab17a876aea8a5aa76d2e417629ec4ee341f56135fccf695280104e0312ecbda92557c93870114af6c9d05c4f7f0c3685b7a46bee255932575cce10b424d813cfe4875d3e82047b97ddef52741d546b8e289dc6935b3ece0462db0a22b8e7');
  const safeError = (code) => new Error(code);
  const inputError = () => safeError('NETEASE_INVALID_INPUT');
  const utf8 = (s) => new TextEncoder().encode(s);

  function cookiePair(text) {
    const pos = text.indexOf('=');
    if (pos < 1) return null;
    const name = text.slice(0, pos).trim();
    let value = text.slice(pos + 1).trim();
    if (!ALLOWED.has(name)) return null;
    if (value.startsWith('"') && value.endsWith('"')) value = value.slice(1, -1);
    // RFC6265 cookie-octet: no controls, spaces, quotes, commas, semicolons or backslashes.
    if (!/^[\x21\x23-\x2B\x2D-\x3A\x3C-\x5B\x5D-\x7E]*$/.test(value)) return null;
    return [name, value];
  }
  function cookieMap(cookie) {
    const out = Object.create(null);
    if (typeof cookie !== 'string') return out;
    for (const piece of cookie.split(';')) {
      const pair = cookiePair(piece);
      if (pair) out[pair[0]] = pair[1];
    }
    return out;
  }
  function serialize(map) {
    return COOKIE_NAMES.filter((name) => map[name]).map((name) => name + '=' + map[name]).join('; ');
  }
  function cookieHeader(cookie = '') { return serialize(cookieMap(cookie)); }
  function splitSetCookie(value) {
    if (Array.isArray(value)) return value.flatMap(splitSetCookie);
    if (typeof value !== 'string') return [];
    // A comma in Expires is not followed by cookie-name=. Handles merged fetch headers.
    return value.split(/,(?=\s*[!#$%&'*+\-.^_`|~0-9A-Za-z]+=)/).map((s) => s.trim()).filter(Boolean);
  }
  function mergeCookies(cookie = '', setCookie = []) {
    const map = cookieMap(cookie);
    for (const record of splitSetCookie(setCookie)) {
      const parts = record.split(';');
      const pair = cookiePair(parts.shift());
      if (!pair) continue;
      let maxAge = null, expires = null, domainOK = true;
      for (const raw of parts) {
        const pos = raw.indexOf('=');
        const name = (pos < 0 ? raw : raw.slice(0, pos)).trim().toLowerCase();
        const value = pos < 0 ? '' : raw.slice(pos + 1).trim();
        if (name === 'max-age' && /^-?\d+$/.test(value)) maxAge = Number(value);
        if (name === 'expires') {
          const time = Date.parse(value);
          if (Number.isFinite(time)) expires = time;
        }
        if (name === 'domain') domainOK = value.toLowerCase().replace(/^\./, '') === 'music.163.com';
      }
      if (!domainOK) continue;
      const remove = !pair[1] || (maxAge !== null ? maxAge <= 0 : expires !== null && expires <= Date.now());
      if (remove) delete map[pair[0]];
      else map[pair[0]] = pair[1];
    }
    return serialize(map);
  }
  function responseCookies(headers) {
    try {
      if (headers && typeof headers.getSetCookie === 'function') {
        const values = headers.getSetCookie();
        if (values && values.length) return values;
      }
      if (headers && typeof headers.getAll === 'function') {
        const values = headers.getAll('set-cookie');
        if (values && values.length) return values;
      }
      return headers && typeof headers.get === 'function' ? headers.get('set-cookie') || '' : '';
    } catch (_) { return ''; }
  }

  function base64(bytes) {
    const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
    let out = '';
    for (let i = 0; i < bytes.length; i += 3) {
      const a = bytes[i], b = bytes[i + 1], c = bytes[i + 2];
      const n = (a << 16) | ((b || 0) << 8) | (c || 0);
      out += chars[(n >>> 18) & 63] + chars[(n >>> 12) & 63] +
        (i + 1 < bytes.length ? chars[(n >>> 6) & 63] : '=') +
        (i + 2 < bytes.length ? chars[n & 63] : '=');
    }
    return out;
  }
  function aesCBC(bytes, key) {
    const size = 16 - bytes.length % 16;
    const padded = new Uint8Array(bytes.length + size);
    padded.set(bytes); padded.fill(size, bytes.length);
    return new aesjs.ModeOfOperation.cbc(key, IV).encrypt(padded);
  }
  function randomKey() {
    let key = '';
    const bytes = new Uint8Array(32);
    while (key.length < 16) {
      crypto.getRandomValues(bytes);
      for (const byte of bytes) {
        if (byte < 248) key += ALPHABET[byte % 62];
        if (key.length === 16) break;
      }
    }
    return key;
  }
  function rsaNone(secret) {
    let message = 0n;
    for (let i = secret.length - 1; i >= 0; i--) message = (message << 8n) | BigInt(secret.charCodeAt(i));
    let power = 65537n, result = 1n, base = message;
    while (power > 0n) {
      if (power & 1n) result = result * base % RSA_N;
      base = base * base % RSA_N; power >>= 1n;
    }
    return result.toString(16).padStart(256, '0');
  }
  function encrypt(data) {
    const key = randomKey();
    const inner = base64(aesCBC(utf8(JSON.stringify(data)), PRESET));
    return {params: base64(aesCBC(utf8(inner), utf8(key))), encSecKey: rsaNone(key)};
  }
  function idValue(value) {
    if (typeof value === 'number' && !Number.isSafeInteger(value)) throw inputError();
    const id = String(value == null ? '' : value).trim();
    if (!/^[1-9]\d{0,19}$/.test(id)) throw inputError();
    return id;
  }
  function phoneValues(phone, country) {
    const p = String(phone == null ? '' : phone).trim();
    const c = String(country == null || country === '' ? '86' : country).trim().replace(/^\+/, '');
    if (!/^\d{4,20}$/.test(p) || !/^[1-9]\d{0,3}$/.test(c)) throw inputError();
    return [p, c];
  }

  async function request(path, method, data, cookie = '', signal, encrypted = false) {
    let timeout = false, cancelled = false, timer, controller, cancel;
    try {
      if (signal && signal.aborted) throw safeError('NETEASE_REQUEST_CANCELLED');
      controller = new AbortController();
      cancel = () => { cancelled = true; controller.abort(); };
      if (signal) signal.addEventListener('abort', cancel, {once: true});
      timer = setTimeout(() => { timeout = true; controller.abort(); }, 8000);
      const normalized = cookieHeader(cookie);
      const headers = {'Referer': ORIGIN + '/'};
      if (normalized) headers.Cookie = normalized;
      const init = {method, headers, redirect: 'error', signal: controller.signal};
      if (method === 'POST') {
        headers['Content-Type'] = 'application/x-www-form-urlencoded';
        const body = encrypted ? encrypt({...data, e_r: false, csrf_token: cookieMap(normalized).__csrf || ''}) : data;
        init.body = new URLSearchParams(body).toString();
      }
      const response = await fetch(ORIGIN + path, init);
      const text = await response.text();
      if (timeout) throw safeError('NETEASE_REQUEST_TIMEOUT');
      if (cancelled || (signal && signal.aborted)) throw safeError('NETEASE_REQUEST_CANCELLED');
      let result;
      try { result = JSON.parse(text); } catch (_) { throw safeError('NETEASE_INVALID_RESPONSE'); }
      if (!result || typeof result !== 'object' || Array.isArray(result)) throw safeError('NETEASE_INVALID_RESPONSE');
      // Business codes (including 301, 400, 800, 801, 802, 803) belong to the controller.
      return {data: result, cookie: mergeCookies(normalized, responseCookies(response.headers))};
    } catch (error) {
      if (timeout) throw safeError('NETEASE_REQUEST_TIMEOUT');
      if (cancelled || (signal && signal.aborted)) throw safeError('NETEASE_REQUEST_CANCELLED');
      if (error && error.message === 'NETEASE_INVALID_RESPONSE') throw safeError('NETEASE_INVALID_RESPONSE');
      throw safeError('NETEASE_NETWORK_ERROR');
    } finally {
      if (timer !== undefined) clearTimeout(timer);
      if (signal && cancel && typeof signal.removeEventListener === 'function') signal.removeEventListener('abort', cancel);
    }
  }
  const weapi = (path, data, cookie, signal) => request('/weapi/' + path, 'POST', data, cookie, signal, true);
  const get = (path, params, signal) => request(path + '?' + new URLSearchParams(params).toString(), 'GET', null, '', signal);

  return Object.freeze({
    cookieHeader, mergeCookies,
    qrKey: (cookie = '', signal) => request('/api/login/qrcode/unikey', 'POST', {type: 3}, cookie, signal),
    qrCheck: (key, cookie = '', signal) => {
      if (typeof key !== 'string' || !key || key.length > 512 || /[\x00-\x20]/.test(key)) throw inputError();
      return request('/api/login/qrcode/client/login', 'POST', {key, type: 3}, cookie, signal);
    },
    account: (cookie, signal) => weapi('w/nuser/account/get', {}, cookie, signal),
    followed: (cookie, offset = 0, signal) => {
      if (!Number.isSafeInteger(offset) || offset < 0) throw inputError();
      return weapi('artist/sublist', {limit: 100, offset, total: true}, cookie, signal);
    },
    sendCaptcha: (phone, country, cookie = '', signal) => {
      const [cellphone, ctcode] = phoneValues(phone, country);
      return weapi('sms/captcha/sent', {ctcode, secrete: 'music_middleuser_pclogin', cellphone}, cookie, signal);
    },
    loginCaptcha: (phone, country, code, cookie = '', signal) => {
      const [p, c] = phoneValues(phone, country);
      const captcha = String(code == null ? '' : code).trim();
      if (!/^\d{4,8}$/.test(captcha)) throw inputError();
      return weapi('w/login/cellphone', {type: '1', https: 'true', phone: p, countrycode: c, captcha, remember: 'true', secureCaptcha: ''}, cookie, signal);
    },
    artistSongs: (id, signal) => get('/api/v1/artist/songs', {id: idValue(id), private_cloud: 'true', work_type: 1, order: 'time', offset: 0, limit: 30}, signal),
    artistAlbums: (id, signal) => get('/api/artist/albums/' + idValue(id), {limit: 10, offset: 0}, signal),
    searchArtists: (query, signal) => {
      if (typeof query !== 'string' || !query.trim() || query.length > 200) throw inputError();
      return weapi('search/get', {s: query.trim(), type: 100, limit: 30, offset: 0}, '', signal);
    },
    album: (id, signal) => weapi('v1/album/' + idValue(id), {}, '', signal)
  });
})();
