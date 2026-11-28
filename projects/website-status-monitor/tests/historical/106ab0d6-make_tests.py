import json
from pathlib import Path
base=Path('/var/minis/workspace/cf-status')
out=base/'tests';out.mkdir(exist_ok=True)
source=(base/'cloudflare-website-status.bar').read_text()
catalog=json.loads((base/'site/sites.json').read_text())
projects=catalog['sites'];urls=['https://legacy-catalog-2.invalid/']+[s['url'] for s in projects]
target=projects[0]['url']

def make(name,mode='green',theme='light',transition=False):
    data=json.loads(json.dumps(catalog))
    if mode=='new-origin':
        data['sites'].append({'id':'new','name':'新增未授权站点','type':'Worker','url':'https://unapproved.example.invalid/'})
    http=[{'url':'https://legacy-catalog-2.invalid/api/sites','status':503 if mode=='catalog-fail' else 200,'body':json.dumps(data,ensure_ascii=False)}]
    for url in urls:
        if url==target and transition:
            http.extend([{'url':url,'status':200,'times':1},{'url':url,'status':503,'times':1},{'url':url,'status':200}])
        elif url==target and mode=='network-fail':
            continue
        else:
            http.append({'url':url,'status':503 if url==target and mode=='red' else 200,'body':''})
    req={'source':source,'scheduled':True,'tree':True,'fixture':{'now':'2026-11-27T13:30:00Z','http':http},'screenshot':{'theme':theme,'width':460,'height':640,'scale':2}}
    if transition:
        req['steps']=[{'action':'scheduled','expect':[{'target':{'key':target},'props':{'background':'#0b0b0d'}}]},{'action':'scheduled','expect':[{'target':{'key':target},'props':{'background':'surface'}}]}]
    (out/(name+'-request.json')).write_text(json.dumps(req,ensure_ascii=False))
    print(name)

make('green-light')
make('green-dark',theme='dark')
make('red-light','red')
make('red-dark','red',theme='dark')
make('transition',transition=True)
make('network-fail','network-fail')
make('catalog-fail','catalog-fail')
make('new-origin','new-origin')
