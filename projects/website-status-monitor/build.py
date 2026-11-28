import base64, html, json
from pathlib import Path
from urllib.parse import urlsplit
base=Path(__file__).resolve().parent
js=(base/'dashboard.js').read_text()
permissions='    <network origin="http://127.0.0.1:6387" />'
permissions+=''.join('\n    <network origin="{{ inputs.custom_url_'+str(i)+' }}" from-url="true" />' for i in range(1,11))
input_fields='    <input name="management_token" type="secret" label="本机API管理令牌" help="仅通过系统密钥库保存，用于前台添加或删除网站；源码和导出文件不含令牌。" />'
for i in range(1,11):
    input_fields+=f'\n    <input name="custom_name_{i}" type="string" label="自定义网站{i}名称" default="" />'
    input_fields+=f'\n    <input name="custom_url_{i}" type="string" label="自定义网站{i}网址" default="" help="公开HTTPS网址；也可直接在看板前台添加和删除。" />'
svg='<svg xmlns="http://www.w3.org/2000/svg" width="22" height="22" viewBox="0 0 22 22"><circle cx="11" cy="11" r="9" fill="#374151" stroke="#94a3b8" stroke-width="2"/></svg>'
icon='data:image/svg+xml;base64,'+base64.b64encode(svg.encode()).decode()
source=f'''<bar protocol-version="0" id="cloudflare-website-status" title="网站状态监控"
 version="1.2.2" min-app-version="0.3.4" category="development"
 description="仅监测你手动添加的网站；正常绿色，检测异常红黑色，无默认网站。"
 license="AGPL-3.0-only" icon="{icon}"
 placements="menubar" open-mode="flyout" window-style="standard"
 keep-alive="true" refresh="60s" material="solid">
  <permissions>
{permissions}
  </permissions>
  <inputs>
{input_fields}
  </inputs>
  <docs>网站状态监控不含默认网站，不读取或自动同步旧导航清单；只检测你手动添加的HTTPS网站。每60秒触发全部站点巡检，单站超时10秒；整轮未完成时不重叠启动。最终HTTP 2xx表示可访问，错误或超时显示红黑异常。前台“自定义”可添加或删除最多10个自定义HTTPS网站；它通过本机API仅更新本安装实例的网址输入，由原生权限模板授予对应域名。管理令牌只存系统密钥库，不写入源码或导出文件；该令牌本身具有全部看板管理权限，请仅使用可信源码。新导入的独立实例需重新配置管理密钥。显示条数0为全部，其他数值只限制列表行数，后台仍检测所有站点。点每行“打开”用浏览器跳转，失败会显示原因。检测基于运行Metrix.Bar的设备，不验证完整业务；应用退出或电脑休眠时不持续监控。</docs>
  <script apis="background localStorage shell"><![CDATA[
{js}
  ]]></script>
</bar>
'''
(base/'website-status-monitor.bar').write_text(source)
print(json.dumps({'source':str(base/'website-status-monitor.bar'),'default_targets':0,'custom_slots':10,'network_origins':'local API + input-based URLs only','bytes':len(source.encode())},ensure_ascii=False,indent=2))
