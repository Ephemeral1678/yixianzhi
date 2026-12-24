# 最近验证记录

## 穿搭页与独立选衣页 · 2026-12-24

Node.js 24 下 82/82 项测试通过。Chrome 下 `test:product`、`test:studio`、`test:back`、`test:journeys`、`test:sync` 和 `test:release` 均通过。覆盖选衣确认、取消、同类替换、已保存搭配、添加衣物后返回、同步删除、保留预览模式和画布位置。选衣未触发模型调用。

独立调试包「衣先知·穿搭版」沿用上一份演示包的包名 `com.yixianzhi.app.closet` 和签名，版本代码 12。签名和 350 个网页资源校验通过，原衣橱页面与仓库基线一致。使用同版网页资源、模拟接口及 Chrome 触屏模式检查 320、360、390、430、768 像素宽度。未验证真机安装更新、真实发信或付费模型。

## 体验支付联动 · 2026-12-22

82/82 项自动化测试通过。test:checkout、test:checkout-lab、test:ops、test:membership、test:studio、test:production 均通过。使用本机临时数据库验证提交、同请求重放、断网丢回执、刷新、迟到响应、账号代次、脱敏、注销、服务切换与限频。收银台与后台记录号一致，经营实收为 0，未发放次数。旧离线单页单独测试，不能上传。未连接真实支付渠道或云端，未重新打包 APK。

## 商户开通前的收银台 · 2026-12-22

本地 Node.js 24 和 Chrome。81/81 项自动化测试通过。test:checkout 验证 360、390、430 像素宽会员页和 390、1280 像素宽离线文件，未请求支付、订单或生成接口，未调用原生钱包，账号次数与营收没有变化。test:membership 验证模拟渠道下原支付流程的取消、再次支付、到账、运营下架和已购次数保留。test:studio、test:production 通过。未调用真实商户、部署线上实例或重新构建 Android 包。

## M6 运营中心 · 2026-12-22

基于外部 main 提交 737bf1f。Node.js 24 临时库与本地 Chrome，使用合成订单、账号、模型用量和渠道替身。

| 检查 | 本次结果 |
|---|---|
| npm run build:web、npm test | 通过，80/80。包括 v6 升级并重启、分权、区间汇总、并发变更、下架时的支付和到账、模型暂停与结果保留、答复冲突及错误账单回滚 |
| test:ops | 通过。1440 与 360 宽，登录、空态、图表、时间筛选、CSV 导出、服务变更、订单查单、对账、反馈、日志、脱敏和退出 |
| test:membership | 通过。含从运营页下架标准版后，客户端去除档位、保留原订单和已购次数 |
| test:production、product、sync、journeys、studio、release、back | 各脚本运行通过，使用本地替身 |
| Compose 配置 | 在隔离目录使用模板环境，compose.yaml 与 compose.shared.yaml 含 backups 配置解析通过 |

本轮未部署云主机，未启动生产容器，未调用真实商户、邮件或模型。未重新构建或真机验证 Android。截图仅用于验证后台展示。

## 1.7.0 Android 系统返回键按应用内页面栈 · 2026-12-15

- 现象：手机上连续按返回会沿 WebView 浏览器历史逐页倒退，甚至能退回登录/引导页；停在主界面按返回也没有退出确认。
- 处理：`js/persistence.js` 的 `AppNav` 用 `sessionStorage` 维护应用内页面栈（页面文件+查询参数，不含 hash），子页面逐级返回；底部 tab 主页面（`home.html`、`wardrobe.html`、`history.html`、`profile.html`）与登录/引导页作为顶层清零返回栈并替换页面历史，不再保留登录页。顶层再按返回提示“再次点击将退出应用”，2 秒内再次按下才等待保存后调用 `App.exitApp()`。登录成功、引导完成、退出登录改为替换栈；直接打开子页面时按页面落点回到主界面；页面内返回按钮不再用 `history.length` 判断，统一走应用栈。`js/runtime.js` 的 `backButton` 不再依赖 `canGoBack`，先关闭弹窗/抽屉再调用 `AppNav.androidBack()`。
- 验证：`npm run test:back`（新增 `scripts/check-back.cjs`，Playwright + Capacitor 原生替身）通过，覆盖登录→协议→返回登录、登录页/主界面/底部 tab 停留与双击退出、home→tryon 返回 home、我的→设置→账号逐级返回、深层退出登录后返回栈只保留登录页；`npm test` 72/72、`test:product`、`test:journeys`、`test:sync` 均通过；`npm run build:web` 已重建。
- APK：重新打包 `artifacts/yixianzhi-1.7.0-debug.apk`（109,559,768 字节，SHA-256 `3E570E1996AD994C5389692D2B62CA6193DE6A1300CC5310B489D5A1765B9330`），已确认包内 `assets/public/js/persistence.js` 含应用返回栈与退出提示逻辑、`js/pages/history.js` 含旧试穿记录横条图居中裁切逻辑，`build-config.js` 仍指向调试地址 `http://172.24.153.147:8394`。
- 未验收：尚未在 Android 真机复验系统手势返回、切后台与进程终止后的页面恢复；真机需重新安装包含新前端资源的 APK。

