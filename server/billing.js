const crypto = require('node:crypto');
const {db,transaction} = require('./database');
const auth = require('./auth');
const plans = require('./plans.json');
const day = 86400000, zone = 8*3600000;
const midnight = t => Math.floor((t+zone)/day)*day-zone;
const fail = (message,status=400,code) => Object.assign(Error(message),{status,code,control:true});
const get = id => db.prepare('SELECT * FROM orders WHERE id=?').get(id);
const audit = (id,event,detail='') => db.prepare('INSERT INTO billing_events(order_id,event,detail,created_at) VALUES(?,?,?,?)').run(id,event,detail,Date.now());
function anomaly(id,reason){
  db.prepare('INSERT OR REPLACE INTO reconciliation VALUES(?,?,?,NULL)').run(id,reason,Date.now());
}
if(new Set(plans.map(p=>p.id)).size!==plans.length || plans.some(p=>!/^[a-z0-9_-]{1,32}$/.test(p.id)||!p.name||
  ![p.credits,p.months,p.priceFen].every(n=>Number.isSafeInteger(n)&&n>0)||p.months>12||p.priceFen>10000000)) throw Error('套餐配置无效');
function plusMonths(start,months){
  const d=new Date(start+zone), date=d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth()+months);
  const last=new Date(d);last.setUTCMonth(last.getUTCMonth()+1,0);
  d.setUTCDate(Math.min(date,last.getUTCDate()));
  return +d-zone;
}
function account(owner,now=Date.now()){
  const g=auth.generation(owner);
  const periods=db.prepare('SELECT s.*,o.plan FROM subscriptions s JOIN orders o ON s.order_id=o.id WHERE s.owner=? AND s.generation=? ORDER BY s.starts_at DESC').all(owner,g);
  const active=periods.find(p=>p.starts_at<=now&&now<p.ends_at);
  const first=Date.parse(db.prepare('SELECT created_at FROM users WHERE email=?').get(owner).created_at);
  const trialEnds=midnight(first)+3*day;
  const trial=!periods.length && now<trialEnds;
  const period=active?.order_id || 'trial-'+midnight(now);
  const limit=active?.credits || (trial?3:0);
  const counts=db.prepare("SELECT count(*) total,count(CASE WHEN status='held' THEN 1 END) held FROM credit_usage WHERE owner=? AND generation=? AND period=? AND status!='released'").get(owner,g,period);
  return {type:active?'member':trial?'trial':periods.length?'expired':'free',plan:active?JSON.parse(active.plan):null,
    period,limit,remaining:Math.max(0,limit-counts.total),held:counts.held,
    startsAt:active?.starts_at??periods[0]?.starts_at??first,endsAt:active?.ends_at??periods[0]?.ends_at??trialEnds,
    renewals:periods.filter(p=>p.starts_at>now).reverse().map(p=>({name:JSON.parse(p.plan).name,startsAt:p.starts_at,endsAt:p.ends_at}))};
}
function availablePeriod(owner,kind){
  if(!['TRYON','RECOMMEND'].includes(kind))return null;
  const a=account(owner);
  if(!a.remaining)throw fail(a.held?'有任务正在处理，失败会退回次数':a.type==='trial'?'今日试用已用完，明天恢复':a.type==='free'?'试用已结束，仍可查看以前的结果':'本期次数已用完，请查看会员中心',429,'MEMBERSHIP_LIMIT');
  return a.period;
}
function reserve(owner,g,op,cycle,period){
  if(!period)return;
  db.prepare("INSERT INTO credit_usage VALUES(?,?,?,?,?,'held',?)").run(op,cycle,owner,g,period,Date.now());
}
function settle(op,cycle,success){
  db.prepare("UPDATE credit_usage SET status=? WHERE operation_id=? AND cycle=? AND status='held'").run(success?'used':'released',op,cycle);
}
function view(o){
  return {id:o.id,plan:JSON.parse(o.plan),priceFen:o.price_fen,channel:o.channel,status:o.status,createdAt:o.created_at,paidAt:o.paid_at};
}
function owned(owner,id){
  const o=get(id);
  if(!o||o.owner!==owner||o.generation!==auth.generation(owner))throw fail('订单不存在',404);
  return o;
}
function create(owner,{planId,channel,requestId,priceFen}){
  const g=auth.generation(owner);
  if(!['wechat','alipay'].includes(channel)||typeof requestId!=='string'||!/^[-\w]{8,80}$/.test(requestId)) throw fail('订单参数无效');
  const prior=db.prepare('SELECT * FROM orders WHERE owner=? AND generation=? AND request_id=?').get(owner,g,requestId);
  if(prior){
    if(prior.channel!==channel||JSON.parse(prior.plan).id!==planId||prior.price_fen!==priceFen)throw fail('下单参数已改变',409);
    return prior;
  }
  const plan=plans.find(p=>p.id===planId&&p.enabled!==false);
  if(!plan||plan.priceFen!==priceFen)throw fail('套餐已调整，请刷新后确认',409);
  const recent=db.prepare("SELECT * FROM orders WHERE owner=? AND generation=? AND status='pending' AND created_at>?").all(owner,g,Date.now()-3600000);
  if(recent.length>=10)throw fail('待支付订单过多，请先查看我的订单',429);
  const id=crypto.randomBytes(16).toString('hex');
  db.prepare('INSERT INTO orders(id,owner,generation,request_id,channel,plan,price_fen,created_at) VALUES(?,?,?,?,?,?,?,?)').run(id,owner,g,requestId,channel,JSON.stringify(plan),plan.priceFen,Date.now());
  return get(id);
}
// Only authenticated provider responses enter this transaction. Never accept an App result as proof.
function grant(proof,source){
  return transaction(()=>{
    const o=get(proof.id);
    if(!o||proof.channel!==o.channel||proof.priceFen!==o.price_fen||proof.currency!=='CNY'||!proof.success||
       typeof proof.tradeId!=='string'||!/^[-\w]{1,100}$/.test(proof.tradeId)) throw fail('支付凭据与订单不符',409);
    auth.requireGeneration(o.owner,o.generation);
    if((o.trade_id&&o.trade_id!==proof.tradeId)||db.prepare('SELECT 1 FROM orders WHERE channel=? AND trade_id=? AND id!=?').get(o.channel,proof.tradeId,o.id))throw fail('交易流水冲突',409);
    const now=Date.now(),plan=JSON.parse(o.plan);
    db.prepare('INSERT OR IGNORE INTO payment_receipts VALUES(?,?,?,?)').run(o.id,proof.tradeId,source,now);
    db.prepare("UPDATE orders SET status='paid',trade_id=?,paid_at=coalesce(paid_at,?) WHERE id=?").run(proof.tradeId,Number.isFinite(proof.paidAt)?proof.paidAt:now,o.id);
    if(!db.prepare('SELECT 1 FROM subscriptions WHERE order_id=?').get(o.id)){
      const a=account(o.owner,now);
      let start=now;
      if(a.type==='member'){
        if(!a.remaining&&!a.held&&!a.renewals.length)db.prepare('UPDATE subscriptions SET ends_at=? WHERE order_id=?').run(now,a.period);
        else start=a.renewals.at(-1)?.endsAt||a.endsAt;
      }
      db.prepare('INSERT INTO subscriptions VALUES(?,?,?,?,?,?)').run(o.id,o.owner,o.generation,start,plusMonths(start,plan.months),plan.credits);
      audit(o.id,'granted',source);
    }
    db.prepare('UPDATE reconciliation SET resolved_at=? WHERE order_id=? AND resolved_at IS NULL').run(now,o.id);
    return get(o.id);
  });
}
function remove(owner){
  db.prepare('DELETE FROM credit_usage WHERE owner=?').run(owner);
  const alias='deleted:'+crypto.randomUUID();
  for(const table of ['orders','subscriptions'])db.prepare('UPDATE '+table+' SET owner=? WHERE owner=?').run(alias,owner);
}
module.exports={plans,account,availablePeriod,reserve,settle,view,owned,create,grant,remove,fail,get,audit,anomaly,midnight,plusMonths};
