# 生产部署与 Android 构建

版本 1.7.0，单实例 Node.js 24、SQLite、私有媒体和 Caddy。正式上线前需独立完成公网、邮件、商户、真实模型与正式签名设备验证。当前验证结果见[测试记录](../testing/latest.md)。

## 本机开发

在仓库根目录使用 Node 24 执行 npm ci、npm run build:web 和 npm start。浏览器打开 http://localhost:8394/login.html。开发网页和调试 APK 可选择“本地演示”，无需发信、支付和模型调用。调试包仅对本机或私有局域网开放 HTTP。测试时将 DATA_DIR 指向独立目录。

## 部署输入

先备份旧数据和媒体。仅在文件不存在时复制 [配置模板](../../server/.env.example) 为 server/.env，实际凭证不得进 Git、网页、镜像或 APK。Compose 使用环境文件注入后端，代理只接收域名，备份容器不注入收款和模型密钥。

| 配置 | 用途 |
|---|---|
| APP_DOMAIN | Compose 运行环境中的公网域名，不带协议和路径。域名解析到服务器，开放 TCP 80、443，允许 UDP 443 可启用 HTTP/3 |
| AUTH_SECRET | 至少 24 字符的高强度随机秘密。生产强制 NODE_ENV=production、DEMO_MODE=false |
| DM_ACCESS_KEY_ID、DM_ACCESS_KEY_SECRET、DM_ACCOUNT、DM_ENDPOINT | 阿里云 DirectMail 发信。缺少发信配置时登录不会发送演示验证码 |
| ALLOWED_ORIGINS、TRUST_PROXY | 额外允许的浏览器来源用逗号分隔。Android 来源内置。Compose 仅信任固定 Caddy IP 172.29.86.2/32，网络冲突时一并更改网段、地址和信任设置 |
| ADMIN_TOKEN | 独立于登录密钥，至少 24 字符。仅通过 Bearer 请求头传递 |
| MEDIA_QUOTA_MB | 默认每账号 200 MiB，单张最多 3 MiB |
| PAY_PUBLIC_ORIGIN | HTTPS 公网根地址，无末尾斜杠。渠道回调位于 /api/payments/wechat 和 /api/payments/alipay |
| WX_APP_ID、WX_MCH_ID、WX_SERIAL、WX_PRIVATE_KEY | 微信开放平台应用、直连商户号、商户证书序号、商户 RSA 私钥 |
| WX_PUBLIC_KEY_ID、WX_PUBLIC_KEY、WX_API_V3_KEY | 微信支付平台公钥 ID、公钥及 32 字节 API v3 密钥 |
| ALI_APP_ID、ALI_SELLER_ID、ALI_PRIVATE_KEY、ALI_PUBLIC_KEY | 支付宝应用、收款方、应用 RSA 私钥与支付宝公钥。当前使用公钥模式 |

PEM 使用含头尾的单行文本，以反斜线加 n 表示换行。未配置的渠道自动关闭。部署前在第三方后台配置 App 支付权限、正式包名和签名，按[会员与运营](../modules/m5-billing.md)验证取消、成功、延迟通知和日账单。生产日志不得记录 Authorization、原图、OTP、支付签名或私钥。

## 云端模型与账单保护