## 1.7.0 Android 原生桥兼容与会员中心空白修复 · 2026-12-15

- 现象：手机安装 debug APK 后会员中心只显示黑色空白账户卡、套餐区和数据全部不显示。
- 原因：Capacitor Android 注入的 native-bridge 只提供 `Capacitor.Plugins` 等原生入口，不包含 `@capacitor/core` 的 `registerPlugin`；本项目页面未打包 `@capacitor/core`，`js/pages/membership.js` 顶层调用 `window.Capacitor.registerPlugin('Payment')` 抛出 TypeError，后续 `load()` 从未执行，页面停留在初始 HTML。`runtime.js` 的返回键监听、`AppNav.exit()` 和 `Backup` 原生入口也依赖该方法，存在同样隐患。
- 处理：`js/runtime.js` 在 `window.Capacitor` 存在且缺少 `registerPlugin` 时补兼容入口，优先返回注入的 `Capacitor.Plugins[name]`（App/Payment/Backup），缺失时用 Proxy 转发到 `nativePromise`/`addListener`；已有 `registerPlugin`（测试替身或后续 core）不覆盖。`scripts/check-membership.cjs` 的原生替身改为真实 Android 结构（仅有 `Capacitor.Plugins` 和 `addListener`/`nativePromise`，没有 `registerPlugin`）。
- 验证：`npm test` 72/72 通过；`test:membership`（含支付取消/继续支付/订单、规则、资料页、试穿页）、`test:product`、`test:production`、`test:release`、`test:studio`、`test:sync`、`test:journeys` 全部通过；`node scripts/build-web.cjs` 重建成功。
- APK：`artifacts/yixianzhi-1.7.0-debug.apk`，109,550,644 字节，SHA-256 `EAD0824CA1590EE8B4395D6F18D1964593F94E6B3E262611134F7F49D98FC79F`；包名 `com.yixianzhi.app`，versionName 1.7.0，versionCode 11；v2 调试签名通过，证书 SHA-256 `0b8a69a0bffad550feab3fff33ea8e983f6f421cc724d6dd2b33c6debd9118d5`（与上一版一致，可覆盖安装）；APK 内 `assets/public/js/build-config.js` 指向 `http://172.24.153.147:8394`，debug 合并 manifest 的 `usesCleartextTraffic=true`。
- 未验收：尚未在 Android 真机上重新安装验证会员中心实际渲染、返回键、支付回调和备份导出；真机调试需与电脑同一局域网且后端 8394 可访问。公网部署和正式签名仍待完成。

## 1.7.0 试穿输出保持人物照尺寸与构图 · 2026-12-15

