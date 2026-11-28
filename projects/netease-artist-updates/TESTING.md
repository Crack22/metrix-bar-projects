# 验收记录：1.0.1

- 目标环境：Metrix.Bar **0.3.4**。
- 构建与语法：自包含 `.bar`、生成的 ES-module JavaScript 均通过；固定依赖随源码提供，完整项目/第三方许可随单文件分发。
- 原生验收：1.0.0 曾通过 `/v0/validate` 与 7 组 `/v0/check` 场景；修复版 1.0.1 尚待连接后重跑原生验证，不把旧结果算作新版本验收。
- UI：**17 项 / 180 棵树 / 9352 节点**通过；认证提示专项测试覆盖阶段诊断码白名单、敏感内容拒绝、长度上限、标题与退出清理提示。
- Controller：**15/15** 通过，增加发送验证码临时 Cookie 转交、手机号/国家码绑定、失败诊断阶段与数值返回码回归；原基线行为仍覆盖。
- 认证安全补充：**35/35** 通过；全部使用虚构凭据和模拟网络，验证短信临时 Cookie 仅内存存在，取消/折叠/切页后不会继续认证或泄露。没有真实账号调用。
- 协议：AES-CBC 双层 / RSA-NONE、Cookie 白名单与合并、参数路径、超时和取消测试通过。
- 安装状态：此前回读安装版 **1.0.0** 为 enabled/ok；修复版 **1.0.1 尚未部署**，也未触碰其他看板。需连回本地 Local API 后对既有实例做原位更新并回读。

## 验收边界

真实二维码扫描确认、短信送达/风控、账号授权后的关注歌手列表必须由账号本人完成；本记录不将匿名查询或 fixture 成功冒称真实登录成功。

## 完整本地测试

```sh
python3 build.py
node --check bundle.mjs
node test_client.cjs
node tests/ui.test.cjs
node tests/ui-auth-message.test.cjs
node test_controller.cjs
node tests/security-continuation.test.cjs
```

原生验收：在进程环境配置 `METRIX_TOKEN`，可选 `METRIX_BASE_URL` 后运行：

```sh
python3 test_native.py
python3 test_native_live_client.py
```

不要把令牌、手机号、短信验证码、Cookie、真实挑战二维码或账号运行数据加入仓库。
