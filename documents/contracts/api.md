# HTTP 接口契约

更新：2026-12-12。实现来源：[路由](../../server/server.js)、[认证](../../server/auth.js)。

## 通用约定

JSON 请求/响应，最大 30 MiB。用户接口要求 Authorization: Bearer <token>；验证码登录、公开服务信息、健康检查及能力查询例外。注销验证码发送仍需当前会话。身份来自令牌，不能指定 owner。API 响应不缓存。

错误为 {error,code?}；400 参数错误，401 会话失效，403 未授权，409 幂等或重试冲突，410 输入/图片过期，413 大小或容量限制，426 客户端需升级，429 次数/预算/并发限制，503 服务未配置。实体 CAS 冲突作为 push 结果逐条返回。

## 已接入路由

| 方法与路径 | 输入 | 响应/约束 |
|---|---|---|
| GET /api/health | 无 | ok,service=yixianzhi,syncVersion=2,dataVersion=4,demo,aiReady |
| POST /api/auth/send-code | email,purpose=login 或 delete | ok；delete 须登录；非生产演示可返回 devCode |
| POST /api/auth/login | email,code | email,token,generation；验证码单次消费 |
| POST /api/auth/logout | {} | 撤销当前会话 |
| POST /api/account/delete | confirm=DELETE,code | 注销专用验证码；成功后本机清理 |
| GET /api/consents | 无 | ai_processing,analytics |
| POST /api/consents | purpose,granted:boolean | purpose,granted,version |
| POST /api/media/upload | image:data URL | ref:media:<sha256>；单张 3 MiB |
| GET /api/media/:id | SHA-256 路径参数 | dataUrl；账号归属检查 |
| POST /api/media/collect | {} | deleted 数量 |
| POST /api/sync/pull | clientDataVersion:4,cursor?,watermark?,limit? | entities,cursor,watermark,hasMore,syncVersion |
| POST /api/sync/push | clientDataVersion:4,mutationId,changes | 每条 status=ok/conflict 与 current；批次最多 100 |
| GET /api/ai/capabilities | 无 | protocol:1,capabilities，每项 available/reason/connectionVerified:false |
| POST /api/ai/operations | kind,input,actionId,retry? | HTTP 202，operationId,kind,status,updatedAt 及完成结果 |
| GET /api/ai/operations | before? | 当前账号每页最多 100 个 operations，next 可用于读取更早的任务 |
| GET /api/ai/operations/:id | 操作 ID | 状态和完成结果；已删试穿返回 deleted |
| POST /api/ai/operations/:id/retry | actionId | 显式重试，HTTP 202；保留原 ID |
| POST /api/segment/start | image,requestId,actionId,retry? | jobId；图片可为已上传引用 |
| POST /api/segment/result | jobId,got? | status,error?,targets；got 为已取目标索引 |
| POST /api/segment/retry | jobId,index,actionId | 操作状态；-1 整体/全部失败项，非负为指定目标 |
| GET /api/segment/jobs | 无 | jobs；当前账号未完成/有失败任务 |
| POST /api/track | event,session_id,page,props | 匿名或无统计授权时忽略 |
| GET /api/admin/stats | days? | 管理员 Bearer ADMIN_TOKEN，最多 30 日 |

aiReady 反映本地 TRYON 的配置及预算开关满足，不证明实际连接、账号授权或模型效果。每项能力以 capabilities 为准。CORS 允许 APK localhost origin 和 ALLOWED_ORIGINS；CORS 不代替鉴权。

## 同步结构

push 的 changes 项是 {kind,id,data,deleted,expectedVersion}。列表 kind 为 customItems/customOutfits/models/history；成员为 favorites/wardrobe/deletedItems/processedSegmentTargets，data=true；设置 kind=setting，id 为 account/profile/onboarded/privacyOk/curModel/historySeeded。

账号只同步 nick/avatar。实体最多 64,000 字节；主要列表最多 1000，自配搭配含 1～7 个唯一 ID、名称最多 80 字符。图片必须先上传，仅指定图片字段及 processing.source 可用 media 引用。同步缺 clientDataVersion:4 返回426/CLIENT_UPDATE_REQUIRED。

响应 results 每项为 {key,status,current}；current 包含 kind,id,data,version,deleted。客户端不得把 push 回执当作 pull 游标。分页语义与媒体宽限见 [M4](../modules/m4-sync.md)。

