import copy,json
from pathlib import Path
b=Path(__file__).parent;t=b/'tests'
source=(b/'cloudflare-website-status.bar').read_text()
assert 'title="网站状态监控"' in source
for forbidden in ['legacy-catalog-2.invalid','const SEED','const NAV','syncCatalog','catalog-v1','Cloudflare 网站状态',"'CF "]:
    assert forbidden not in source,forbidden

def invoke(key,handler,args=None,expect=None):
    s={'action':'invoke','target':{'key':key},'handler':handler}
    if args is not None:s['args']=args
    if expect:s['expect']=expect
    return s

def save(name,r):
    (t/(name+'-request.json')).write_text(json.dumps(r,ensure_ascii=False));print(name)

def base(theme='light'):
    return {'source':source,'scheduled':True,'tree':True,'fixture':{'now':'2026-11-27T14:20:00Z','http':[]},'screenshot':{'theme':theme,'width':460,'height':640,'scale':2}}

for theme in ['light','dark']:
    r=base(theme)
    r['steps']=[{'action':'event','name':'lifecycle','payload':{'type':'start'},'expect':[{'target':{'type':'Text','text':'网站状态监控'}},{'target':{'type':'Text','text':'尚未添加监控网站'}},{'target':{'key':'custom-form'}},{'target':{'key':'https://legacy-catalog-2.invalid/'},'absent':True}]},{'action':'event','name':'refresh-now'}]
    save('manual-empty-'+theme,r)

r=base();r['fixture']['secrets']={'management_token':'fixture-only-not-a-real-secret'}
url='https://example.com/health';add={'custom_url_1':url,'custom_name_1':'我的网站'};remove={'custom_url_1':'','custom_name_1':''}
api='http://127.0.0.1:6387/v0/dashboards/cloudflare-website-status/inputs'
for patch in [add,remove]:r['fixture']['http'].append({'method':'POST','url':api,'request_body':json.dumps({'inputs':patch},ensure_ascii=False,separators=(',',':')),'status':200,'body':'{}'})
r['fixture']['http'].append({'url':url,'status':200})
r['steps']=[invoke('custom-name','onChange',['我的网站']),invoke('custom-url','onSubmit',[url]),{'action':'inputs','inputs':add,'expect':[{'target':{'type':'Text','text':'1/1 正常'}},{'target':{'key':url}}]},invoke('toggle-custom','onClick'),invoke('remove-custom-1','onClick'),{'action':'inputs','inputs':remove,'expect':[{'target':{'key':url},'absent':True},{'target':{'type':'Text','text':'尚未添加监控网站'}},{'target':{'key':'custom-form'}}]}]
save('manual-add-remove',r)

r=base();r['inputs']={};urls=['https://example.com/a','https://example.com/b','https://example.com/c']
for i,u in enumerate(urls,1):
    r['inputs']['custom_url_'+str(i)]=u;r['inputs']['custom_name_'+str(i)]='网站'+str(i);r['fixture']['http'].append({'url':u,'status':200})
r['steps']=[{'action':'event','name':'refresh-now'},invoke('display-limit','onChange',[1],[{'target':{'type':'Text','text':'3/3 正常'}},{'target':{'key':urls[1]},'absent':True},{'target':{'key':urls[2]},'absent':True}]),invoke('display-limit','onChange',[0],[{'target':{'key':urls[1]}},{'target':{'key':urls[2]}}])]
save('manual-display-count',r)

r=base('dark');r['inputs']=add;r['fixture']['http']=[{'url':url,'status':200,'times':1},{'url':url,'status':503,'times':1},{'url':url,'status':200}]
r['steps']=[{'action':'event','name':'refresh-now'},{'action':'event','name':'refresh-now','expect':[{'target':{'key':url},'props':{'background':'#0b0b0d'}}]},{'action':'event','name':'refresh-now','expect':[{'target':{'key':url},'props':{'background':'surface'}}]}]
save('manual-recovery',r)
