import copy,json
from pathlib import Path
b=Path('/var/minis/workspace/cf-status/tests')
base=json.loads((b/'green-light-request.json').read_text())
base['steps']=[{'action':'event','name':'refresh-now'}]

def invoke(key,handler,args=None,expect=None):
    s={'action':'invoke','target':{'key':key},'handler':handler}
    if args is not None:s['args']=args
    if expect:s['expect']=expect
    return s

def save(name,req):
    (b/(name+'-request.json')).write_text(json.dumps(req,ensure_ascii=False))
    print(name)

for theme in ['light','dark']:
    r=copy.deepcopy(base)
    r['screenshot']['theme']=theme
    r['steps'] += [invoke('display-limit','onChange',[3],[{'target':{'key':'display-limit'},'props':{'value':3}},{'target':{'type':'Text','text':'15/15 正常'}},{'target':{'key':'https://legacy-catalog-1.invalid/'},'absent':True}]),invoke('toggle-custom','onClick'),invoke('custom-name','onChange',['我的自定义网站']),invoke('custom-url','onChange',['https://example.com/'])]
    save('frontend-'+theme,r)

r=copy.deepcopy(base)
r['fixture']['secrets']={'management_token':'fixture-only-not-a-real-management-token'}
api='http://127.0.0.1:6387/v0/dashboards/cloudflare-website-status/inputs'
add={'custom_url_1':'https://example.com/','custom_name_1':'自定义测试站'}
remove={'custom_url_1':'','custom_name_1':''}
for patch in [add,remove]:
    r['fixture']['http'].append({'method':'POST','url':api,'request_body':json.dumps({'inputs':patch},ensure_ascii=False,separators=(',',':')),'status':200,'body':'{}'})
r['fixture']['http'].append({'url':'https://example.com/','status':200})
r['steps'] += [invoke('toggle-custom','onClick'),invoke('custom-name','onChange',['自定义测试站']),invoke('custom-url','onChange',['https://example.com/']),invoke('add-custom','onClick'),{'action':'inputs','inputs':add,'expect':[{'target':{'key':'https://example.com/'},'props':{'background':'surface'}},{'target':{'type':'Text','text':'16/16 正常'}}]},invoke('remove-custom-1','onClick'),{'action':'inputs','inputs':remove,'expect':[{'target':{'key':'https://example.com/'},'absent':True},{'target':{'type':'Text','text':'15/15 正常'}}]}]
save('custom-add-remove',r)
