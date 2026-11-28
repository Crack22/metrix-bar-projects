"""Deterministic native component/interaction checks; never uses real login data."""
from pathlib import Path
import json, base64
from metrix_transport import api
ROOT=Path(__file__).resolve().parent
SOURCE=(ROOT/'netease-artist-updates.bar').read_text()
NOW='2026-11-28T10:40:00Z'
EMPTY={'now':NOW,'secrets':{'musicSession':'','csrfSession':'','extraSession':''}}
RESULTS=[]

def run(name, fixture=None, steps=None, seed=None, theme='dark', width=420, screenshot=True):
    source=SOURCE
    if seed:
        source=source.replace('export default {\n scheduled(env)',seed+'\nexport default {\n scheduled(env)')
    data={'source':source,'tree':True,'fixture':fixture or EMPTY}
    if steps:data['steps']=steps
    if screenshot:data['screenshot']={'theme':theme,'width':width,'height':600,'scale':1}
    result=api('/v0/check','POST',data)
    image=result.pop('screenshot',None)
    if image:(ROOT/('preview-'+name+'.png')).write_bytes(base64.b64decode(image['data_base64']))
    # Return only safe diagnostics; never print mocked auth payloads or full trees.
    summary={'case':name,'valid':result.get('valid'),'diagnostics':result.get('diagnostics',[]),'steps':len(result.get('steps',[])),'screenshot':bool(image)}
    RESULTS.append(summary)
    print(json.dumps(summary,ensure_ascii=False))
    if not result.get('valid'):raise RuntimeError('Native case failed: '+name)
    return result

def invoke(key,handler='onClick',args=None):
    value={'action':'invoke','target':{'key':key},'handler':handler}
    if args is not None:value['args']=args
    return value

if __name__=='__main__':
    r=api('/v0/validate','POST',{'source':SOURCE})
    print('validate',json.dumps(r,ensure_ascii=False));assert r.get('valid')
    run('empty-dark')
    run('account-light',steps=[invoke('tabs','onChange',[2])],theme='light')
    r=run('sms-dark',steps=[{'action':'event','name':'lifecycle','payload':{'type':'start'}},invoke('tabs','onChange',[2]),invoke('login-modes','onChange',['sms']),invoke('phone-input-1','onChange',['13800000000']),invoke('captcha-input-1','onChange',['123456'])])
    encoded=json.dumps(r,ensure_ascii=False)
    assert '13800000000' not in encoded and '123456' not in encoded, 'Form values leaked to view'
    seed='''readState(); S.artists=[{id:'6452',name:'周杰伦',pic:'',source:'manual'},{id:'2116',name:'陈奕迅',pic:'',source:'followed'}];S.selected=['6452','2116'];S.draft=S.selected.slice();S.lastSync=Date.now();S.releases=[{key:'song:123',kind:'song',id:'123',name:'原生验收：一首带有较长中文标题的新歌曲',artists:'周杰伦 / 合作艺人',artistIds:['6452'],pic:'',date:Date.now()-86400000,unread:true},{key:'album:456',kind:'album',id:'456',name:'原生验收专辑',artists:'陈奕迅',artistIds:['2116'],pic:'',date:Date.now()-172800000,unread:false}];'''
    run('feed-dark',seed=seed)
    run('feed-light-narrow',seed=seed,theme='light',width=320)
    run('artists-light',seed=seed,steps=[invoke('tabs','onChange',[1])],theme='light')
    seedqr='readState();S.tab=2;S.qrState="waiting";S.qrSvg=qrImage("fixture-only-not-a-real-qr-challenge");'
    run('qr-light',seed=seedqr,theme='light')
    (ROOT/'native-check-results.json').write_text(json.dumps(RESULTS,ensure_ascii=False,indent=2))
