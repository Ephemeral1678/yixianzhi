# 最近验证记录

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