旧 /api/state/pull、push 仅供未迁移快照使用，首次 v2 同步原子迁移后返回 426。不要混用两套写协议。

## AI 动作幂等

每次明确点击生成、整理或重试创建 actionId（8～100 位字母/数字/下划线/连字符）。客户端发请求前保存编号，同次重传必须复用编号和请求体。服务端在同一事务内绑定动作、任务及次数；动作回执没有 TTL，账号注销时清理。

重复动作始终返回已绑定任务，不因任务失败或结果被删除启动下一轮。用户重新点击且原试穿已删时，由服务端创建后继任务并保留原墓碑；查询与旧 POST 不走此分支。过期任务按 ID 重试返回 410，重新选择完整输入后可明确确认 retry:true，保留原操作累计上限。

## AI 输入与结果

INSPECT/CUTOUT/TRYON 的完整输入、检查凭据和本地 adapter 信封见 [本地 AI 契约](local-ai.md)。TRYON 新客户端使用 checked-v1，兼容路径仍可提交人物和每件衣物的 inspectionId 及 context；RECOMMEND 为 wardrobe/around/context；VALIDATE 为旧兼容检查。模型/提示词由服务端控制。

试穿 done 返回 image 引用、record 与 mock；推荐返回 items/reason；INSPECT 返回 inspection/reason/suggestions；CUTOUT 返回 image/itemId/applied/reason?；旧 VALIDATE 返回 pass 等。SPLIT 由 segment/start 创建，目标 state 为 pending/running/done/fail，稳定衣物 ID 为 c_<jobId>_<index>。父任务 done 不表示所有目标都成功，客户端展示逐件失败。

旧 /api/segment、detect、segment-one、validate-photo、recommend、tryon 已封闭供应商路径，配置满足时返回 426，缺配置时可返回 503。不能绕过任务、授权和预算。

## 会员与订单

用户接口使用登录 Bearer 令牌。时间为 Unix 毫秒，金额为整数分。错误 429 MEMBERSHIP_LIMIT 表示试用当日或购买次数已用尽，或有任务正在处理。客户端不能提交支付成功状态或自行发放次数。

| 方法与路径 | 输入与响应 |
|---|---|
| GET /api/membership | account、在售档位 plans、channels、sale、ai、checkoutMode。checkoutMode 可能为 preview（canRecordCheckout=true，实付为零，sale.available 为 false）、live（服务器允许销售）、closed（关闭）。客户端不凭该字段授权付款。ai.byKind 分别返回 TRYON 与 RECOMMEND 的 available 和不可用原因。account 含 type、plan、remaining、limit、held、startsAt、endsAt、renewals |
| GET /api/orders | 本账号当前代次的 orders、account、channels、sale、ai。订单的 listed 表示原档位是否仍上架 |
| POST /api/checkout-records | 登录用户提交 requestId、planId、credits、priceFen 和 channel。仅 preview 状态可新增，创建 201，原请求重放 200，返回 receipt。参数冲突或停用 409。每账号代次每分钟 10 笔、24 小时 60 笔，限频 429。实付 paidFen 恒为零 |
| GET /api/checkout-records | 当前用户当前代次最近 50 条 records。GET /api/orders 用 checkoutRecords 独立返回相同列表 |
| POST /api/orders | planId、priceFen、channel（wechat 或 alipay）、requestId。返回订单快照，同一请求号和参数返回同一订单 |
| POST /api/orders/:id/pay | 仅待支付可用。返回当前渠道 SDK 调用参数，客户端不能据此确认已付 |
| POST /api/orders/:id/check | 服务端主动核验，返回 order、account。未付订单在 2.5 秒内重复查单读当前状态 |
| POST /api/payments/wechat | 原始 JSON 通知及 Wechatpay 签名头。验签、解密、核对商户和金额，成功返回 204 |
| POST /api/payments/alipay | URL 编码表单，验 RSA2 签名和商户。成功响应 success |
| GET /api/ops/orders | 运营及以上按 id、status、channel、basis、from、to、before、limit 筛选，owner 仅管理员可用。返回 orders、next 和最近 500 条未解决的 issues |
| POST /api/ops/orders/:id/check 或 reissue | 管理员触发验签查单并按真实付款结果修复权益 |
| POST /api/ops/reconcile | 管理员提交 date、channel、rows 数组，各行含 id、tradeId、priceFen。仅核对账单 |

