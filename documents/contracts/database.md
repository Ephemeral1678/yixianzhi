# 数据库与数据字典

更新：2026-12-22。SQLite user_version=8；同步 syncVersion=2；业务 dataVersion=4。三个版本独立。来源：[database.js](../../server/database.js)。

## 存储布局

DATA_DIR 默认为 server/data，含 yixianzhi.sqlite、运行时 WAL/SHM、media/<账号SHA256>/<图片SHA256> 私有文件。客户端 IndexedDB v2 有 snapshots 和 media 两个仓库，图片以 Blob 保存。

启用 WAL、外键检查和 5 秒 busy timeout。同步事务使用 BEGIN IMMEDIATE，不跨 await。当前部署为单进程 SQLite，不能用多个实例共享此数据目录。在线备份需要一致快照；简单部署可停服备份整个目录。

## 表与用途

| 表 | 主要键与字段 | 用途 |
|---|---|---|
| users | email PK,created_at,last_login_at | 身份索引；ensureUser 会更新 last_login_at，不是严格登录审计 |
| accounts | email PK,generation,active | 活跃/冻结状态，阻断注销回调 |
| account_generation | id 自增 PK | 同邮箱重建也分配新代次 |
| sessions | hash PK,email,generation,expires_at | 随机令牌 SHA-256，30 天，可撤销 |
| consents | (owner,purpose),version,granted,updated_at | AI 与统计独立授权 |
| entities | (owner,kind,id),data,version,deleted | 衣物、搭配、模特、记录、成员和设置 |
| changes | cursor 自增 PK,owner,kind,id,version,data,deleted | 增量日志；新写 data 为 NULL，拉取完整最新实体 |
| mutations | (owner,id),request_hash,result | 推送幂等回执 |
| sync_migrations | owner PK,source_version,migrated_at | 一次性旧快照迁移 |
| user_state | email PK/FK,version,state,updated_at | 未迁移的旧快照；迁移后删除 |
| media | (owner,id),mime,size,path | 私有图片索引及字节容量 |
| media_age | (owner,id),created_at | 最近上传/返回引用的 24 小时宽限起点 |
| ai_operations | id PK,owner,kind,fingerprint,status,result,error,created_at,updated_at,cycle | 持久操作，账号/功能/指纹唯一 |
| operation_inputs | id PK,data,expires_at | 冻结输入和成功中间阶段，7 天恢复窗口 |
| ai_usage | id PK,operation_id,owner,provider,model,budget_day,reserved,status,usage,started_at,finished_at | 每次尝试预留，未知结果不退款 |
| kv | key PK,value,expires_at | 验证码摘要、限流、拆图元数据、子项、永久动作回执；0 表示不按 TTL 过期 |
| events | id PK,ts,event,email,props | 有授权的使用统计 |

外键仅对源码已声明的 users 关联表生效。entities、changes、sessions 等依靠服务层校验归属和删除顺序，不假称数据库已强制所有逻辑关系。索引覆盖账号变更游标、账号任务时间和日期费用。

## 业务实体

| kind | data 摘要 |
|---|---|
| customItems | id,name,cat,ownership,scene,color?,warmth?,originalImage,cutoutImage?,dataUrl,processing?,source,createdAt,updatedAt,labels? |
| customOutfits | id,name,scene,context:{date,scene,temperature},items:衣物ID数组,createdAt,updatedAt |
| models | id,name,dataUrl；默认模特可为 null |
| history | id=h_<operationId>,operationId,modelId,outfitId?,items,scene,context?,time,image,kind |
| 收藏/衣橱示例等成员 | ID 为所属对象 ID，data=true |
| setting | account 仅 nick/avatar；profile 与其他偏好开关 |

穿搭引用衣物 ID，删除衣物不抹去穿搭或历史；页面提示缺失。删除穿搭清理其收藏，保留生成历史。实体墓碑防旧设备及后台结果静默复活。

## 如何理解当前模型

当前共有 17 张业务/基础表。核心采用“通用实体表 + JSON 字段”，并没有独立的 garments、outfits、outfit_items 表。

entities 的主键是 (owner, kind, id)。例如，一件衣服对应 kind=customItems 的一行；名称、类别、场景和图片引用在该行 data JSON 中。一套搭配是 kind=customOutfits 的另一行，items 保存衣物 ID 数组。收藏也是独立成员记录。每行有自己的 version 和 deleted，因此修改一件衣服无需覆盖整份衣橱。

逻辑关系为：账号 → 多件衣物 / 多套搭配 / 多张模特照片 / 多条试穿记录；搭配 → 多个衣物 ID；衣物和试穿记录 → 私有媒体引用。穿搭与衣物之间的关系目前由应用检查，不是独立关联表的外键。

这套结构适合当前单机部署与逐条离线同步；代价是按颜色、季节等复杂查询依赖读取 JSON，数据库不能直接强制所有业务关系。若后续要做大量筛选、穿着统计或运营分析，再迁移为专用衣物/搭配/关联表并建立索引。现在不为尚未实现的功能增加表。

图片字节放服务器私有文件目录，本机另有 Blob 缓存；entities.data 只保存 media 哈希引用，media 表保存归属与文件位置，不把所有照片塞进一个 JSON 或公开静态目录。

## 安全、留存与迁移

图片 ID 为原字节 SHA-256；哈希不是访问凭证。图片查询和引用均检查 owner。数据库不存模型密钥；验证码存 HMAC 摘要；会话原令牌只在客户端账号分区，云端实体与备份剔除它。

用户旧表时间主要为 ISO 文本；任务/授权等使用毫秒。费用为整数 micro USD，budget_day 为 UTC 日期。输入过期表示不再支持旧任务恢复，元数据并不立刻物理删除；媒体回收不再将过期输入当作活引用。

