const {sale,requireSale,aiStatus}=require('./experience');
const express=require('express'),crypto=require('node:crypto'),path=require('node:path');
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
function reconcile({date,channel,rows}){
  const start=Date.parse(date+'T00:00:00+08:00');
  if(!/^\d{4}-\d\d-\d\d$/.test(date)||!Number.isFinite(start)||!['wechat','alipay'].includes(channel)||!Array.isArray(rows)||rows.length>10000)throw b.fail('请检查账单日期、渠道和明细');
  return transaction(()=>{
    const seen=new Set(),issues=[];
    function report(id,reason){b.anomaly(id,reason);issues.push({id,reason});}
    for(const row of rows){
      if(!/^[0-9a-f]{32}$/.test(row?.id)||seen.has(row.id)||!Number.isSafeInteger(row.priceFen)||row.priceFen<1||typeof row.tradeId!=='string'||!row.tradeId)throw b.fail('账单项目格式错误或重复');
      seen.add(row.id);
      const o=b.get(row.id);
      if(!o||o.channel!==channel)report(row.id,'账单中有未知订单');
      else if(o.status!=='paid'||o.trade_id!==row.tradeId||o.price_fen!==row.priceFen||o.paid_at<start||o.paid_at>=start+86400000)report(o.id,'账单与本地支付明细不一致');
      else if(!db.prepare('SELECT 1 FROM subscriptions WHERE order_id=?').get(o.id))report(o.id,'已支付但未发放权益');
      else db.prepare('UPDATE reconciliation SET resolved_at=? WHERE order_id=?').run(Date.now(),o.id);
    }
    for(const o of db.prepare("SELECT id FROM orders WHERE channel=? AND status='paid' AND paid_at>=? AND paid_at<?").all(channel,start,start+86400000))if(!seen.has(o.id))report(o.id,'本地已支付，渠道账单缺失');
    b.audit(null,'bill_import',JSON.stringify({date,channel,count:rows.length,issues:issues.length}));
    return {checked:rows.length,issues};
  });
}
function admin(req,res,next){
  const expected=process.env.ADMIN_TOKEN||'',token=(req.get('Authorization')||'').match(/^Bearer (.+)$/)?.[1]||'';
  if(expected.length<24||Buffer.byteLength(token)!==Buffer.byteLength(expected)||!crypto.timingSafeEqual(Buffer.from(expected),Buffer.from(token)))return res.sendStatus(403);
  next();
}
function install(app,login){
  app.get('/api/membership',login,api((req,res)=>res.json({account:b.account(req.userEmail),
    plans:b.plans.filter(p=>p.enabled!==false),channels:channels(),sale:sale(req.userEmail),ai:aiStatus(req.userEmail)})));
  app.get('/api/orders',login,api((req,res)=>{
    const owner=req.userEmail,g=require('./auth').generation(owner);
    const orders=db.prepare('SELECT * FROM orders WHERE owner=? AND generation=? ORDER BY created_at DESC').all(owner,g);
    res.json({orders:orders.map(b.view),account:b.account(owner),channels:channels(),sale:sale(req.userEmail),ai:aiStatus(req.userEmail)});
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
    const args=await pay.checkout(o);
    if(b.owned(req.userEmail,o.id).status!=='pending')throw b.fail('请刷新订单状态',409);
    res.json(args);
  }));
  app.post('/api/orders/:id/check',login,api(async(req,res)=>{
    const o=b.owned(req.userEmail,req.params.id);
    if(o.status==='pending'&&Date.now()-(o.checked_at||0)>2500)await check(o,'customer');
    res.json({order:b.view(b.owned(req.userEmail,o.id)),account:b.account(req.userEmail)});
  }));
  app.get('/ops',(req,res)=>res.set('Cache-Control','no-store').sendFile(path.join(__dirname,'ops.html')));
  app.use('/api/ops',admin);
  app.get('/api/ops/orders',api((req,res)=>{
    const {id='',owner='',status='',from='',to=''}=req.query;
    const where=[],args=[];
    for(const [name,value] of Object.entries({id,owner,status})){
      if(value){where.push(name+'=?');args.push(String(value));}
    }
    for(const [value,op] of [[from,'>='],[to,'<']])if(value){
      const time=Date.parse(value+'T00:00:00+08:00');
      if(!Number.isFinite(time))throw b.fail('日期无效');
      where.push('paid_at'+op+'?');args.push(time+(op==='<'?86400000:0));
    }
    const list=db.prepare('SELECT * FROM orders '+(where.length?'WHERE '+where.join(' AND '):'')+' ORDER BY created_at DESC LIMIT 500').all(...args);
    res.json({orders:list.map(o=>({...b.view(o),owner:o.owner,tradeId:o.trade_id})),issues:db.prepare('SELECT * FROM reconciliation WHERE resolved_at IS NULL ORDER BY updated_at DESC LIMIT 500').all()});
  }));
  app.post('/api/ops/reconcile',api((req,res)=>res.json(reconcile(req.body))));
  app.post('/api/ops/orders/:id/:action',api(async(req,res)=>{
    const {id,action}=req.params;
    if(!['check','reissue'].includes(action))throw b.fail('操作无效');
    b.audit(id,'admin_'+action);
    const o=await check(b.get(id),'admin_'+action);
    if(action==='reissue'&&!db.prepare('SELECT 1 FROM subscriptions WHERE order_id=?').get(id))throw b.fail('尚无已付款凭据，未补发',409);
    res.json(b.view(o));
  }));
}
module.exports={router,install,check,sweep,reconcile,admin};
