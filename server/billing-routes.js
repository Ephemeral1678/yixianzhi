const {sale,requireSale,aiStatus}=require('./experience');
const express=require('express'),services=require('./ops/services'),access=require('./ops/access');
const b=require('./billing'),pay=require('./payments'),{db,transaction}=require('./database');
const router=express.Router();
const api=fn=>(req,res,next)=>Promise.resolve().then(()=>fn(req,res)).catch(next);
const channels=()=>Object.fromEntries(['wechat','alipay'].map(c=>[c,pay.ready(c)]));
function callback(channel){
  return (req,res)=>{
    try{
      if(typeof req.body!=='string')throw b.fail('格式无效');
      const proof=channel==='wechat'?pay.wechatNotice(req.headers,req.body):pay.alipayNotice(req.body);
      try{b.grant(proof,'callback');}
      catch(e){if(b.get(proof.id))b.anomaly(proof.id,'支付通知与订单或账号不符');throw e;}
      if(channel==='wechat')return res.status(204).end();
      res.type('text').send('success');
    }catch(e){
      b.audit(null,'notification_rejected',channel);
      console.warn('payment_notification_rejected',channel);
      res.status(400).type('text').send('failure');
    }
  };
}
router.post('/api/payments/wechat',express.text({type:'application/json',limit:'64kb'}),callback('wechat'));
router.post('/api/payments/alipay',express.text({type:'application/x-www-form-urlencoded',limit:'64kb'}),callback('alipay'));