注销先提交冻结，再清理实体、任务、媒体、会话和授权；失败保留冻结并重试。费用匿名化保留全站累计，不保留已注销邮箱。账号代次序列不重置。

升级按版本事务迁移，未来版本拒绝启动。生产升级应先备份，在副本验证迁移/恢复；不得降低 user_version 强行回滚。

媒体和备份细节见 [M4](../modules/m4-sync.md)，费用见 [M3](../modules/m3-ai.md)。

## 1.5.0 数据升级

没有新增衣物表或双写：仍由 entities 作为单一事实来源。ownership 只能为 owned/wishlist，旧记录缺省 owned；预设不写此枚举。购买更新原行，搭配引用不变。originalImage 为本机压缩后的完整上传照片；cutoutImage 为可选透明派生图；dataUrl 是两者的确定性显示别名。相同字节由哈希去重，不重复储存原图和显示图。

processing={source,operationId,version} 关联原图、任务与处理版本，任务状态不在衣物行复制。AI 标签仅在检查结果 suggestions 留存，不覆盖手动字段。CUTOUT 落库重新读取当前行，核对 originalImage，合并当前名称和归属后增加实体版本；删除/换图则只保留任务结果及未应用原因。

历史版本 1.5 的业务快照升到3，syncVersion 仍为2，SQLite user_version 仍为4。当时的同步请求必须包含 clientDataVersion:3，旧客户端返回426，防止丢字段及 wishlist 回退为 owned。已有旧快照只在未迁移期间支持旧路由；迁移后旧路由拒绝写入。部署时先备份并要求客户端同步升级。

日期按本地日历保存字符串，温度为设备定位天气自动带入的°C数字或 null；经纬度不写入数据库、不下发账号信息。原图、派生图、处理来源都纳入归属检查、备份和回收；衣物存在期间保留原图，删除及注销仍按留存规则清理。

## SQLite 5 的会员账目

迁移在 [billing.sql](../../server/billing.sql) 中，与业务实体同步分开。所有价格为整数分，时间为 Unix 毫秒。下列表由服务端独占写入，不通过 App 的实体同步或 .yxz 导入修改。

| 表 | 主键及约束 | 用途 |
|---|---|---|
| orders | id，唯一 owner + generation + request_id，唯一 channel + trade_id | 套餐快照、金额、下单与支付时间、状态及查单时间 |
| subscriptions | order_id 外键且唯一 | owner、generation、起止时间与可用次数，区间左闭右开 |
| credit_usage | operation_id + cycle | 每次计费操作独立记录用户代次、试用日或订单周期、held / used / released |
| payment_receipts | order_id + trade_id | 去重回调与查单收据 |
| billing_events | 自增 id | 验签拒绝、补发、发放和账单导入的审计记录 |
| reconciliation | order_id | 最近差异原因、时间和处置状态 |

注销时删除计次明细，订单与订阅改用随机删除标识，旧支付流水不再关联重注册账号。服务端快照含账务数据，恢复后应核对备份之后的流水。

## SQLite 6 与业务数据版本 4

[studio.sql](../../server/studio.sql) 在事务内增加两张表。photo_checks 的联合主键是 owner、digest，expires_at 标记当前账号通过检查的照片凭据有效期。摘要包含内容引用、检查用途、目标分类、适配器版本和检查规则版本。只缓存成功检查，保留七天，不额外复制原图。

support 表以 id 为主键，owner 和 created_at 有联合索引。order_id 关联本人订单，可为空。body、reply、created_at、answered_at 保存反馈和一次回复。两张表均随账号注销清理，不经客户端同步或导入备份。

搭配仍在 entities 的 customOutfits 中。可选 layout 数组最多 7 项，每项的 id 必须是搭配内唯一的单品引用。x、y 为相对画布中心坐标（0～1），w 为边长比例（0.12～0.85），z 为叠放顺序整数（0～100）。旧记录缺少布局时自动排版。服务端和备份导入均验证。业务数据版本 4 对应七类单品，历史版本 2、3 的资料仍可迁移。旧客户端同步返回 426，应先备份，再升级服务及客户端。

## SQLite 7 运营管理

[ops/schema.sql](../../server/ops/schema.sql) 在单次迁移事务中新增两张表和报表索引。实体协议和账号数据版本不变。管理令牌只在部署环境配置，不写入业务数据库。

| 表 | 字段与约束 |
|---|---|
| ops_settings | key 主键，允许 sales、plan.加档位 ID、ai.加任务类型。enabled 为 0 或 1，version 为递增正整数，updated_at 为毫秒时间戳。无记录时默认开关开启、版本 0，仍需满足部署条件 |
| ops_audit | id 为递增行标识。actor、role、action、subject、before_value、after_value、reason、created_at 记录操作和对象。变更服务与写入审计同事务提交。客服消息和凭证不复制到日志 |

报表从 orders 的支付时间与订单快照聚合，不双写营收表。AI 用量读取 ai_usage、ai_operations、credit_usage。新增索引覆盖已支付订单的 paid_at、订单创建时间、任务创建和最近更新时间、未回复反馈。不向 Android 账号同步运营表。

## SQLite 8 体验支付

[checkout-records.sql](../../server/checkout-records.sql) 添加 checkout_records。seq 为分页游标，id 为独立 XP- 记录号。owner、generation、request_id 联合唯一，channel 为所选方式，plan 保存档位快照，price_fen 保存所选标价，created_at 为完成时间。实付恒为零，无渠道凭据，也无任何真实订单、权益或结算关系。账号注销时由 users 外键级联删除，汇总随之更新。服务端数据库备份包含此表，客户端衣橱导入导出不包含。
