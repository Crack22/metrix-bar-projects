#!/usr/bin/env python3
"""Build a self-contained .bar without remote modules or credentials."""
from pathlib import Path
import hashlib, html, json, urllib.parse
ROOT=Path(__file__).parent
languages=json.loads((ROOT/'languages.json').read_text())
assert len(languages)==len({x['value'] for x in languages})
assert all(isinstance(x.get('label'),str) and isinstance(x.get('value'),str) for x in languages)
icon='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M2 19 7 5l5 14M4 14h6M17 4v4M13 8h9M14 8c0 6 4 9 8 11M21 8c-1 5-4 8-8 11"/></svg>'
uri='data:image/svg+xml,'+urllib.parse.quote(icon,safe='')
code='// Language list from the public Glosbe translator, checked 2026-11-29.\nconst LANGUAGES='+json.dumps(languages,ensure_ascii=False,separators=(',',':'))+';\n'
code+='const TRANSLATE_ICON='+json.dumps(uri)+';\n'
code+=(ROOT/'controller.js').read_text()+'\n'+(ROOT/'dashboard.js').read_text()
code=code.replace(']]>',']]]]><![CDATA[>')
source='<bar protocol-version="0" id="glosbe-translator" title="Glosbe 翻译" version="1.0.0" min-app-version="0.3.4" license="MIT" category="productivity" icon="'+html.escape(uri,quote=True)+'" description="无需登录的 Glosbe 原生自动文本翻译。" placements="menubar" open-mode="window" window-style="standard" material="solid" widget="false" notch="false">\n'
source+='<permissions><network origin="https://translator-api.glosbe.com" /></permissions>\n'
source+='<docs><![CDATA[输入或粘贴文本，停止输入约 0.9 秒后自动翻译。可切换与互换语言、清空或复制译文。\n无需登录或密钥。文本仅发送到 Glosbe；不保存原文和译文，只记忆本机语言选择。\n仅支持文本，单次最多 5000 字符。失败时可点击“重译”，不会自动切换其他翻译服务。]]></docs>\n'
source+='<script apis="localStorage clipboard background"><![CDATA[\n'+code+'\n]]></script>\n</bar>\n'
out=ROOT/'glosbe-translator.bar';out.write_text(source)
print(out.name,'bytes',len(source.encode()),'sha256',hashlib.sha256(source.encode()).hexdigest())
