"""Credential-free test transport. Set METRIX_TOKEN in the process environment.
Optional METRIX_BASE_URL defaults to the app's standard loopback URL.
Never prints authorization headers or secret values.
"""
import json, os, urllib.request, urllib.error

def api(path, method='GET', body=None, timeout=110):
    base=os.environ.get('METRIX_BASE_URL','http://127.0.0.1:6387').rstrip('/')
    token=os.environ.get('METRIX_TOKEN','')
    if not token:raise RuntimeError('METRIX_TOKEN is not set')
    data=None if body is None else json.dumps(body,ensure_ascii=False).encode()
    headers={'Authorization':'Bearer '+token}
    if data is not None:headers['Content-Type']='application/json'
    req=urllib.request.Request(base+path,data=data,headers=headers,method=method)
    try:
        with urllib.request.urlopen(req,timeout=timeout) as r:
            result=r.read()
    except urllib.error.HTTPError as e:
        raise RuntimeError('Metrix.Bar request failed with HTTP '+str(e.code)) from None
    return json.loads(result)
