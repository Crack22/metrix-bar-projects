"""Build a self-contained .bar dashboard. No real credentials in build inputs."""
import json
import hashlib
import xml.sax.saxutils as xml
from pathlib import Path
from urllib.parse import quote

ROOT=Path(__file__).resolve().parent
NOTE='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor"><path d="M12 3v10.55A4 4 0 1 0 14 17V7h4V3z"/></svg>'

def build():
    contract=json.loads((ROOT/'client-build.json').read_text())
    files=contract['files']+['vendor/qrcode.js','ui.js','controller.js']
    chunks=['/* SPDX-License-Identifier: AGPL-3.0-only\n'+(ROOT/'LICENSE').read_text().replace('*/','* /')+'\n*/']
    license_files={'vendor/aes-js-3.1.2.js':'vendor/aes-LICENSE.txt', 'vendor/qrcode.js':'vendor/qrcode-LICENSE.txt'}
    for name in files:
        if name in license_files:
            chunks.append('/* '+name+' — MIT license\n'+(ROOT/license_files[name]).read_text().replace('*/','* /')+'\n*/')
        text=(ROOT/name).read_text()
        if name.startswith('vendor/aes-js-'):
            text=text.replace('})(this);', '})(globalThis);')
        chunks.append(text)
    code='\n\n'.join(chunks)
    code=code.replace(']]>','] ]>')
    icon='data:image/svg+xml,'+quote(NOTE,safe='')
    header=f'''<bar protocol-version="0" min-app-version="0.3.4" id="netease-artist-updates" title="网易云歌手动态" version="1.0.1"
 description="扫码或短信登录网易云，选择关注歌手，自动追踪新歌与专辑。" category="music" license="AGPL-3.0-only"
 icon="{xml.escape(icon, {'"':'&quot;'})}" refresh="60s" placements="menubar" keep-alive="true" open-mode="flyout" window-style="standard" material="solid">
<permissions>
 <network origin="https://music.163.com"/>
 <network origin="https://p1.music.126.net"/>
 <network origin="https://p2.music.126.net"/>
 <network origin="https://p3.music.126.net"/>
 <network origin="https://p4.music.126.net"/>
</permissions>
<inputs>
 <input name="musicSession" type="secret" label="网易云安全会话" help="由本机扫码或短信登录自动保存，请勿把会话发到聊天或普通配置。"/>
 <input name="csrfSession" type="secret" label="网易云会话校验" help="由登录流程自动管理。"/>
 <input name="extraSession" type="secret" label="网易云辅助会话" help="由登录流程自动管理。"/>
</inputs>
<docs><![CDATA[网易云歌手动态：本机登录与新歌追踪

使用：打开“账号”页，点击生成二维码，再用网易云 App 扫码确认；也可切换“短信”并亲自输入手机号和验证码。短信只在点击发送时请求，不会自动重发；如要求安全验证，请在网易云官方客户端处理后改用扫码。

登录后在“歌手”页同步关注列表，勾选追踪对象并点击“保存并刷新”。也可搜索其他歌手加入本机追踪，不会改变网易云关注关系。

默认每60秒发起一次检查，多歌手分批执行；这不是网易云服务器推送，设备休眠、离线或接口限流会延迟。首次同步只建立基线，历史发行不标为新增。后续新发现的歌曲/专辑会标“新”，点击在网易云打开即标为已读。

账号会话仅保存在本实例系统凭据库；手机号、短信验证码和扫码挑战不写入普通存储或导出。只有用户所选歌手、公开发行信息和刷新设置会缓存到本机。退出登录会清除此实例会话、选择与缓存，不退出官方App，不删除账号。

所有业务请求直连网易云HTTPS，封面使用网易图片域名，不使用第三方公共API代理或远程二维码生成服务。没有音频下载、会员解锁或内置播放器。未启用刘海、小组件或系统通知。

本看板为非官方工具，接口可能调整。真实扫码成功后的账号权限和短信可达性需由用户本人验收。请勿在登录期间向代理发送手机号、验证码、Cookie或二维码截图。

许可证：AGPL-3.0-only；二维码与AES第三方库遵循各自MIT许可，源码内保留声明。]]></docs>
<script apis="localStorage crypto auth shell"><![CDATA[
'''
    source=header+code+'\n]]></script>\n</bar>\n'
    (ROOT/'netease-artist-updates.bar').write_text(source)
    (ROOT/'bundle.mjs').write_text(code)
    manifest={'version':'1.0.1','files':files,'sha256':hashlib.sha256(source.encode()).hexdigest(),'bytes':len(source.encode())}
    (ROOT/'build-manifest.json').write_text(json.dumps(manifest,ensure_ascii=False,indent=2))
    print(json.dumps(manifest,ensure_ascii=False,indent=2))
    return source
if __name__=='__main__':build()