const lookups=new Map();
async function check(o,source){
  if(!o)throw b.fail('订单不存在',404);
  if(lookups.has(o.id))return lookups.get(o.id);
  const task=(async()=>{
    db.prepare('UPDATE orders SET checked_at=? WHERE id=?').run(Date.now(),o.id);
    const proof=await pay.query(o);
    if(proof.id!==o.id||proof.channel!==o.channel)throw b.fail('查单结果不符',409);
    if(proof.success)return b.grant(proof,source);
    if(o.status==='paid')b.anomaly(o.id,'支付渠道与本地状态不一致');
    if(proof.closed)db.prepare("UPDATE orders SET status='closed' WHERE id=? AND status='pending'").run(o.id);
    return b.get(o.id);
  })();
  lookups.set(o.id,task);
  try{return await task;}
  catch(e){if(e.status===409)b.anomaly(o.id,'渠道流水或金额不一致');throw e;}
  finally{lookups.delete(o.id);}
}
async function sweep(){
  const now=Date.now();
  const orders=db.prepare("SELECT * FROM orders WHERE status='pending' AND created_at BETWEEN ? AND ? AND coalesce(checked_at,0)<? AND owner NOT LIKE 'deleted:%' ORDER BY coalesce(checked_at,0) LIMIT 15").all(now-7*86400000,now-30000,now-300000);
  for(const o of orders)if(pay.ready(o.channel)){
    try{await check(o,'scheduled');}catch{console.warn('payment_lookup_deferred',o.id);}
  }
}
// Import normalized merchant bill rows. An uploaded file can flag discrepancies, never grant credits.
function reconcile({date,channel,rows}={}){
  const start=require('./ops/reports').midnight(date);
  if(start>Date.now()||!['wechat','alipay'].includes(channel)||!Array.isArray(rows)||rows.length>10000)throw b.fail('请检查账单日期、渠道和明细');
  return transaction(()=>{
    const seen=new Set(),issues=[];
    function report(id,reason){b.anomaly(id,reason);issues.push({id,reason});}
    for(const row of rows){
      if(!/^[0-9a-f]{32}$/.test(row?.id)||seen.has(row.id)||!Number.isSafeInteger(row.priceFen)||row.priceFen<1||typeof row.tradeId!=='string'||!/^[-\w]{1,100}$/.test(row.tradeId))throw b.fail('账单项目格式错误或重复');
      seen.add(row.id);
      const o=b.get(row.id);
      if(!o||o.channel!==channel)report(row.id,'账单中有未知订单');
      else if(o.status!=='paid'||o.trade_id!==row.tradeId||o.price_fen!==row.priceFen||o.paid_at<start||o.paid_at>=start+86400000)report(o.id,'账单与本地支付明细不一致');
      else if(!db.prepare('SELECT 1 FROM subscriptions WHERE order_id=?').get(o.id))report(o.id,'已支付但未发放权益');
      else db.prepare('UPDATE reconciliation SET resolved_at=? WHERE order_id=?').run(Date.now(),o.id);
    }
    const matched=rows.length-issues.length;
    const local=db.prepare("SELECT id FROM orders WHERE channel=? AND status='paid' AND paid_at>=? AND paid_at<?").all(channel,start,start+86400000);
    for(const o of local)if(!seen.has(o.id))report(o.id,'本地已支付，渠道账单缺失');
    b.audit(null,'bill_import',JSON.stringify({date,channel,count:rows.length,issues:issues.length}));
    return {checked:rows.length,localPaid:local.length,matched,issues};
  });
}
const preview=require('./checkout-records');
function install(app,login){
  app.post('/api/checkout-records',login,api((req,res)=>{
    const {receipt,reused}=preview.submit(req.userEmail,req.body);
    res.status(reused?200:201).json({receipt});
  }));
  app.get('/api/checkout-records',login,api((req,res)=>res.json({records:preview.mine(req.userEmail)})));
  app.get('/api/membership',login,api((req,res)=>{
    const owner=req.userEmail,plans=services.listPlans(),gateways=channels(),state=sale(owner);
    const checkoutMode=preview.mode(owner,plans,gateways,state.available);
    res.json({account:b.account(owner),plans,channels:gateways,sale:state,ai:aiStatus(owner),checkoutMode,canRecordCheckout:checkoutMode==='preview'});
  }));
  app.get('/api/orders',login,api((req,res)=>{
    const owner=req.userEmail,g=require('./auth').generation(owner);
    const orders=db.prepare('SELECT * FROM orders WHERE owner=? AND generation=? ORDER BY created_at DESC').all(owner,g);
    const gateways=channels();
    const checkoutRecords=Object.values(gateways).some(Boolean)?[]:preview.mine(owner);
    res.json({checkoutRecords,orders:orders.map(o=>({...b.view(o),listed:services.listed(b.plans.find(p=>p.id===JSON.parse(o.plan).id))})),account:b.account(owner),channels:gateways,sale:sale(req.userEmail),ai:aiStatus(req.userEmail)});
  }));
  app.post('/api/orders',login,api((req,res)=>{
    requireSale(req.userEmail);
    pay.requireReady(req.body.channel);
    const o=transaction(()=>b.create(req.userEmail,req.body));
    res.status(201).json(b.view(o));
  }));
  app.post('/api/orders/:id/pay',login,api(async(req,res)=>{
    const o=b.owned(req.userEmail,req.params.id);
    requireSale(req.userEmail);
    services.requirePlan(JSON.parse(o.plan).id);
    const args=await pay.checkout(o);
    services.requirePlan(JSON.parse(o.plan).id);
    requireSale(req.userEmail);
    if(b.owned(req.userEmail,o.id).status!=='pending')throw b.fail('请刷新订单状态',409);
    res.json(args);
  }));
  app.post('/api/orders/:id/check',login,api(async(req,res)=>{
    const o=b.owned(req.userEmail,req.params.id);
    if(o.status==='pending'&&Date.now()-(o.checked_at||0)>2500)await check(o,'customer');
    res.json({order:b.view(b.owned(req.userEmail,o.id)),account:b.account(req.userEmail)});
  }));
  require('./ops/routes').install(app,api);
  app.post('/api/ops/reconcile',access.admin,api((req,res)=>res.json(transaction(()=>{
    const outcome=reconcile(req.body);access.log(req.staff,'reconcile',req.body.channel+' '+req.body.date,'渠道 '+outcome.checked+' 笔，本地已支付 '+outcome.localPaid+' 笔，匹配 '+outcome.matched+' 笔，差异 '+outcome.issues.length+' 项');return outcome;
  }))));
  app.post('/api/ops/orders/:id/:action',access.admin,api(async(req,res)=>{
    const {id,action}=req.params;
    if(!['check','reissue'].includes(action))throw b.fail('操作无效');
    if(!/^[0-9a-f]{32}$/.test(id)||!b.get(id))throw b.fail('订单不存在',404);
    transaction(()=>{b.audit(id,'admin_'+action);access.log(req.staff,action,id,'请求渠道核验');});
    const o=await check(b.get(id),'admin_'+action);
    if(action==='reissue'&&!db.prepare('SELECT 1 FROM subscriptions WHERE order_id=?').get(id))throw b.fail('尚无已付款凭据，未补发',409);
    res.json(b.view(o));
  }));
}
module.exports={router,install,check,sweep,reconcile};
