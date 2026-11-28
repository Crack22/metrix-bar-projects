"""Exercise the exact bundled direct client anonymously, with verified native TLS."""
import json
from pathlib import Path
from metrix_transport import api
root=Path(__file__).resolve().parent
files=json.loads((root/'client-build.json').read_text())['files']
code='\n'.join((root/f).read_text().replace('})(this);','})(globalThis);') for f in files)
code+='''
let report=[];
export default {
 async scheduled(){
  const cases=[['account',()=>NE.account('')],['search',()=>NE.searchArtists('周杰伦')],['songs',()=>NE.artistSongs('6452')],['albums',()=>NE.artistAlbums('6452')]];
  report=await Promise.all(cases.map(async ([label,run])=>{try{const r=await run();const d=r.data;return {label,code:d.code,accountPresent:!!d.account,count:Array.isArray(d.songs)?d.songs.length:Array.isArray(d.hotAlbums)?d.hotAlbums.length:Array.isArray(d.result?.artists)?d.result.artists.length:null};}catch{return {label,error:'request-failed'};}}));
 },
 render(){return {panel:{type:'Text',props:{text:JSON.stringify(report)}}};}
};'''
source='<bar protocol-version="0" id="netease-exact-client-probe" title="Anonymous exact-client test"><permissions><network origin="https://music.163.com"/></permissions><script apis="crypto"><![CDATA['+code+']]></script></bar>'
r=api('/v0/check','POST',{'source':source,'scheduled':True,'tree':True})
print(json.dumps(r,ensure_ascii=False,indent=2))
assert r.get('valid') is True, 'Native anonymous client check failed'
report=json.loads(r['view']['panel']['props']['text'])
assert len(report)==4 and all(item.get('code')==200 for item in report), 'An anonymous query failed'
assert all(item.get('count',1)>0 for item in report if item['label']!='account'), 'A public query returned no results'
assert next(item for item in report if item['label']=='account')['accountPresent'] is False, 'Unexpected authenticated anonymous response'
(root/'anonymous-client-check.json').write_text(json.dumps(r,ensure_ascii=False,indent=2))
