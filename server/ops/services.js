'use strict';
const {db,transaction}=require('../database');
const {log}=require('./access');
const plans=require('../plans.json');
const names={TRYON:'真人试穿',RECOMMEND:'AI 搭配推荐',CUTOUT:'衣物去背景',INSPECT:'照片质检',VALIDATE:'试衣照检查',SPLIT:'多件拆图'};
const keys=new Map([['sales','销售总开关'],...plans.map(p=>['plan.'+p.id,p.name]),...Object.entries(names).map(([k,v])=>['ai.'+k,v])]);
const fail=(message,status=400,code)=>Object.assign(Error(message),{status,control:true,code});
function setting(key){
  const record=db.prepare('SELECT enabled,version,updated_at FROM ops_settings WHERE key=?').get(key);
  return {key,name:keys.get(key),enabled:record?!!record.enabled:true,version:record?.version||0,updatedAt:record?.updated_at||null};
}
function listed(plan){
  return !!plan&&plan.enabled!==false&&setting('plan.'+plan.id).enabled;
}
function listPlans(){return plans.filter(listed);}
function requirePlan(id){
  if(!listed(plans.find(p=>p.id===id)))throw fail('该次数包已下架，请刷新后选择其他次数包',409,'PLAN_OFF');
}
function paused(kind){
  if(!Object.hasOwn(names,kind))return null;
  if(!setting('ai.'+kind).enabled)return names[kind]+'已暂停，请稍后再试';
  if(['TRYON','CUTOUT'].includes(kind)&&!setting('ai.INSPECT').enabled)return '照片质检已暂停，暂时无法处理图片';
  return null;
}
function requireTask(kind){
  const reason=paused(kind);
  if(reason)throw fail(reason,503,'SERVICE_PAUSED');
}
function capabilities(){
  const data=require('../ai/local-gateway').capabilities();
  for(const kind of ['RECOMMEND','VALIDATE']){
    try{require('../ai-service').configured(kind);data[kind]={available:true,connectionVerified:false};}
    catch(e){data[kind]={available:false,reason:e.message,code:e.code||'AI_UNAVAILABLE',connectionVerified:false};}
  }
  for(const kind of Object.keys(data)){
    const reason=paused(kind);
    if(reason)data[kind]={available:false,reason,code:'SERVICE_PAUSED',connectionVerified:false};
  }
  return data;
}
function deployment(key){
  if(key==='sales')return process.env.MEMBERSHIP_SALES==='off'?'部署配置禁止销售':'';
  if(key.startsWith('plan.'))return plans.find(p=>'plan.'+p.id===key)?.enabled===false?'套餐配置已禁用':'';
  try{
    const kind=key.slice(3);
    require('../ai-service').configured(kind);
    if(!require('../ai-control').integer('QUOTA_'+kind+'_PER_DAY',1))return '每日限额为零';
    return '';
  }catch{return '模型或预算未配置';}
}
function catalog(){
  const pay=require('../payments');
  const channels={wechat:pay.ready('wechat'),alipay:pay.ready('alipay')};
  const sale=require('../experience').sale(null);
  const salesReason=sale.available?'':sale.reason;
  const services=[...keys.keys()].map(key=>{
    const value=setting(key),blocked=deployment(key);
    const plan=plans.find(p=>'plan.'+p.id===key);
    let reason=blocked||(!value.enabled?'运营已暂停':key.startsWith('ai.')?paused(key.slice(3)):salesReason);
    if(!reason&&key.startsWith('ai.')){
      const ctrl=require('../ai-control'),status=ctrl.budgetStatus(null,key.slice(3));
      if(!ctrl.integer('AI_MAX_OPERATIONS',12)||!ctrl.integer('AI_MAX_CONCURRENCY',6))reason='并发限额为零';
      else if(!status.available)reason=status.reason;
    }
    return {...value,blocked,ready:!reason,reason:reason||'',...(plan?{credits:plan.credits,priceFen:plan.priceFen}:{})};
  });
  return {services,channels,salesReason};
}
function change(staff,key,body){
  if(!keys.has(key))throw fail('服务不存在',404);
  const {enabled,version,reason}=body||{};
  if(typeof enabled!=='boolean'||!Number.isSafeInteger(version)||version<0||typeof reason!=='string'||!reason.trim()||reason.length>160)
    throw fail('请填写 1 至 160 字变更原因，核对状态和版本');
  return transaction(()=>{
    const old=setting(key);
    if(old.version!==version||old.enabled===enabled)throw fail('状态已变化，请刷新后核对',409,'OPS_CONFLICT');
    if(enabled&&deployment(key))throw fail('部署配置尚未启用该服务，无法上架',409,'DEPLOYMENT_DISABLED');
    db.prepare('INSERT INTO ops_settings(key,enabled,version,updated_at) VALUES(?,?,?,?) ON CONFLICT(key) DO UPDATE SET enabled=excluded.enabled,version=excluded.version,updated_at=excluded.updated_at')
      .run(key,Number(enabled),version+1,Date.now());
    log(staff,'switch',key,reason.trim(),Number(old.enabled),Number(enabled));
    return setting(key);
  });
}
module.exports={setting,listed,listPlans,requirePlan,paused,requireTask,capabilities,catalog,change,keys};
