const {db}=require('./database'),b=require('./billing'),auth=require('./auth'),control=require('./ai-control');
const weather=require('./weather'),{randomUUID}=require('node:crypto');
const services=require('./ops/services');
function sale(owner){
  const unavailable={available:false,reason:'AI 服务暂不可用，已暂停新购和续费。已付款订单仍可查询。'};
  if(process.env.MEMBERSHIP_SALES==='off'||!services.setting('sales').enabled)return {available:false,reason:'次数包暂停销售，已付款订单仍可查询。'};
  if(!['wechat','alipay'].some(c=>require('./payments').ready(c)))return {available:false,reason:'支付渠道暂不可用，已付款订单仍可查询。'};
  if(!services.listPlans().length)return {available:false,reason:'暂无在售次数包。'};
  if(services.paused('TRYON')||services.paused('RECOMMEND'))return unavailable;
  try{
    const n=control.integer;
    for(const kind of ['TRYON','RECOMMEND']){
      require('./ai-service').configured(kind);
      if(!n('QUOTA_'+kind+'_PER_DAY',1)||owner&&!control.quota(owner,kind))return {available:false,reason:'今日 AI 任务已达上限，购买套餐不能解除当天限制。'};
    }
    const ceiling=Math.max(3*n(process.env.AI_IMAGE_PROVIDER==='openrouter'?'AI_MAX_OPENROUTER_MICRO_USD':process.env.AI_IMAGE_PROVIDER==='builtin'?'AI_MAX_ALIYUN_MICRO_USD':'AI_MAX_LOCAL_MICRO_USD'),n('AI_MAX_OPENROUTER_MICRO_USD'),n('AI_MAX_ALIYUN_MICRO_USD'),n('AI_MAX_BAIDU_MICRO_USD'));
    const cost=db.prepare('SELECT coalesce(sum(reserved),0) total,coalesce(sum(CASE WHEN owner=? THEN reserved ELSE 0 END),0) mine FROM ai_usage WHERE budget_day=?').get(owner,control.day());
    if(!n('AI_MAX_CONCURRENCY',6)||!n('AI_MAX_OPERATIONS',12)||n('AI_MAX_ATTEMPTS_PER_OPERATION',16)<3||n('AI_MAX_OPERATION_MICRO_USD',1000000)<ceiling||
       cost.total+ceiling>n('AI_GLOBAL_DAILY_MICRO_USD')||cost.mine+ceiling>n('AI_USER_DAILY_MICRO_USD')||n('QUOTA_INSPECT_PER_DAY',30)<2||owner&&control.quota(owner,'INSPECT')<2)return unavailable;
    for(const kind of ['TRYON','RECOMMEND']){
      const recent=db.prepare("SELECT status,error,json_extract(result,'$.fallback') fallback FROM ai_operations WHERE kind=? AND updated_at>? AND status IN ('failed','done','unknown') ORDER BY updated_at DESC LIMIT 2").all(kind,Date.now()-300000);
      if(recent.length===2&&recent.every(r=>r.fallback||r.status==='unknown'||r.status==='failed'&&/不可用|超时|网络|上游|模型|供应商/.test(r.error)))return unavailable;
    }
    return {available:true};
  }catch{return unavailable;}
}
function requireSale(owner){const state=sale(owner);if(!state.available)throw b.fail(state.reason,503);}
function aiStatus(owner){
  const byKind={};
  for(const kind of ['TRYON','RECOMMEND']){
    try{
      services.requireTask(kind);
      require('./ai-service').configured(kind);
      byKind[kind]=control.quota(owner,kind)?control.budgetStatus(owner,kind):{available:false,reason:'今日任务已达上限'};
    }catch(e){byKind[kind]={available:false,reason:e.code==='SERVICE_PAUSED'?e.message:'AI 服务暂不可用'};}
  }
  const available=Object.values(byKind).some(k=>k.available);
  return {available,byKind,...(!available?{reason:byKind.TRYON.reason}:{})};
}
const info=()=>({operator:(process.env.SERVICE_OPERATOR||'').trim().slice(0,100),email:/^[\w.+-]+@[\w.-]+\.\w+$/.test(process.env.SUPPORT_EMAIL||'')?process.env.SUPPORT_EMAIL:'',cities:weather.cities()});
function message(value){
  if(typeof value!=='string'||!value.trim()||value.length>800)throw b.fail('请填写 1 至 800 字');
  return value.trim();
}
function install(app,login,route){
  app.get('/api/service-info',(req,res)=>res.json(info()));
  app.get('/api/weather',login,route(async(req,res)=>{
    if(req.query.lat!==undefined||req.query.lon!==undefined)return res.json(await weather.forecastLocation(req.query.lat,req.query.lon));
    return res.json(await weather.forecast(req.query.city));
  }));
  app.get('/api/usage',login,route((req,res)=>{
    const owner=req.userEmail,before=Number(req.query.before||Number.MAX_SAFE_INTEGER);
    if(!Number.isSafeInteger(before)||before<1)throw b.fail('页码无效');
    const rows=db.prepare('SELECT u.rowid cursor,u.operation_id operationId,u.cycle,u.status,u.created_at createdAt,a.kind FROM credit_usage u LEFT JOIN ai_operations a ON a.id=u.operation_id AND a.owner=u.owner WHERE u.owner=? AND u.generation=? AND u.rowid<? ORDER BY u.rowid DESC LIMIT 31').all(owner,auth.generation(owner),before);
    res.json({rows:rows.slice(0,30),next:rows.length>30?rows[29].cursor:null});
  }));
  app.get('/api/support',login,route((req,res)=>res.json({tickets:db.prepare('SELECT id,body,order_id orderId,created_at createdAt,reply FROM support WHERE owner=? ORDER BY created_at DESC LIMIT 50').all(req.userEmail)})));
  app.post('/api/support',login,route((req,res)=>{
    const owner=req.userEmail,order=req.body.orderId||null;
    if(order)b.owned(owner,order);
    if(db.prepare('SELECT count(*) n FROM support WHERE owner=? AND created_at>?').get(owner,Date.now()-86400000).n>=5)throw b.fail('24 小时内最多提交 5 条，请稍后查看回复',429);
    const id=randomUUID();
    db.prepare('INSERT INTO support(id,owner,body,order_id,created_at) VALUES(?,?,?,?,?)').run(id,owner,message(req.body.body),order,Date.now());
    res.status(201).json({id});
  }));
  const {operator,log}=require('./ops/access');
  app.get('/api/ops/support',operator,route((req,res)=>{
    const answered=req.query.state==='answered',before=Number(req.query.before||Number.MAX_SAFE_INTEGER);
    if(!Number.isSafeInteger(before)||before<=0)throw b.fail('页码无效');
    const list=db.prepare('SELECT rowid cursor,* FROM support WHERE reply IS '+(answered?'NOT ':'')+'NULL AND rowid<? ORDER BY rowid DESC LIMIT 51').all(before);
    const next=list.length>50?list[49].cursor:null;
    const tickets=list.slice(0,50).map(t=>({...t,owner:req.staff.role==='admin'?t.owner:require('./ops/reports').redact(t.owner)}));
    res.json({tickets,next});
  }));
  app.post('/api/ops/support/:id',operator,route((req,res)=>{
    require('./database').transaction(()=>{
    if(!db.prepare('UPDATE support SET reply=?,answered_at=? WHERE id=? AND reply IS NULL').run(message(req.body?.reply),Date.now(),req.params.id).changes)throw b.fail('反馈已处理或已移除',409);
    log(req.staff,'reply',req.params.id,'已答复');
    });
    res.json({ok:true});
  }));
}
module.exports={install,sale,requireSale,aiStatus};
