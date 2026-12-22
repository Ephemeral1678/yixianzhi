# 测试指南

从 yixianzhi 根目录运行。最新实际结果见 [验证记录](../testing/latest.md)。所有测试使用隔离账号、临时数据库与模型替身。

| 命令 | 验证内容 | 边界 |
|---|---|---|
| npm run build:web | 产品白名单、脚本与资源构建 | 不证明交互或原生设备行为 |
| npm test | 接口、会员支付、模型适配、备份、持久化与客户端边界测试：OTP、鉴权、迁移、CAS、媒体、预算竞争、授权撤回、结果事务、注销、子阶段复用、动作幂等 | 无真实模型和邮件 |
| npm run test:checkout-lab | 本地独立收银台提交后，在后台新标签页查同一记录号、汇总和刷新 | 隔离 SQLite，临时用户与限权运营账号 |
| npm run test:checkout | 独立 HTML 零联网，会员页的档位、切换方式、核对明细、返回和关闭 | 验证订单、钱包、额度均无变化，旧接口不自动展示 |
| npm run test:ops | 运营登录、支付统计、CSV 导出与对账、服务管理、订单核验、反馈、角色差异、操作记录和移动端布局 | 临时 SQLite、合成数据、渠道替身，关闭外部请求 |
| npm run test:studio | 首页和短屏、定位天气预报替身、手势与保存、坏图跳过、反馈和协议 | 无真实天气、用户照片或付费服务；定位由浏览器权限替身提供 |
| npm run test:product | 6 件预设、示例搭配与预设模特入口、来源/候选隔离、隐藏持久、个人空衣橱、手动增改、保存/收藏、缺失衣物、AI 未配置禁用态及多尺寸页面 | 浏览器 360/375/430/768/1440，非真机 |
| npm run test:membership | 360px 会员、取消、原单续付、延迟确认、次数与运营查询 | SDK 与查单替身 |
| npm run test:production | 隔离构建、HTTPS 固定地址、无演示或服务连接入口、生产发信失败 | 临时数据目录，无真实发信 |
| npm run test:journeys | 拥有衣物日常选搭、想买锚点、同ID购买、禁用态、双图备份、稳定内容哈希、磁盘故障原地重试 | 无真实模型；390px 浏览器 |
| npm run test:sync | 两设备预设隐藏、Blob/按需媒体、逐实体合并、冲突、丢回执、在途修改、保存失败、任务恢复/删除、账号隔离 | 本机 HTTP，服务端模型替身 |
| npm run test:release | 远程模式零自动 AI、独立推荐/生成、刷新不重发、超过 30 MiB 流式备份、截断保护、旧版/文本/写故障/竞态、被回收输入恢复与账号延迟响应 | Native Backup 桥接被替换，不能视为 SAF 实机验收 |
| npm run test:back | 系统返回键按应用内页面栈返回、主界面/登录/引导页停留与双击退出提示（Capacitor 替身） | 非真机；不验证系统手势、切后台与进程终止 |
| scripts/verify-apk.ps1 | 签名、包名、中文名、版本、SDK、逐文件资源哈希及私有路径 | 不验证相册、相机、设备进程终止 |

先 npm ci 与 build:web，再运行浏览器脚本。当前使用 Windows Chrome 路径 C:/Program Files/Google/Chrome/Application/chrome.exe，其他环境调整 executablePath。测试需可监听本机 TCP；受限环境需要允许本机测试。

NODE_ENV=test 与测试用供应商/邮件替身由脚本设置，数据按运行保存在 .tooling/tests。接口脚本拦截外部请求，模型调用只去本地替身。不要用真实 DATA_DIR 运行这些测试。

## 报告与截图

artifacts/product 与 artifacts/journeys 保存页面截图；artifacts/release-checks.json 记录触发数量、备份字节/分块及恢复断言；artifacts/apk-verification.json 记录最终 APK。全部被 Git 忽略，简要证据保存在 documents/testing。

## 还需部署/设备验证

真实邮件的投递与限流、所选模型的响应格式/质量/账单、HTTPS 和反向代理、Docker 数据卷权限与恢复、Android 相册/相机取消和权限、SAF 大文件、手势返回、切后台及系统杀进程。现有自动化结果不替代这些验证。

代码改变后只重跑受影响检查；发布前确保最终网页与 APK 的资源哈希一致。文档检查包括本地链接、接口/数据库版本和已验证边界。
