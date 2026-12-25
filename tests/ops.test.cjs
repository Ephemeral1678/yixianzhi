'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const folder=fs.mkdtempSync(path.join(os.tmpdir(),'yxz-ops-'));
const admin=crypto.randomUUID(),operator=crypto.randomUUID(),viewer=crypto.randomUUID();
const accounts=[{name:'ops',role:'operator',token:operator},{name:'finance',role:'viewer',token:viewer}];
Object.assign(process.env,{NODE_ENV:'test',DATA_DIR:folder,AUTH_SECRET:crypto.randomUUID(),ADMIN_TOKEN:admin,
 OPS_ACCOUNTS_JSON:JSON.stringify(accounts),MEMBERSHIP_SALES:'on',AI_IMAGE_PROVIDER:'openrouter',
 OPENROUTER_API_KEY:'fixture',OPENROUTER_INSPECT_MODEL:'check',OPENROUTER_TRYON_MODEL:'try',
 AI_GLOBAL_DAILY_MICRO_USD:'10000',AI_USER_DAILY_MICRO_USD:'1000',AI_MAX_OPENROUTER_MICRO_USD:'100',
 DM_ACCESS_KEY_ID:'',DM_ACCESS_KEY_SECRET:'',DASHSCOPE_API_KEY:''});