- 原因：内置百炼 TRYON 未传 `parameters.size`，多图输入时输出比例随衣物/参考板变化，生成图在舞台按 contain 显示后模特变小、位置留白；保存到试穿记录的也是这张错误构图的图。
- 处理：服务端按人物照宽高比计算 `size`（单边 512～2048、面积不超过 2.2M，保持人物照比例与 1k 计费档）；提示词要求保持图1构图、人物大小与位置；返回图比例或尺寸不一致时按目标尺寸居中裁切归一化，再按原流程保存到试穿记录。新增 `server/ai/tryon-frame.js`，在 `ai-service.execute` 对所有 TRYON 供应商（内置、OpenRouter、本地 adapter）的返回图统一按人物照比例归一化后再保存记录；试穿记录查看器对修复前遗留的横条旧图按竖幅居中裁切展示（旧文件本身不改写）。OpenRouter 试穿提示词同步补充构图保持要求。adapter 版本加入 `tryon-frame-v1`，旧试穿缓存与检查凭据失效。
- 验证：`node --test tests/builtin-ai.test.cjs` 11/11 通过（新增输出尺寸保持比例、3 件衣物参考板仍按人物照出图、结果归一化到 866×1155、非内置供应商结果按人物照比例归一化等断言）；`npm test` 73/73 通过。
- 未验收：未调用真实百炼模型复验新构图与人物大小位置的视觉效果；部署后需用隔离账号做一次真实试穿确认。前端舞台仍以相同 CSS 尺寸展示人物照与生成图；试穿记录只对旧图做查看时居中裁切，不改写历史媒体文件。

## 1.7.0 纯次数包计费 · 2026-12-15

- 取消月付周期、续费排队、到期和月份计算；套餐配置去掉 `months`，保留 15/29/49 元对应 50/120/300 次。
- 订阅记录改为永久次数包：支付确认后立即叠加到余额，不随月份过期；扣次使用统一钱包，次数用尽返回 `MEMBERSHIP_LIMIT` 并提示购买，再次购买立即恢复。
- 会员中心、规则、额度说明、个人页余额和文档更新为次数包语义。
- 验证：`node --test tests/*.test.cjs` 71/71 通过（计费测试改为验证长期有效、叠加、次数用尽阻止与日账单不发权益）；`test:production`、`test:product`、`test:membership`、`test:journeys`、`test:studio`、`test:sync`、`test:release` 全部通过；网页资源已重建。

## 1.7.0 AI 预算与次数提示一致 · 2026-12-15

- 供应商预算按北京时间日期计日；`/api/membership` 与 `/api/orders` 返回 `ai` 可用状态；任务开始和重试前调用 `requireBudget` 预检，预算不足时直接返回“今日 AI 服务已达上限，请明天再试”，不创建失败任务。
- 客户端会员入口与会员中心在 AI 服务不可用时显示原因而不是只显示剩余次数；试穿页恢复为 1.8 秒 toast，任务中心继续展示完整失败原因。
- 本地 `server/.env` 预算调整为 `AI_GLOBAL_DAILY_MICRO_USD=50000000`、`AI_USER_DAILY_MICRO_USD=20000000`（单次预留仍为 500000）。
- 验证：`node --test tests/*.test.cjs` 71/71 通过（新增预算预检单测）；`test:production`、`test:product`、`test:membership`、`test:journeys`、`test:studio`、`test:sync`、`test:release` 全部通过；网页资源已重建。

## 1.7.0 登录状态自动恢复 · 2026-12-15

- 后端新增 `GET /api/auth/session`，校验 Bearer 令牌并返回邮箱与 generation；令牌无效返回 401。
- 登录页加载时若本机存有账号邮箱和令牌，先显示“正在恢复登录…”，校验成功后直接跳转首页/引导；401 时清除本机令牌，网络异常时保留令牌停留在登录页。
- 验证：`tests/api.test.cjs` 新增 session 校验（有效 200、无令牌/无效令牌 401）；`test:membership` 新增登录页自动跳转 home.html 断言并通过；网页资源已重建。

## 1.7.0 去背景透明校验与等待锁 · 2026-12-15

- 百炼去背景提示词改为要求真实 Alpha 透明通道并明确禁止棋盘格/马赛克背景；新增 [cutout-quality.js](../../server/ai/cutout-quality.js)，服务端校验透明像素占比（≥5%）和边界透明比例（≥70%），假透明棋盘格结果被拒绝并记为失败，不写回衣物。
- 衣物预览等待去背景时锁定预览内所有按钮，阻止 ESC/点遮罩/Android 返回关闭；服务端持久任务不受离页影响。
- 单测：`node --test tests/*.test.cjs` 69/69 通过（新增棋盘格假透明样本拒绝断言）。
- 真实联调（已授权，1 次 `qwen-image-2.1-pro` 去背景，项目素材）：任务完成并写回衍生图，原图 800×706，透明像素占比 55.2%，边界透明比例 100%，不再出现棋盘格像素。

## 1.7.0 定位天气选搭 · 2026-12-15

