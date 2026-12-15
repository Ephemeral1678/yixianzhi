const {db}=require('./database'),b=require('./billing'),auth=require('./auth'),control=require('./ai-control');
const weather=require('./weather'),{randomUUID}=require('node:crypto');
function sale(owner){
  const unavailable={available:false,reason:'AI 服务暂不可用，已暂停新购和续费。已付款订单仍可查询。'};
  if(process.env.MEMBERSHIP_SALES==='off')return unavailable;
  try{
    const n=control.integer;
    for(const kind of ['TRYON','RECOMMEND']){
      require('./ai-service').configured(kind);
      if(!control.quota(owner,kind))return {available:false,reason:'今日 AI 任务已达上限，购买套餐不能解除当天限制。'};
    }
    const ceiling=Math.max(3*n(process.env.AI_IMAGE_PROVIDER==='openrouter'?'AI_MAX_OPENROUTER_MICRO_USD':process.env.AI_IMAGE_PROVIDER==='builtin'?'AI_MAX_ALIYUN_MICRO_USD':'AI_MAX_LOCAL_MICRO_USD'),n('AI_MAX_OPENROUTER_MICRO_USD'),n('AI_MAX_ALIYUN_MICRO_USD'),n('AI_MAX_BAIDU_MICRO_USD'));
    const cost=db.prepare('SELECT coalesce(sum(reserved),0) total,coalesce(sum(CASE WHEN owner=? THEN reserved ELSE 0 END),0) mine FROM ai_usage WHERE budget_day=?').get(owner,control.day());
    if(!n('AI_MAX_CONCURRENCY',6)||!n('AI_MAX_OPERATIONS',12)||n('AI_MAX_ATTEMPTS_PER_OPERATION',16)<3||n('AI_MAX_OPERATION_MICRO_USD',1000000)<ceiling||
       cost.total+ceiling>n('AI_GLOBAL_DAILY_MICRO_USD')||cost.mine+ceiling>n('AI_USER_DAILY_MICRO_USD')||control.quota(owner,'INSPECT')<2)return unavailable;
    for(const kind of ['TRYON','RECOMMEND']){
      const recent=db.prepare("SELECT status,error,json_extract(result,'$.fallback') fallback FROM ai_operations WHERE kind=? AND updated_at>? AND status IN ('failed','done','unknown') ORDER BY updated_at DESC LIMIT 2").all(kind,Date.now()-300000);
      if(recent.length===2&&recent.every(r=>r.fallback||r.status==='unknown'||r.status==='failed'&&/不可用|超时|网络|上游|模型|供应商/.test(r.error)))return unavailable;
    }
    return {available:true};
  }catch{return unavailable;}
}
function requireSale(owner){const state=sale(owner);if(!state.available)throw b.fail(state.reason,503);}
function aiStatus(owner){
  try{
    const ai=require('./ai-service');
    for(const kind of ['TRYON','RECOMMEND']){
      ai.configured(kind);
      const status=control.budgetStatus(owner,kind);
      if(!status.available)return status;
    }
    return {available:true};
  }catch(e){return {available:false,reason:'AI 服务暂不可用'};}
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
  // Registered after billing's /api/ops authentication. Keep an explicit guard here too.
  const admin=require('./billing-routes').admin;
  app.get('/api/ops/support',admin,route((req,res)=>res.json({tickets:db.prepare('SELECT * FROM support WHERE reply IS NULL ORDER BY created_at LIMIT 100').all()})));
  app.post('/api/ops/support/:id',admin,route((req,res)=>{
    if(!db.prepare('UPDATE support SET reply=?,answered_at=? WHERE id=? AND reply IS NULL').run(message(req.body.reply),Date.now(),req.params.id).changes)throw b.fail('反馈已处理或已移除',409);
    res.json({ok:true});
  }));
}
module.exports={install,sale,requireSale,aiStatus};