const app=require('../server/server'),{db,ensureUser}=require('../server/database'),auth=require('../server/auth');
const b=require('../server/billing'),control=require('../server/ai-control'),pay=require('../server/payments'),svc=require('../server/ops/services');
const network=global.fetch;
let base,server;
global.fetch=(url,opts)=>{if(!String(url).startsWith(base+'/'))throw Error('External traffic blocked');return network(url,opts);};
pay.ready=()=>true;pay.requireReady=()=>{};
pay.query=pay.checkout=async()=>{throw Error('unexpected payment call');};
test.before(async()=>{server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));base='http://127.0.0.1:'+server.address().port;});
test.after(()=>{server.close();db.close();fs.rmSync(folder,{recursive:true,force:true});});
function user(){
  const email=crypto.randomUUID()+'@example.com';ensureUser(email);control.setConsent(email,'ai_processing',true);
  const token=crypto.randomBytes(32).toString('base64url');
  db.prepare('INSERT INTO sessions VALUES(?,?,?,?)').run(crypto.createHash('sha256').update(token).digest('hex'),email,auth.generation(email),Date.now()+60000);
  return {email,token};
}
function api(path,token,body){
  return fetch(base+'/api/'+path,{method:body?'POST':'GET',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(body)});
}
const data=async(path,token,body,status=200)=>{
  const res=await api(path,token,body);const value=await res.json();
  assert.equal(res.status,status,JSON.stringify(value).slice(0,190));return value;
};
const opts=()=>({planId:'basic',priceFen:1500,channel:'alipay',requestId:crypto.randomUUID()});
const proof=o=>({id:o.id,tradeId:crypto.randomUUID(),channel:o.channel,success:true,priceFen:o.price_fen,currency:'CNY'});
const change=(key,enabled,token=operator)=>data('ops/services/'+key,token,{version:svc.setting(key).version,enabled,reason:'测试变更'});
test('后台只提供登录壳和独立资源，拒绝用户令牌、重复凭证、角色越权及读取源码',async()=>{
  const page=await fetch(base+'/ops');
  assert.equal(page.status,200);assert.match(page.headers.get('Content-Security-Policy'),/frame-ancestors 'none'/);
  assert.match(page.headers.get('Cache-Control'),/no-store/);assert.ok(!(await page.text()).includes(admin));
  for(const route of ['/ops/access.js','/ops/services.js','/ops/schema.sql','/server/ops.html'])assert.equal((await fetch(base+route)).status,404);
  assert.equal((await api('ops/session',user().token)).status,403);
  assert.equal((await data('ops/session',operator)).role,'operator');
  assert.equal((await data('ops/session',viewer)).name,'finance');
  assert.equal((await api('ops/overview',viewer)).status,200);
  for(const path of ['ops/orders','ops/support','ops/audit','admin/stats'])assert.equal((await api(path,viewer)).status,403);
  for(const path of ['ops/orders/unknown/check','ops/orders/unknown/reissue','ops/reconcile'])assert.equal((await api(path,operator,{})).status,403);
  assert.equal((await api('ops/services/sales',viewer,{})).status,403);
  try{
    process.env.OPS_ACCOUNTS_JSON=JSON.stringify([...accounts,{name:'duplicate',role:'admin',token:operator}]);
    assert.equal((await api('ops/session',operator)).status,403);
  }finally{process.env.OPS_ACCOUNTS_JSON=JSON.stringify(accounts);}
});
test('按支付自然日归集，跨午夜去重，保留已注销账号收入，排除待支付与区间外交易',async()=>{
  const a=user(),other=user(),start=Date.parse('2025-02-01T00:00:00+08:00'),day=86400000;
  for(const [u,delta] of [[a,-1],[a,0],[a,day-1],[a,day],[other,day],[a,3*day]]){
    const o=b.create(u.email,opts());b.grant({...proof(o),paidAt:start+delta},'test');
  }
  b.remove(other.email);b.create(a.email,opts());
  const q='from=2025-02-01&to=2025-02-03';
  const r=await data('ops/overview?'+q,viewer);
  assert.deepEqual(r.totals,{revenueFen:6000,paid:4,buyers:2,avgFen:1500});
  assert.deepEqual(r.series.map(s=>s.paid),[2,2,0]);assert.equal(r.previous.paid,1);
  assert.equal(r.plans[0].credits,200);assert.equal(r.channels[0].revenueFen,6000);
  assert.ok(!JSON.stringify(r).includes('@example.com'));
  const list=await data('ops/orders?'+q,operator);
  assert.equal(list.orders.length,4);assert.ok(list.orders.some(x=>x.owner==='已注销'));
  assert.ok(!JSON.stringify(list).includes(a.email));assert.ok(!('tradeId' in list.orders[0]));
  await data('ops/orders/search',operator,{owner:a.email},403);
  const first=await data('ops/orders/search',admin,{owner:a.email,limit:2});
  const second=await data('ops/orders/search',admin,{owner:a.email,limit:2,before:first.next});
  assert.equal(new Set([...first.orders,...second.orders].map(o=>o.id)).size,4);
  assert.ok(first.orders.every(o=>o.owner===a.email));
  for(const query of ['from=2025-02-29&to=2025-03-01','from=2025-01-01&to=2025-04-09','from=2025-01-03&to=2025-01-02','to=2099-01-01'])
    await data('ops/overview?'+query,admin,undefined,400);
});
test('两人同时改开关只有一次生效，写操作有审计，部署硬开关不可绕过',async()=>{
  const path='ops/services/sales';
  await data(path,admin,{version:0,enabled:false,reason:'  '},400);
  const responses=await Promise.all([admin,operator].map(key=>api(path,key,{version:0,enabled:false,reason:'维护'})));
  assert.deepEqual(responses.map(r=>r.status).sort(),[200,409]);
  assert.equal(svc.setting('sales').version,1);
  const changes=(await data('ops/audit',operator)).entries.filter(x=>x.subject==='sales');
  assert.equal(changes.length,1);assert.equal(changes[0].before_value,1);assert.equal(changes[0].after_value,0);
  assert.equal(changes[0].reason,'维护');
  try{
    process.env.MEMBERSHIP_SALES='off';
    await data(path,admin,{version:1,enabled:true,reason:'尝试上架'},409);
    assert.equal(svc.setting('sales').version,1);
  }finally{process.env.MEMBERSHIP_SALES='on';await change('sales',true);}
  await data('ops/services/ai.UNKNOWN',operator,{version:0,enabled:false,reason:'测试'},404);
  assert.equal(db.prepare('PRAGMA user_version').get().user_version,8);
});
test('下架拦住新购、旧单和已发起但尚未返回的支付参数，仍能确认到账且不重复发放',async()=>{
  const u=user(),o=b.create(u.email,opts()),url='orders/'+o.id;
  let release,started;
  const inFlight=new Promise(resolve=>started=resolve);
  pay.checkout=()=>new Promise(resolve=>{release=resolve;started();});
  const charging=api(url+'/pay',u.token,{});
  await inFlight;
  try{
    await change('plan.basic',false);
    release({orderInfo:'unusable'});
    assert.equal((await charging).status,409);
    await data('orders',u.token,opts(),409);
    await data(url+'/pay',u.token,{},409);
    const membership=await data('membership',u.token);
    assert.ok(membership.plans.every(p=>p.id!=='basic'));assert.equal(membership.sale.available,true);
    assert.equal((await data('orders',u.token)).orders[0].listed,false);
    const p=proof(o);pay.query=async()=>p;
    const checked=await data(url+'/check',u.token,{});
    assert.equal(checked.order.status,'paid');assert.equal(checked.account.remaining,50);
    await data('ops/orders/'+o.id+'/reissue',admin,{});
    assert.equal(b.account(u.email).remaining,50);
  }finally{await change('plan.basic',true);}
});
test('暂停试穿不影响推荐，质检联动且不清除已有结果，不计新用量',async()=>{
  const u=user(),input={test:1};
  const old=control.start(u.email,'TRYON',input,async()=>({saved:true}));
  await new Promise(resolve=>setImmediate(resolve));
  const before=b.account(u.email).remaining;
  try{
    await change('ai.TRYON',false);
    const info=await data('membership',u.token);
    assert.equal(info.sale.available,false);assert.equal(info.ai.available,true);
    assert.equal(info.ai.byKind.TRYON.available,false);assert.equal(info.ai.byKind.RECOMMEND.available,true);
    assert.throws(()=>control.start(u.email,'TRYON',{test:2},()=>{}),{code:'SERVICE_PAUSED'});
    const replay=control.start(u.email,'TRYON',input,()=>{throw Error('duplicate');});
    assert.equal(replay.operationId,old.operationId);assert.equal(replay.saved,true);
    assert.equal(b.account(u.email).remaining,before);
    await change('ai.TRYON',true);
    await change('ai.INSPECT',false);
    const caps=(await data('ai/capabilities',u.token)).capabilities;
    assert.equal(caps.TRYON.code,'SERVICE_PAUSED');assert.equal(caps.CUTOUT.code,'SERVICE_PAUSED');
    assert.equal(caps.RECOMMEND.available,true);
    assert.equal((await data('membership',u.token)).sale.available,false);
  }finally{for(const k of ['ai.TRYON','ai.INSPECT'])if(!svc.setting(k).enabled)await change(k,true);}
});
test('反馈按权限脱敏，重复答复冲突，错误账单不留下半份差异或操作记录',async()=>{
  const a=user();
  await data('support',a.token,{body:'次数包如何使用？'},201);
  const ticket=(await data('ops/support',operator)).tickets[0];assert.notEqual(ticket.owner,a.email);
  await data('ops/support/'+ticket.id,operator,{reply:'已回复'});
  await data('ops/support/'+ticket.id,admin,{reply:'覆盖'},409);
  assert.equal((await data('ops/support?state=answered',admin)).tickets[0].reply,'已回复');
  const id=crypto.randomBytes(16).toString('hex'),row={id,tradeId:'mock-id',priceFen:100};
  for(const [date,rows] of [['2025-02-29',[row]],['2025-02-01',[row,row]]]){
    await data('ops/reconcile',admin,{date,channel:'alipay',rows},400);
  }
  assert.equal(db.prepare('SELECT count(*) n FROM reconciliation WHERE order_id=?').get(id).n,0);
  const log=(await data('ops/audit',operator)).entries;
  assert.equal(log.filter(x=>x.action==='reply').length,1);
  assert.equal(log.filter(x=>x.action==='reconcile').length,0);
});

