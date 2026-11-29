// Original native Glosbe translator wrapper. SPDX-License-Identifier: MIT
function createTranslatorController(deps) {
  const supported = new Set(deps.languages.map(x => x.value));
  const debounceMs = deps.debounceMs ?? 850;
  const timeoutMs = deps.timeoutMs ?? 11000;
  const key = 'glosbe-translator.preferences.v1';
  const s = {source:'zh', target:'en', text:'', translation:'', status:'idle', error:'', notice:'', composing:false, active:false};
  let revision = 0, running = null, wake = null, request = null;
  try {
    const p = JSON.parse(deps.storage.getItem(key) || '{}');
    if (supported.has(p.source)) s.source = p.source;
    if (supported.has(p.target)) s.target = p.target;
  } catch {}
  function paint() { if (s.active) deps.invalidate(); }
  function saveLanguages() {
    try { deps.storage.setItem(key, JSON.stringify({source:s.source, target:s.target})); }
    catch { s.notice = '语言偏好未能保存；不影响本次翻译。'; }
  }
  function cancel() {
    revision++;
    if (wake) wake();
    if (request) request.abort();
  }
  function pause(ms) {
    return new Promise(resolve => {
      const timer = deps.setTimeout(() => { if (wake === release) wake = null; resolve(true); }, ms);
      const release = () => { deps.clearTimeout(timer); if (wake === release) wake = null; resolve(false); };
      wake = release;
    });
  }
  function eligible() {
    if (!s.active || s.composing) return false;
    if (!s.text.trim()) { s.status='idle'; return false; }
    if (Array.from(s.text).length > 5000) {
      s.status='error'; s.error='单次最多 5000 个字符，请缩短文本后再试。'; return false;
    }
    return true;
  }
  async function pump() {
    await pause(0); // Register background work synchronously before any network I/O.
    while (eligible()) {
      const rev = revision;
      s.status='waiting'; paint();
      if (!await pause(debounceMs) || rev !== revision) continue;
      if (!eligible()) break;
      const text = s.text, source = s.source, target = s.target;
      if (source === target) {
        s.translation=text; s.status='identity'; s.error=''; paint(); return;
      }
      const controller = new AbortController(); request=controller;
      let timedOut=false;
      const timer=deps.setTimeout(() => {timedOut=true; controller.abort();}, timeoutMs);
      s.status='loading'; s.error=''; paint();
      try {
        const url='https://translator-api.glosbe.com/translateByLangDetect?sourceLang='+encodeURIComponent(source)+'&targetLang='+encodeURIComponent(target);
        const response=await deps.fetch(url, {method:'POST', redirect:'error', headers:{Accept:'application/json','Content-Type':'text/plain;charset=UTF-8'}, body:text, signal:controller.signal});
        const body=await response.text();
        if (rev !== revision || !s.active || s.composing) continue;
        if (!response.ok) {
          const error=new Error('HTTP'); error.status=response.status; throw error;
        }
        if (body.length > 262144) throw new Error('BAD_RESPONSE');
        let value; try { value=JSON.parse(body); } catch { throw new Error('BAD_RESPONSE'); }
        if (!value || typeof value.translation !== 'string' || !value.translation.trim() ||
            (typeof value.input === 'string' && value.input !== text)) throw new Error('BAD_RESPONSE');
        s.translation=value.translation.trim(); s.status='done'; s.error=''; paint(); return;
      } catch (error) {
        if (rev !== revision || !s.active || s.composing) continue;
        s.translation=''; s.status='error';
        s.error=timedOut ? '翻译超时，请检查网络后点击“重译”。' :
          error?.status===429 ? 'Glosbe 请求限流，请稍后再试。' :
          error?.status===401 || error?.status===403 ? 'Glosbe 暂时拒绝访问；不会绕过登录或验证。' :
          error?.status ? 'Glosbe 请求失败（HTTP '+error.status+'），请稍后重试。' :
          error?.message==='BAD_RESPONSE' ? 'Glosbe 返回了无法识别的译文，请稍后重试。' :
          '暂时无法连接 Glosbe，请检查网络后重试。';
        paint(); return;
      } finally {
        deps.clearTimeout(timer);
        if (request === controller) request=null;
      }
    }
    paint();
  }
  function ensurePump(foreground=false) {
    if (running) return foreground ? running : undefined;
    if (!eligible()) { paint(); return; }
    let settle;
    const task=new Promise(resolve => {settle=resolve;});
    running=task;
    void pump().catch(() => {
      if (s.active) {s.status='error'; s.error='翻译任务未能完成，请点击“重译”。'; s.translation='';}
    }).finally(() => {if (running===task) running=null; settle(); paint();});
    try {
      if (typeof deps.waitUntil !== 'function') throw new Error('UNAVAILABLE');
      deps.waitUntil(task); // Never await a capability probe before registration.
      return foreground ? task : undefined;
    } catch {
      return task; // Same task, never a second request or prematurely released gate.
    }
  }
  function changed(foreground=false) {
    cancel(); s.translation=''; s.error=''; s.notice='';
    s.status=s.composing?'composing':s.text.trim()?'waiting':'idle';
    paint(); return ensurePump(foreground);
  }
  return {
    state:s,
    start() {s.active=true; paint();},
    stop() {s.active=false; cancel(); s.text=''; s.translation=''; s.status='idle'; s.error=''; s.notice=''; s.composing=false;},
    input(value) {if (!s.active || typeof value!=='string' || value===s.text) return; s.text=value; return changed();},
    composition(value) {if (!s.active || typeof value!=='boolean' || value===s.composing) return; s.composing=value; return changed();},
    language(which,value) {if (!s.active || !['source','target'].includes(which) || !supported.has(value) || value===s[which]) return; s[which]=value; const task=changed(); saveLanguages(); paint(); return task;},
    swap() {if (!s.active) return; [s.source,s.target]=[s.target,s.source]; const task=changed(); saveLanguages(); paint(); return task;},
    clear() {if (!s.active) return; s.text=''; return changed();},
    retry() {if (!s.active || s.composing) return; return changed(true);},
    async flush() {if (running) await running;},
    notice(value) {s.notice=value; paint();},
    count() {return Array.from(s.text).length;},
    ready() {return !!s.translation && (s.status==='done' || s.status==='identity');}
  };
}