首页与试穿页通过 `navigator.geolocation`（Android WebView 由 Capacitor 权限桥处理，Manifest 已声明 COARSE/FINE_LOCATION）读取设备位置，经纬度保留两位小数发送 `/api/weather?lat=&lon=`；服务端按取整坐标缓存并向 MET Norway 查询预报，自动填入当日/次日温度用于规则选搭、“选一套”和 AI 推荐。天气弹窗不再有手动温度与城市选择，定位失败或天气不可用时提示暂不可用并只按场景搭配。前端新增 [weather.js](../../js/weather.js)，后端扩展 [weather.js](../../server/weather.js) 与 `/api/weather`。

| 检查 | 结果 |
|---|---|
| tests/weather.test.cjs | 通过。坐标范围校验、两位小数取整、上游 URL 与缓存复用、WEATHER_CONTACT 关闭时返回 503 |
| node --test tests/*.test.cjs | 69/69 通过（含新增 2 项天气测试与 1 项 SMTP 测试） |
| test:studio | 通过。浏览器定位替身（39.9,116.4）自动显示 9° 当地天气，明天取预报温度 8° 触发外套提示；弹窗无温度输入和城市选择 |
| test:journeys / test:product / test:membership / test:sync / test:release / test:production | 全部通过 |
| 真实 MET Norway 查询 | 通过。以 `WEATHER_CONTACT` 配置的联系方式和取整坐标（39.9,116.4）查询返回 60 条预报 |
| 真实定位与真机 | 未执行。Android 权限弹窗、WebView 定位回调与真机实际城市天气需打包后真机验收 |

## 1.7.0 SMTP 邮箱登录 · 2026-12-15

[mail.js](../../server/mail.js) 增加 SMTP 发信通道：TLS 直连（默认 465）、`AUTH LOGIN`、UTF-8 Base64 编码主题与 HTML 正文；SMTP 配置优先于 DirectMail，未配置时保持 503。部署者在本地 `server/.env` 配置 SMTP（不进 Git）；QQ 邮箱使用授权码作为密码。

| 检查 | 结果 |
|---|---|
| tests/mail.test.cjs | 通过。本地假 SMTP 服务校验 EHLO、AUTH LOGIN 凭据编码、MAIL FROM/RCPT TO、DATA 正文解码出验证码与“衣先知登录验证码”标题，报文不含明文授权码 |
| node --test tests/*.test.cjs | 67/67 通过（其余 66 项回归通过） |
| 真实 SMTP 发信 | 通过。使用本地 `server/.env` 的 QQ 邮箱配置向授权测试邮箱发送 1 封验证码邮件成功（SMTP_SEND_OK），未记录密钥或正文到日志 |

**未验收** 接收端实际收件与垃圾箱判定、连续发送限流、其他 SMTP 服务商兼容性、Android 真机登录流程。

## 1.7.0 去本地演示与服务连接 · 2026-12-15

删除前端与后端的本地演示、演示验证码、演示拼贴、演示 AI 分支、重置演示数据以及「服务连接与同步」页面和入口；客户端地址固定为构建配置（调试可用 `APP_API_ORIGIN`），AI 能力全部来自服务端配置，连接或配置异常时直接显示对应能力暂不可用。示例搭配、预设衣物与预设模特保留；「我的」页精简为单一会员中心入口，订单、余额与额度说明在会员中心内查看，去除蓝色下划线链接样式。

| 检查 | 结果 |
|---|---|
| node --test tests/*.test.cjs | 66/66 通过。接口与 v2 测试改用消息替身与本地 adapter 替身，不再依赖演示登录码或演示 AI；删除演示守卫用例；本地与内置 AI 测试回归通过 |
| test:production | 通过。正式构建固定 HTTPS、无演示/服务连接入口、无重置演示数据与测试版字样、缺邮件配置返回 503 |
| test:product | 通过。预设、示例搭配入口、手动增改、零自动 AI、AI 未配置禁用态、响应式 |
| test:membership | 通过。会员中心、订单、规则、资料页、试穿页与运营查询 |
| test:journeys / test:studio / test:sync | 通过。日常与网购试搭、画布与短屏、同步与账号隔离；连接页相关步骤改为登录页，备份改用直接调用 |
| test:release | 通过。本地 adapter 替身完成推荐与试穿、零自动外部 AI、流式备份与截断保护、账号隔离 |

**未验收** 真实 Android 真机与正式签名、真实支付与商户、真实模型质量与账单、Docker 公网部署。调试 APK 未重新打包。

## 1.7.0 内置 AI 供应商 · 2026-12-15

新增 `AI_IMAGE_PROVIDER=builtin` 服务端供应商层：阿里云百炼负责 INSPECT、TRYON、RECOMMEND、VALIDATE 和 CUTOUT（`qwen-image-2.1-pro`），百度智能云智能抠图作为未配置百炼去背景模型时的兜底。密钥和模型只写入本地 `server/.env`（不进 Git、不进 APK、不出现在客户端），用户侧无需配置。测试使用拦截式 fetch 替身，没有向真实供应商发起请求。

| 检查 | 结果 |
|---|---|
| node --test tests/*.test.cjs | 67/67 通过。新增 builtin-ai.test.cjs 9 项：能力与预算判定、百炼检查信封与预算记录、合并试穿检查与生图、3 件衣物参考板折叠、百度 token 换取与 rgba 抠图、尺寸还原、透明校验、token 缓存、推荐与质检走百炼、百炼去背景路由。原有 58 项回归通过 |
| test:production | 通过。正式配置隔离、固定 HTTPS 与调试入口隔离未受影响 |
| test:membership | 通过。OpenRouter 替身路径和会员页面回归通过 |
| test:release | 通过。远程零自动 AI、备份与恢复回归通过；realProviderCalls 0 |
| 配置加载检查 | 通过。`server/.env` 加载后 capabilities 的 INSPECT/CUTOUT/TRYON 为 available，RECOMMEND/VALIDATE 已配置，`connectionVerified:false` |
| 真实供应商小额联调（已授权，2026-12-15） | 阿里云百炼：`qwen-3-plus` 不在业务空间模型列表（404 model_not_found），改用 `qwen3.5-plus` 后检查/推荐/质检成功；`qwen-image-3.0-pro` 试穿成功生成 2176×1920 JPEG 并落库；`qwen-image-2.1-pro` 去背景返回透明 PNG，服务端按原图 800×706 还原、透明通道有效并写回衍生图，原图保留。期间修复内置 adapter 版本超过 100 字符导致去背景写回校验失败的问题，版本改为固定长度 SHA-256 摘要。百度：密钥换 access_token 成功，但智能抠图 segment 返回 `error_code:6 No permission to access data`，已不作为当前去背景通道 |
| 真实账单 | 未核对。仅发生了上述少量调用（含首次模型名错误探测与一次因版本长度失败的调用），以供应商控制台账单为准 |

**未验收** 真实账单核对、Android 真机与正式签名、其他模型/图片上的去背景质量。百度兜底通道未通过权限验证，需在百度应用勾选/开通「智能抠图」后才可用。真实联调使用项目素材与临时账号，结果不代表模型语义质量或生产效果验收；真实用户数据与公网部署未验证。另：修改了 help.html 的第三方服务说明并重新生成网页资源，之前生成的 1.7.0 调试 APK 未重新打包。

## 1.7.0 第四轮 · 2026-12-13

测试使用临时 SQLite、合成账号与服务替身。没有调用真实付费模型，也没有发起真实支付。

| 检查 | 本轮结果 |
|---|---|
| node --test tests/*.test.cjs | 58 项全部通过。覆盖合并试穿在无客户端轮询时完成、检查复用、失败退次、账单隔离、停购后结算、反馈权限、天气合并请求和画布校验 |
| test:studio | 首页预设、今日与明日、手动温度和模拟预报、画布移动缩放与还原、批量选图和坏图跳过、协议入口与提交反馈 |
| test:membership | 取消、同订单继续支付、回调延迟不误报、试用及订阅、运营端查询 |
| test:sync | 两设备画布位置一致、旧迁移、隐藏预设、冲突和账号切换 |
| test:release | 查看不触发付费请求，推荐重新保存无额外请求，任务次数可查。超过 30 MiB 图片备份和截断保护通过 |
| test:production | 正式构建固定 HTTPS、调试入口隔离、生产缺邮件配置不发码 |
| test:journeys、test:product | 日常选搭、网购试搭、同 ID 购买、上传与编辑、收藏、删除、演示拼图和多尺寸布局 |
| Android | 1.7.0，versionCode 11，包名 com.yixianzhi.app。debug 包 109555332 字节，v2 签名通过，348 项网页资源逐项哈希一致，未检出私有路径 |

APK SHA-256 为 C28DAC2807875C1D6FAF6CC47CF2F1F492E38C44CC412143458FF96AF5645F77。预览在本地 artifacts/studio，测试中的预报来自替身，图片为项目素材。

**未验收**　Android 实机多选、相机、返回、SAF、真实商户 SDK 和微信取消回传、真实 AI 与邮件、天气公网连通性、Docker 与公网部署、正式签名。正式发布还需填写真实运营主体与联系信息，按实际供应商和渠道复核协议、隐私和素材权限。

## 1.6.0 第三轮 · 2026-12-12

分支 feature/iteration-3-cloud-ai，基线 dea0082。检查在本机使用临时 SQLite、临时 RSA 密钥、合成支付通知、任务替身和桌面 Chromium。未使用用户数据，真实模型、发信、扣款均为 0 次。

| 检查 | 结果 |
|---|---|
| npm test 对应的 node --test tests/*.test.cjs | 54/54。含试用与跨日、并发占用、失败与降级退回、缓存、到期和续费、微信 AES-GCM 和 RSA 验签、支付宝 RSA2、异常账单、查单补发、注销隔离、云端模型请求替身与私有结果、WAL 快照和损坏文件拒绝恢复 |
| test:membership | 通过。360×640 会员中心、取消后保留原单、继续支付、延迟查单、会员次数、规则页、试穿页与运营查询。支付 SDK 与查单使用替身 |
| test:production | 通过。拒绝缺省、HTTP、带凭证的地址，正式网页同源，正式 App 资源固定 HTTPS 地址并忽略调试设置，保留同步和备份，生产缺发信配置返回 503 |
| test:product / test:journeys | 通过。预设、日常与网购试搭、编辑保护、禁用态及页面浏览零自动调用 |
| test:sync / test:release | 通过。多设备冲突与账号切换，33,419,598 字节图片导出 44,564,771 字节备份，691 个桥接块。截断导入保护和 13 张图片恢复通过 |
| Compose 配置 | 使用示例域名、模板与 --no-env-resolution 静态校验通过。Docker Desktop 引擎未运行，未启动容器 |
| Android 构建 | assembleDebug 通过。调试资源下运行 :app:preReleaseBuild 按预期拒绝发布。微信 SDK 编译出现 D8 stack map 警告，需真机核验 |
| APK 校验 | 版本 1.6.0 / code 10，com.yixianzhi.app，最低 API 24、目标 36。v2 调试签名验证通过，340 个网页文件逐项哈希一致，私有路径命中 0 |

文件 artifacts/yixianzhi-1.6.0-debug.apk，109,538,861 字节，SHA-256 为 ACD6FB82D7CF5FA0EB25A187BAD7DA673B59A1F070BF7A3E44050C9F756CEE8C。校验报告和两张浏览器截图在本机 artifacts 目录，不进 Git。

**仍需外部验收**　公网 DNS、证书签发与 HTTP 跳转、Docker 数据卷重启和恢复、真实邮件、供应商模型、商户 App 与回调和日账单、Android 真机回跳与文件访问、正式签名、上架前隐私及素材检查。真实支付渠道和模型密钥默认留空。

## 1.5.1 文案更新 · 2026-11-22

历史版本1.5.1 / Android code9。使用 humanizer 检查13个产品页面及动态提示；本次仅调整文字和版本标记，没有变更业务逻辑、数据结构或接口。

| 检查 | 结果 | 范围 |
|---|---|---|
| npm run build:web | 通过 | 更新后的网页资源 |
| npm test | 44/44 通过 | 现有服务端和数据边界测试 |
| npm run test:product | 通过 | 衣橱、增改、搭配保存、多尺寸页面和零自动AI |
| npm run test:journeys | 通过 | 日常选搭、网购试搭及持久化边界 |
| JavaScript结构比较 | 通过 | 14个修改脚本与上一提交比较，除字符串和版本值外，执行结构相同 |
| 360×640页面检查 | 通过 | 引导、个人页、关于页和试衣照片说明；无横向溢出、脚本报错，上传按钮可见 |
| 独立文案复核 | 通过，建议已落实 | 保留授权去向和费用提示，修正缓存重用条件、取消选择和同步目的地措辞 |
| APK构建与校验 | 通过 | 336个资源哈希一致，包信息和签名通过，私有路径0 |
| test:sync / test:release | 本次未重跑 | 下方保留1.5.0验证记录 |
| 真实模型及真机 | 未执行 | 本次未调用付费模型，也未安装设备应用 |

APK：artifacts/yixianzhi-1.5.1-debug.apk，109262357字节。包名com.yixianzhi.app，最低API24，目标API36。

SHA-256：F5A12A2B6AC5358D54A1F543770808F4D0BD8B6B8A934074BE5C57D4FA618E24

验包报告：artifacts/apk-verification.json。小屏截图：artifacts/humanizer。产物不提交Git。真实模型、邮件、公网部署、Docker、真机、正式签名和素材许可仍需上线前验收。

## 1.5.0 上一轮验证记录

以下为1.5.0当时的执行结果，不表示在1.5.1重跑；artifacts下同名机器报告可能已被最新执行覆盖。

日期：2026-11-22。仓库 yixianzhi，版本1.5.0 / Android code8，可部署候选版。以下是本轮实际执行结果；真实模型尚未接入。

| 检查 | 结果 | 范围 |
|---|---|---|
| npm run build:web | 通过 | 最终网页资源构建 |
| npm test | 44/44 通过 | 原28项；新增检查凭据/本地adapter/双图回收等12项及4项账号切换边界 |
| npm run test:product | 通过 | 6件预设、手动增改、保存/收藏、缺失衣物、多尺寸页面、零自动AI |
| npm run test:journeys | 通过 | 日常仅拥有衣物、日期/手动温度、想买锚点、购买同ID、禁用态、原图/透明图备份、删后编辑保护 |
| 新边界回归 | 通过 | 同字节 dataURL/media 转换和元数据修改不使结果失效；同ID换图会失效；磁盘故障后购买/编辑搭配可原地重试 |
| npm run test:sync | 通过 | 两设备实体同步、Blob懒加载、冲突/丢回执/在途编辑、失败保存、任务恢复/删除及账号隔离 |
| npm run test:release | 通过 | 远程模式自动AI提交0，独立推荐与生成、刷新不重发；替身执行，没有真实供应商请求 |
| 流式备份 | 通过 | 13张PNG；图片33419673字节；备份44564871字节；691个桥接块；截断保护与完整恢复 |
| npm audit | 0漏洞 | sharp已使用修复版0.35.5；截至本次安装审计结果 |
| 独立产品复核 | 本轮范围通过 | 设计前评审，实施后发现并修复账号切换、内容指纹、演示凭据和购物锚点，持久化重试追加复核通过 |
| 文档与语法 | 通过 | 23份Markdown、68个本地链接无缺失，59个脚本语法通过，git diff --check无错误 |
| APK构建与校验 | 通过 | 336个资源哈希一致；包名/中文名/版本/SDK/签名正确；私有路径0 |
| 真实模型/邮件/公网/Docker | 未执行 | 配置待部署者填写，模型效果、速度、费用尚未验收 |
| 真机/SAF/正式签名 | 未验证 | 浏览器及Native Backup桥接替身不代替设备验收 |

APK：artifacts/yixianzhi-1.5.0-debug.apk，109262329字节。包名com.yixianzhi.app，最低API24，目标API36。

SHA-256：760808F73642EFB7B0EA3479F27D7411747A2A24F5C39C99048DB45E456DCEFC

本仓库1.4.1和1.5.0 APK公开签名证书SHA-256相同：75db31a3a535f493e680e7d89c4915c674a23cdb1d65ef2a8f4d5630149d12c7，可覆盖安装。本轮未安装或卸载设备App。旧AI-dress-up 1.3.1签名不同，仍须先导出备份，不能直接覆盖。正式发行需要固定受保护的release签名。

机器报告在artifacts/apk-verification.json、artifacts/release-checks.json；截图在artifacts/product与artifacts/journeys，均不提交Git。构建有现存Gradle弃用/SDK XML版本警告，但构建与验包成功。Docker、真机、真实provider、公共部署及素材许可不是本次已通过的项目。
