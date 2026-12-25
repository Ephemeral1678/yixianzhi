'use strict';
const {db}=require('../database');
const b=require('../billing');
const one=(sql,...args)=>db.prepare(sql).get(...args);
const all=(sql,...args)=>db.prepare(sql).all(...args);
const DAY=86400000;
const dateOf=t=>new Date(t+28800000).toISOString().slice(0,10);
function midnight(value){
  const ms=Date.parse(value+'T00:00:00+08:00');
  if(typeof value!=='string'||!/^20\d\d-\d\d-\d\d$/.test(value)||!Number.isFinite(ms)||dateOf(ms)!==value)throw b.fail('请输入有效的北京时间日期');
  return ms;
}
function range(query,now){
  const to=query.to??dateOf(now),from=query.from??dateOf(midnight(to)-6*DAY);
  const start=midnight(from),end=midnight(to)+DAY;
  if(end<=start||end-start>93*DAY||to>dateOf(now))throw b.fail('请选择不晚于今天且最多 93 天的日期范围');
  return {from,to,start,end};
}
// Count buyers over the full interval. A buyer can appear on multiple days.
function totals(start,end){
  const sum=one("SELECT coalesce(sum(price_fen),0) revenueFen,count(*) paid FROM orders WHERE status='paid' AND paid_at>=? AND paid_at<?",start,end);
  sum.buyers=one("SELECT count(*) n FROM (SELECT 1 FROM orders WHERE status='paid' AND paid_at>=? AND paid_at<? GROUP BY owner,generation)",start,end).n;
  sum.avgFen=sum.paid?Math.round(sum.revenueFen/sum.paid):null;
  return sum;
}
function overview(query,now=Date.now()){
  const {from,to,start,end}=range(query,now);
  const paid=" FROM orders WHERE status='paid' AND paid_at>=? AND paid_at<? ";
  const days=all("SELECT date(paid_at/1000,'unixepoch','+8 hours') day,sum(price_fen) revenueFen,count(*) paid"+paid+"GROUP BY day",start,end);
  const series=[];
  for(let d=start;d<end;d+=DAY){
    const day=dateOf(d);
    series.push(days.find(row=>row.day===day)||{day,revenueFen:0,paid:0});
  }
  const plans=all("SELECT json_extract(plan,'$.id') id,json_extract(plan,'$.name') name,sum(price_fen) revenueFen,count(*) paid,sum(json_extract(plan,'$.credits')) credits"+paid+"GROUP BY 1,2 ORDER BY revenueFen DESC",start,end);
  const channels=all("SELECT channel,sum(price_fen) revenueFen,count(*) paid"+paid+"GROUP BY channel ORDER BY revenueFen DESC",start,end);
  const tasks=all("SELECT kind,status,count(*) n FROM ai_operations WHERE created_at>=? AND created_at<? GROUP BY kind,status",start,end);
  const suppliers=all("SELECT provider,count(*) attempts,sum(reserved) reservedMicro,sum(status='unknown') unknown,sum(status='rejected') rejected FROM ai_usage WHERE budget_day BETWEEN ? AND ? GROUP BY provider ORDER BY reservedMicro DESC",from,to);
  const credits=all("SELECT status,count(*) n FROM credit_usage WHERE created_at>=? AND created_at<? GROUP BY status",start,end);
  const pending=one("SELECT count(*) orders FROM orders WHERE status='pending'");
  pending.issues=one('SELECT count(*) n FROM reconciliation WHERE resolved_at IS NULL').n;
  pending.support=one('SELECT count(*) n FROM support WHERE reply IS NULL').n;
  pending.running=one("SELECT count(*) n FROM ai_operations WHERE status IN ('queued','running')").n;
  const used=one('SELECT coalesce(sum(reserved),0) n FROM ai_usage WHERE budget_day=?',dateOf(now)).n;
  const limit=Number(process.env.AI_GLOBAL_DAILY_MICRO_USD);
  const budget={used,limit:Number.isSafeInteger(limit)&&limit>0?limit:0};
  const previousStart=start-(end-start);
  return {from,to,asOf:now,today:dateOf(now),series,totals:totals(start,end),
    previous:{...totals(previousStart,start),from:dateOf(previousStart),to:dateOf(start-1)},
    plans,channels,tasks,credits,suppliers,pending,budget,checkout:require('../checkout-records').summary(start,end)};
}
function redact(email){
  if(email.startsWith('deleted:'))return '已注销';
  return email.slice(0,1)+'***@'+(email.split('@')[1]||'***');
}
function orders(q,staff){
  const where=[],values=[];
  const {id='',owner='',status='',channel='',from='',to='',before='',basis='paid'}=q;
  if(!['created','paid'].includes(basis)||!['','paid','pending','closed'].includes(status)||!['','wechat','alipay'].includes(channel))throw b.fail('订单筛选条件无效');
  if(owner&&staff.role!=='admin')throw b.fail('仅管理员可按邮箱检索',403);
  for(const [field,value] of Object.entries({id,owner,status,channel})){
    if(typeof value!=='string'||value.length>320)throw b.fail('检索值无效');
    if(value){
      where.push(field==='id'||field==='owner'?'instr(lower('+field+'),lower(?))>0':field+'=?');
      values.push(value.trim());
    }
  }
  const when=basis==='paid'?'paid_at':'created_at';
  if(from&&to&&midnight(from)>midnight(to))throw b.fail('起始日期不能晚于结束日期');
  if(from){where.push(when+'>=?');values.push(midnight(from));}
  if(to){where.push(when+'<?');values.push(midnight(to)+DAY);}
  if(before){
    if(!Number.isSafeInteger(Number(before))||Number(before)<=0)throw b.fail('翻页参数无效');
    where.push('rowid<?');values.push(Number(before));
  }
  const limit=Math.min(500,Math.max(1,Number.parseInt(q.limit,10)||500));
  const list=all('SELECT rowid cursor,* FROM orders '+(where.length?'WHERE '+where.join(' AND '):'')+' ORDER BY rowid DESC LIMIT ?',...values,limit+1);
  const more=list.length>limit;
  if(more)list.pop();
  const rows=list.map(o=>({...b.view(o),owner:staff.role==='admin'&&!o.owner.startsWith('deleted:')?o.owner:redact(o.owner),
    ...(staff.role==='admin'?{tradeId:o.trade_id}:{})}));
  const issues=all('SELECT order_id,reason,updated_at FROM reconciliation WHERE resolved_at IS NULL ORDER BY updated_at DESC LIMIT 500');
  return {orders:rows,issues,next:more?list.at(-1).cursor:null};
}
module.exports={overview,orders,redact,midnight};