test('含订单和反馈的 v6 临时库可直接升级，再次启动保留服务开关和审计',()=>{
  const {DatabaseSync}=require('node:sqlite');
  const dir=path.join(folder,'upgrade');
  fs.mkdirSync(dir);
  const old=new DatabaseSync(path.join(dir,'yixianzhi.sqlite'));
  // v7 only adds operator tables and report indexes. Rebuild the pre-upgrade tables, with no operator objects.
  for(const row of db.prepare("SELECT sql FROM sqlite_schema WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE 'ops_%' AND name!='checkout_records' ORDER BY rowid").all())old.exec(row.sql);
  old.exec('PRAGMA user_version=6');
  const email='upgrade@example.com';
  old.prepare('INSERT INTO orders(id,owner,generation,request_id,channel,plan,price_fen,created_at) VALUES(?,?,?,?,?,?,?,?)')
    .run('1'.repeat(32),email,1,'upgrade-request','wechat',JSON.stringify(b.plans[0]),1500,Date.now());
  old.prepare('INSERT INTO support(id,owner,body,created_at) VALUES(?,?,?,?)').run('ticket',email,'历史反馈',Date.now());
  old.close();
  const restart=code=>require('node:child_process').execFileSync(process.execPath,['-e',code],{
    cwd:path.resolve(__dirname,'..'),encoding:'utf8',env:{...process.env,NODE_ENV:'test',DATA_DIR:dir}
  });
  restart("const svc=require('./server/ops/services');svc.change({name:'ops',role:'operator'},'sales',{enabled:false,version:0,reason:'test'})");
  const stats=JSON.parse(restart("const {db}=require('./server/database');console.log(JSON.stringify([db.prepare('PRAGMA user_version').get().user_version,db.prepare('SELECT price_fen FROM orders').get().price_fen,db.prepare('SELECT count(*) n FROM support').get().n,db.prepare('SELECT count(*) n FROM ops_audit').get().n,require('./server/ops/services').setting('sales').enabled]))"));
  assert.deepEqual(stats,[8,1500,1,1,false]);
});

