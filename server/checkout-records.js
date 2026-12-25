'use strict';
const crypto=require('node:crypto');
const {db,transaction}=require('./database');
const {generation}=require('./auth');
const {fail}=require('./billing');
const services=require('./ops/services');
const pay=require('./payments');

function mode(owner,plans,channels,available){
  if(Object.values(channels).some(Boolean))return available?'live':'closed';
  if((process.env.PAYMENT_PREVIEW||'auto')!=='auto'||process.env.WX_MCH_ID||process.env.ALI_SELLER_ID||
    !plans.length||!services.setting('sales').enabled)return 'closed';
  const pending=db.prepare("SELECT 1 FROM orders WHERE owner=? AND generation=? AND status='pending' LIMIT 1").get(owner,generation(owner));
  return pending?'closed':'preview';
}
function view(row){
  return {id:row.id,channel:row.channel,plan:JSON.parse(row.plan),priceFen:row.price_fen,paidFen:0,createdAt:row.created_at};
}
function submit(owner,body={}){
  const {requestId,channel,planId,priceFen,credits}=body;
  if(typeof requestId!=='string'||!/^[-\w]{16,80}$/.test(requestId)||!['wechat','alipay'].includes(channel)||
    typeof planId!=='string'||!Number.isSafeInteger(priceFen)||!Number.isSafeInteger(credits)||
    Object.keys(body).some(k=>!['requestId','planId','priceFen','credits','channel'].includes(k)))throw fail('请重新选择次数包和付款方式');
  return transaction(()=>{
    const g=generation(owner);
    // Resolve a lost acknowledgement even after sales settings or prices change.
    const old=db.prepare('SELECT * FROM checkout_records WHERE owner=? AND generation=? AND request_id=?').get(owner,g,requestId);
    if(old){
      const receipt=view(old);
      if(receipt.plan.id!==planId||receipt.plan.credits!==credits||receipt.priceFen!==priceFen||receipt.channel!==channel)
        throw fail('确认内容已变化，请重新选择',409);
      return {receipt,reused:true};
    }
    const plans=services.listPlans();
    if(mode(owner,plans,{wechat:pay.ready('wechat'),alipay:pay.ready('alipay')},false)!=='preview')
      throw fail('收银台状态已变化，请刷新后重新选择',409,'CHECKOUT_CLOSED');
    const item=plans.find(p=>p.id===planId);
    if(!item||item.priceFen!==priceFen||item.credits!==credits)throw fail('次数包已调整，请刷新后重新选择',409,'PLAN_CHANGED');
    const at=Date.now();
    const used=db.prepare('SELECT count(*) n,coalesce(sum(created_at>?),0) minute FROM checkout_records WHERE owner=? AND generation=? AND created_at>?')
      .get(at-60000,owner,g,at-86400000);
    if(used.minute>=10||used.n>=60)throw fail('操作频繁，请稍后再试',429);
    const id='XP-'+crypto.randomBytes(10).toString('hex').toUpperCase();
    const snapshot={id:item.id,name:item.name,priceFen:item.priceFen,credits:item.credits};
    db.prepare('INSERT INTO checkout_records(id,owner,generation,request_id,channel,plan,price_fen,created_at) VALUES(?,?,?,?,?,?,?,?)')
      .run(id,owner,g,requestId,channel,JSON.stringify(snapshot),item.priceFen,at);
    return {receipt:{id,channel,plan:snapshot,priceFen:item.priceFen,paidFen:0,createdAt:at},reused:false};
  });
}
function mine(owner){
  return db.prepare('SELECT * FROM checkout_records WHERE owner=? AND generation=? ORDER BY seq DESC LIMIT 50').all(owner,generation(owner)).map(view);
}
function summary(start,end){
  return db.prepare('SELECT count(*) count,coalesce(sum(price_fen),0) selectedFen FROM checkout_records WHERE created_at>=? AND created_at<?').get(start,end);
}
function search(query,staff){
  const {midnight,redact}=require('./ops/reports');
  const {id='',owner='',channel='',from='',to='',before=''}=query;
  if(owner&&staff.role!=='admin')throw fail('仅管理员可按邮箱检索',403);
  if(typeof owner!=='string'||owner.length>320)throw fail('检索值无效');
  if(typeof id!=='string'||id.length>40||!['','alipay','wechat'].includes(channel))throw fail('查询条件无效');
  const where=[],args=[];
  if(id){where.push('instr(upper(id),upper(?))>0');args.push(id.trim());}
  if(owner){where.push('instr(lower(owner),lower(?))>0');args.push(owner.trim());}
  if(channel){where.push('channel=?');args.push(channel);}
  if(from&&to&&midnight(from)>midnight(to))throw fail('开始日期不能晚于结束日期');
  if(from){where.push('created_at>=?');args.push(midnight(from));}
  if(to){where.push('created_at<?');args.push(midnight(to)+86400000);}
  if(before){
    if(!Number.isSafeInteger(before)||before<=0)throw fail('翻页参数无效');
    where.push('seq<?');args.push(before);
  }
  const rows=db.prepare('SELECT * FROM checkout_records '+(where.length?'WHERE '+where.join(' AND '):'')+' ORDER BY seq DESC LIMIT 26').all(...args);
  return {records:rows.slice(0,25).map(row=>({...view(row),owner:staff.role==='admin'?row.owner:redact(row.owner)})),
    next:rows.length>25?rows[24].seq:null};
}
module.exports={mode,submit,mine,summary,search};