1. 选择 AI_IMAGE_PROVIDER=openrouter，填写 OPENROUTER_API_KEY、OPENROUTER_INSPECT_MODEL 和 OPENROUTER_TRYON_MODEL。检查模型需支持图片输入与 JSON 文本回答，试穿模型需支持多图输入及图像和文本输出，返回内嵌数据图片。适配器使用 [OpenRouter 图像生成接口](https://openrouter.ai/docs/guides/overview/multimodal/image-generation)。这个模式只开放检查和试穿，去背景不使用生图模型。
2. 若已有自建服务，改用 AI_IMAGE_PROVIDER=local，填写 LOCAL_AI_URL、LOCAL_AI_TOKEN、LOCAL_AI_VERSION 和 LOCAL_AI_CAPABILITIES，具体协议见[本地适配契约](../contracts/local-ai.md)。AI 推荐独立使用 OpenRouter。旧拆分任务的 DashScope 配置与普通试穿无关。
3. 为 AI_GLOBAL_DAILY_MICRO_USD、AI_USER_DAILY_MICRO_USD、对应提供方的 AI_MAX_OPENROUTER_MICRO_USD 或 AI_MAX_LOCAL_MICRO_USD 设置正整数。单位为百万分之一美元。按最坏一次请求设置预留额，并配置供应商账号硬额度。0 表示关闭。QUOTA_*_PER_DAY 是独立的每日安全上限。会员用户成功扣次与供应商每次尝试预留的账目分开记录。
4. 健康检查的 aiReady 只反映能力配置。模型连通性、预算是否足够和结果质量另行验证。检查 ai_usage 的保守预留、状态和渠道返回用量，通过 ai_attempt 和 ai_request_error 关联异常、超时。未确认费用不从供应商预算退款。

## Docker 与 HTTPS

使用带 env_file.required 支持的 Docker Compose。以下命令在服务器的项目根目录执行，示例域名必须替换。

```sh
export APP_DOMAIN=wardrobe.example.org
docker compose config --quiet
docker compose up -d --build
docker compose ps
docker compose logs --tail 100 yixianzhi proxy backups
curl -I "http://$APP_DOMAIN/api/health"
curl -fsS "https://$APP_DOMAIN/api/health"
```

仅代理发布 80 和 443。Caddy 为公网域名申请证书并自动将 HTTP 重定向到 HTTPS。验证 HTTP 重定向、证书链、health 的 demo=false、登录发信、账号隔离、备份恢复后再开放。数据库和媒体保留原 yixianzhi_data 卷，证书、Caddy 配置与快照使用独立卷。沿用旧 Compose 项目名，迁移前核实卷名，禁止用 down -v 升级。

## 快照与恢复

备份服务启动时运行一次，此后默认每 24 小时一次，失败 15 分钟后重试。脚本先通过 SQLite 在线备份取得一致数据库，再按数据库清单复制图片。完整性、外键、大小和内容哈希都验证后才发布快照。遇到文件已回收时保留失败的 .partial 目录，完整快照不受影响。按容量设置外部保留策略，定期清理过期副本并加密异地保存。快照包含私有媒体和会话，禁止公开访问。

```sh
docker compose exec backups node scripts/backup.cjs create
docker compose exec backups ls -l /app/backups
docker volume create yxz_restore_test
docker run --rm -v yxz_restore_test:/restore alpine chown 1000:1000 /restore
docker compose run --rm --no-deps -v yxz_restore_test:/restore backups node scripts/backup.cjs restore /app/backups/SNAPSHOT_NAME /restore
```

将 SNAPSHOT_NAME 替换成已完成的快照名，目标卷必须为空。恢复工具拒绝覆盖已有资料。先在隔离副本核对账号、订单、媒体、会话及版本。正式切换时停写并停止原服务，为 yixianzhi_data 指定已恢复的外部卷，保留原卷以备回退。恢复窗口内的支付需先用商户账单和查单补核。不要直接复制运行中的 SQLite 主文件。

## Android

使用 PowerShell 7、Java 21、Android SDK 36、Build Tools 36.0.0、Platform Tools。调试包可直接本机演示。

```powershell
.\scripts\build-android.ps1 -AndroidSdk 'C:\Android\Sdk'
.\scripts\verify-apk.ps1 -AndroidSdk 'C:\Android\Sdk'
$env:APP_API_ORIGIN = 'https://wardrobe.example.org'
.\scripts\build-android.ps1 -AndroidSdk 'C:\Android\Sdk' -Release
```

发布构建缺少 HTTPS 根地址时失败。运行时忽略调试版保存的地址与演示选项。网页生产构建使用同源请求。release-unsigned.apk 需要另外使用受保护的正式签名，调试包和正式包不要混用。升级前建议导出 .yxz，签名不同无法覆盖安装。支付 App 回跳、相机、系统返回和原生文件选择必须用对应签名的真机验收。

## 1.7.0 上线前配置

- 更新前备份数据库和私有图片目录，在副本上验证恢复。先升级服务到 SQLite 6，再使用支持 dataVersion 4 的客户端。旧版同步被拒绝时不要删除原设备数据。
- SERVICE_OPERATOR、SUPPORT_EMAIL 应填写实际运营方和可收信的客服邮箱。用户可以从设置或订单提交反馈，运营人员在 /ops 查询后回复。发布前按实际供应商和留存策略复核帮助页协议及隐私说明。
- 模板采用 MEMBERSHIP_SALES=off，完成渠道和模型联调后设为 on 并重启。关闭时会阻止新购、续费和继续发起支付。出现上游故障时可手动暂停，不影响已付款查单和到账。开启前配置真实模型和渠道，完成商户测试。服务端也会检查配额、预算和近期连续失败，不能据此保证上游一直可用。
- WEATHER_CONTACT 留空关闭城市预报。启用前填可联系的邮箱或 HTTPS 页面，作为请求 User-Agent 中的部署者信息。仅在用户选城市后按公共城市坐标请求 [MET Norway Locationforecast](https://api.met.no/weatherapi/locationforecast/2.0/documentation)。遵守[使用要求](https://api.met.no/doc/TermsOfService)，保留 [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) 署名和取整说明。服务单实例按城市合并请求，缓存至 HTTP Expires 与一小时两者中较晚的时间，失败后等待五分钟。无定位权限需求。