test('未签约商户只开放只读收银台，单渠道、停购、全部下架及本人跨设备待付均不降级为预览',async()=>{
  const a=user(),other=user();
  const originalReady=pay.ready,originalRequire=pay.requireReady;
  const keys=['PAYMENT_PREVIEW','MEMBERSHIP_SALES','WX_MCH_ID','ALI_SELLER_ID'];
  const old=Object.fromEntries(keys.map(k=>[k,process.env[k]]));
  const info=(u=a)=>data('membership',u.token);
  try{
    Object.assign(process.env,{PAYMENT_PREVIEW:'auto',MEMBERSHIP_SALES:'off',WX_MCH_ID:'',ALI_SELLER_ID:''});
    pay.ready=()=>false;
    pay.requireReady=()=>assert.fail('no real checkout before registration');
    const before=b.account(a.email);
    const view=await info();
    assert.equal(view.checkoutMode,'preview');assert.equal(view.sale.available,false);
    assert.deepEqual(view.channels,{wechat:false,alipay:false});assert.equal(view.plans.length,3);
    await data('orders',a.token,{...opts(),checkoutMode:'live'},503);
    process.env.MEMBERSHIP_SALES='on';
    await data('orders',a.token,opts(),503);assert.equal((await info()).checkoutMode,'preview');
    assert.equal(db.prepare('SELECT count(*) n FROM orders WHERE owner=?').get(a.email).n,0);
    assert.deepEqual(b.account(a.email),before);
    process.env.PAYMENT_PREVIEW='off';assert.equal((await info()).checkoutMode,'closed');
    process.env.PAYMENT_PREVIEW='auto';
    for(const key of ['WX_MCH_ID','ALI_SELLER_ID']){
      process.env[key]='partial-setup';assert.equal((await info()).checkoutMode,'closed');process.env[key]='';
    }
    for(const channel of ['wechat','alipay']){
      pay.ready=c=>c===channel;assert.equal((await info()).checkoutMode,'live');
      process.env.MEMBERSHIP_SALES='off';assert.equal((await info()).checkoutMode,'closed');
      process.env.MEMBERSHIP_SALES='on';
    }
    pay.ready=()=>false;
    await change('sales',false);assert.equal((await info()).checkoutMode,'closed');await change('sales',true);
    for(const p of b.plans)await change('plan.'+p.id,false);
    assert.equal((await info()).checkoutMode,'closed');
    await change('plan.basic',true);
    const only=await info();assert.equal(only.checkoutMode,'preview');assert.deepEqual(only.plans.map(p=>p.id),['basic']);
    b.create(a.email,opts());
    assert.equal((await info()).checkoutMode,'closed');assert.equal((await info(other)).checkoutMode,'preview');
  }finally{
    pay.ready=originalReady;pay.requireReady=originalRequire;
    for(const k of keys){if(old[k]===undefined)delete process.env[k];else process.env[k]=old[k];}
    for(const k of ['sales',...b.plans.map(p=>'plan.'+p.id)])if(!svc.setting(k).enabled)await change(k,true);
  }
});

