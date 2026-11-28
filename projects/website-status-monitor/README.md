# 网站状态监控源码归档

版本1.2.1；声明AGPL-3.0-only。保留1.2.0历史.bar。

离线构建：`python3 build.py`（生成cloudflare-website-status.bar）。离线单元测试：`node test_manual.js`、`node test-error-routing.js`。测试使用内存fetch模拟，不连接已安装看板；可能生成测试结果JSON，请勿提交运行结果。`make_manual_tests.py`仅生成供人工独立检查的请求夹具，本次未向API提交。

历史测试仅供恢复参考，不保证适配当前版本。归档副本的路径已改为本目录，旧个人域名已替换为保留域名。活跃修复会话可能继续产生新版本；本归档不是持续同步。