回调无需用户令牌，限制 64 KiB，失败记录拒绝事件。管理接口仅接受独立的 Bearer 管理凭证，按 [M6 权限表](../modules/m6-operations.md) 校验。页面入口为 /ops，静态资源仅提供 /ops/console.js、/ops/console.css、/ops/marks.svg。

## 运营中心

| 接口 | 契约 |
|---|---|
| GET /api/ops/session | 有效管理凭证返回 name 和 role。凭证无效为 403 OPS_AUTH，权限不足为 403 OPS_ROLE |
| GET /api/ops/overview | 只读及以上。from、to 为北京时间 YYYY-MM-DD，首尾均包含，默认近 7 天，最多 93 天。返回 totals、previous、series、plans、channels、tasks、credits、suppliers、pending、budget。金额字段 Fen 为人民币分，模型预留与预算以微美元计 |
| POST /api/ops/checkout-records/search | 运营及以上。可选 id、channel、from、to、before。按北京时间完成日期筛选，返回 records 和 next。看板 overview.checkout 另列 count 和 selectedFen，不计入营收 |
| GET /api/ops/services | 只读及以上。services 每项返回 key、name、enabled、version、updatedAt、blocked、ready、reason。另有 channels 和 salesReason。enabled 表示运营设置，ready 表示结合部署与依赖后的状态 |
| POST /api/ops/services/:key | 运营及以上。提交 enabled 布尔值、version 非负整数、reason 1～160 字。返回 updated 和新服务列表。过期或无变化返回 409 OPS_CONFLICT，部署禁止开启返回 409 DEPLOYMENT_DISABLED |
| POST /api/ops/orders/search | 运营及以上。与 GET /api/ops/orders 同字段，使用 JSON 避免邮箱写入 URL。basis 为 created 或 paid，默认 paid。每页最多 500 笔，下一页传 before=next。运营仅见脱敏邮箱，不返回渠道交易号 |
| GET /api/ops/audit | 运营及以上。每页 40 条，按 id 降序返回 entries、next，可传 before。记录变更原因、前后值、操作人及角色 |

一般管理请求限 16 KiB，账单核对限 2 MiB。提交账单前需规范化为 rows，文件本身不上传。页面凭证不写入本机持久存储。

## 1.7.0 新接口

除服务信息外，用户接口需要登录，运营接口需要符合角色要求的管理凭证。日期时间均为 Unix 毫秒。用户身份只从服务端会话取得。

| 路径 | 输入及结果 |
|---|---|
| GET /api/service-info | 公开返回 operator、email、cities。未配置显示为空 |
| GET /api/weather?lat=39.9&lon=116.41 | 使用手机授权定位后四舍五入到两位小数的经纬度。服务端校验范围并按取整后的坐标缓存，向 MET Norway 取每日预报；返回 updated、rows[{time,temperature}]，温度为摄氏整数。无效坐标返回 400；WEATHER_CONTACT 未配置或上游失败返回 503。旧的 city 参数仍保留兼容，界面不再要求手动填写温度 |
| GET /api/usage?before=… | 当前账号代次的最近 30 笔计次记录，返回 rows、next。每项含 operationId、kind、cycle、status、createdAt、cursor。状态有 held、used、released |
| GET /api/support | 当前账号最新 50 条反馈及回复，返回 tickets |
| POST /api/support | body 为 1～800 字字符串，可带当前用户的 orderId。成功 201 并返回 id。每 24 小时限 5 条 |
| GET /api/ops/support | 运营及以上。默认待回复，state=answered 看已回复，最新提交优先。每页 50 条，支持 before 和 next |
| POST /api/ops/support/:id | reply 为 1～800 字，不能覆盖已回复记录 |

会员和订单查询增加 sale.available 与 sale.reason。暂停销售时，创建订单与发起付款返回 503。支付通知、服务端查单和补发仍可用。

新客户端提交 TRYON 时在 input 加 workflow=checked-v1，提供 modelImage、modelId、items[{id,category,image}]、context 等。图片可用账号私有 media 引用。不能混入 inspectionId。复用原有 actionId 接口及查询接口，运行中可带 stage。旧检查凭据路径仍校验归属和原图。RECOMMEND 结果保留 context、items、reason，任务页可再次打开或保存，不再提交模型请求。