test('体验付款同一动作只记录一次，实付与权益始终为零，停用后仍能找回旧回执',async()=>{
  const a=user(),bUser=user();
  const ready=pay.ready;
  const purchase={...opts(),credits:50};
  const original=b.account(a.email);
  const count=t=>db.prepare('SELECT count(*) n FROM '+t).get().n;
  const real=['orders','subscriptions','payment_receipts','credit_usage','ai_usage','reconciliation'];
  const start=real.map(count);
  const previous=(await data('ops/overview',admin)).totals;
  try{
    pay.ready=()=>false;
    await data('checkout-records',viewer,purchase,401);
    for(const payload of [{priceFen:1},{credits:800},{channel:'cash'},{owner:bUser.email},{status:'paid'},{paidFen:1500}]){
      const r=await api('checkout-records',a.token,{...purchase,...payload});
      assert.ok([400,409].includes(r.status));
    }
    const replies=await Promise.all([1,2,3].map(()=>api('checkout-records',a.token,purchase)));
    assert.deepEqual(replies.map(r=>r.status).sort(),[200,200,201]);
    const records=await Promise.all(replies.map(async r=>(await r.json()).receipt));
    const first=records[0];
    assert.equal(new Set(records.map(r=>r.id)).size,1);
    assert.match(first.id,/^XP-[A-F0-9]{20}$/);assert.equal(first.paidFen,0);
    assert.equal(first.plan.priceFen,1500);assert.equal(first.plan.credits,50);
    await data('checkout-records',a.token,{...purchase,channel:'wechat'},409);
    assert.equal((await data('checkout-records',bUser.token)).records.length,0);
    assert.equal((await data('orders',a.token)).checkoutRecords[0].id,first.id);
    await data('ops/checkout-records/search',viewer,{},403);
    await data('ops/checkout-records/search',a.token,{},403);
    const ops=await data('ops/checkout-records/search',operator,{id:first.id});
    assert.equal(ops.records.length,1);assert.ok(!JSON.stringify(ops).includes(a.email));
    assert.equal((await data('ops/checkout-records/search',admin,{id:first.id})).records[0].owner,a.email);
    assert.equal((await data('ops/checkout-records/search',operator,{channel:'wechat',id:first.id})).records.length,0);
    await data('ops/orders/'+first.id+'/reissue',admin,{},404);
    await data('orders/'+first.id+'/pay',a.token,{},404);
    const summary=await data('ops/overview',viewer);
    assert.deepEqual(summary.totals,previous);assert.deepEqual(summary.checkout,{count:1,selectedFen:1500});
    await change('plan.basic',false);
    assert.equal((await data('checkout-records',a.token,purchase)).receipt.id,first.id);
    await data('checkout-records',a.token,{...purchase,requestId:crypto.randomUUID()},409);
    await change('plan.basic',true);
    pay.ready=channel=>channel==='alipay';
    assert.deepEqual((await data('orders',a.token)).checkoutRecords,[]);
    assert.equal((await data('checkout-records',a.token)).records[0].id,first.id);
    assert.equal((await data('checkout-records',a.token,purchase)).receipt.id,first.id);
    await data('checkout-records',a.token,{...purchase,requestId:crypto.randomUUID()},409);
    pay.ready=()=>false;
    for(let i=0;i<9;i++)await data('checkout-records',a.token,{...purchase,requestId:crypto.randomUUID()},201);
    await data('checkout-records',a.token,{...purchase,requestId:crypto.randomUUID()},429);
    assert.equal((await data('checkout-records',a.token,purchase)).receipt.id,first.id);
    assert.deepEqual(b.account(a.email),original);assert.deepEqual(real.map(count),start);
    auth.remove(a.email);
    assert.equal((await data('ops/checkout-records/search',admin,{id:first.id})).records.length,0);
  }finally{
    pay.ready=ready;
    if(!svc.setting('plan.basic').enabled)await change('plan.basic',true);
  }
});
