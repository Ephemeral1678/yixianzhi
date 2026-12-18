const test=require('node:test'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const folder=fs.mkdtempSync(path.join(os.tmpdir(),'yxz-billing-'));
const {privateKey,publicKey}=crypto.generateKeyPairSync('rsa',{modulusLength:2048,
  privateKeyEncoding:{type:'pkcs8',format:'pem'},publicKeyEncoding:{type:'spki',format:'pem'}});
Object.assign(process.env,{NODE_ENV:'test',DATA_DIR:path.join(folder,'data'),
  AUTH_SECRET:crypto.randomUUID(),ADMIN_TOKEN:crypto.randomUUID(),PAY_PUBLIC_ORIGIN:'https://example.invalid',
  WX_APP_ID:'wapp',WX_MCH_ID:'merchant',WX_SERIAL:'merchant-id',WX_PUBLIC_KEY_ID:'test-key',
  WX_API_V3_KEY:crypto.randomBytes(16).toString('hex'),WX_PUBLIC_KEY:publicKey,WX_PRIVATE_KEY:privateKey,
  ALI_APP_ID:'ali_app',ALI_SELLER_ID:'seller',ALI_PRIVATE_KEY:privateKey,ALI_PUBLIC_KEY:publicKey,
  AI_IMAGE_PROVIDER:'openrouter',OPENROUTER_API_KEY:'fixture',OPENROUTER_INSPECT_MODEL:'check',
  OPENROUTER_TRYON_MODEL:'try',AI_GLOBAL_DAILY_MICRO_USD:'10000',AI_USER_DAILY_MICRO_USD:'1000',
  AI_MAX_OPENROUTER_MICRO_USD:'100',DM_ACCESS_KEY_ID:'',DM_ACCESS_KEY_SECRET:''});
const app=require('../server/server'),{db,ensureUser}=require('../server/database'),auth=require('../server/auth');
const b=require('../server/billing'),control=require('../server/ai-control'),pay=require('../server/payments');
const {reconcile}=require('../server/billing-routes'),backup=require('../scripts/backup.cjs');
const network=global.fetch;
let base,server;
global.fetch=async(url,opts)=>{if(!String(url).startsWith(base+'/'))throw Error('External traffic blocked');return network(url,opts);};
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
const opts=()=>({planId:'basic',priceFen:1500,channel:'alipay',requestId:crypto.randomUUID()});
const proof=o=>({id:o.id,tradeId:crypto.randomUUID(),channel:o.channel,success:true,priceFen:1500,currency:'CNY'});
const sign=data=>crypto.sign('RSA-SHA256',Buffer.from(data),privateKey).toString('base64');
const tick=()=>new Promise(r=>setImmediate(r));
test('试用按北京时间注册当日算第 1 天，跨零点重置，到期仍可读取旧结果',async()=>{
 const {email}=user();
 const op=control.start(email,'RECOMMEND',{n:0},async()=>({items:['shirt']}));
 assert.equal(b.account(email).held,1);
 await tick();
 assert.equal(b.account(email).remaining,2);
 const day=b.midnight(Date.now());
 assert.equal(b.account(email,day+86400000).remaining,3);
 assert.equal(b.account(email,day+3*86400000).remaining,0);
 db.prepare('UPDATE users SET created_at=? WHERE email=?').run(new Date(day-3*86400000).toISOString(),email);
 assert.equal(control.start(email,'RECOMMEND',{n:0},()=>assert.fail()).operationId,op.operationId);
 assert.throws(()=>control.start(email,'TRYON',{n:5},()=>{}),e=>e.code==='MEMBERSHIP_LIMIT'&&/试用已结束/.test(e.message));
 assert.equal(control.start(email,'INSPECT',{x:1},async()=>({inspection:'passed'})).status,'queued');
 await tick();
 assert.equal(b.account(email).remaining,0);
});
test('并发预留、缓存去重、失败与降级退回，免费检查与去背景不扣次',async()=>{
 const {email}=user();
 const start=(n,fn=async()=>({ok:true}))=>control.start(email,n%2?'TRYON':'RECOMMEND',{n},fn);
 const first=start(1);assert.equal(start(1).operationId,first.operationId);
 start(2,async()=>{throw control.fail('测试失败');});start(3,async()=>({fallback:true}));
 assert.equal(b.account(email).held,3);assert.throws(()=>start(7),e=>e.code==='MEMBERSHIP_LIMIT');await tick();
 assert.equal(b.account(email).remaining,2);
 control.start(email,'CUTOUT',{x:1},async()=>({image:'fixture'}));start(4);start(5);await tick();
 assert.throws(()=>start(6),e=>e.code==='MEMBERSHIP_LIMIT');
 assert.equal(b.account(email).held,0);assert.equal(b.account(email).remaining,0);
});
test('下单鉴权、金额校验、账号隔离、重复请求和运营授权',async()=>{
 const a=user(),c=user(),params=opts();
 assert.equal((await api('membership','')).status,401);
 assert.equal((await api('orders',a.token,{...params,priceFen:1})).status,409);
 const first=await (await api('orders',a.token,params)).json();
 assert.equal((await (await api('orders',a.token,params)).json()).id,first.id);
 assert.equal((await api('orders/'+first.id+'/pay',c.token,{})).status,404);
 assert.match((await (await api('orders/'+first.id+'/pay',a.token,{})).json()).orderInfo,/alipay.trade.app.pay/);
 assert.equal((await api('ops/orders',a.token)).status,403);
 assert.equal((await (await api('ops/orders?id='+first.id,process.env.ADMIN_TOKEN)).json()).orders.length,1);
});
test('支付宝真实 RSA2 验签、金额/商户校验、回调重放与跨订单流水去重',async()=>{
 const {email}=user(),order=b.create(email,opts());
 const data={app_id:'ali_app',seller_id:'seller',out_trade_no:order.id,trade_no:'trade_alipay',trade_status:'TRADE_SUCCESS',total_amount:'15.00'};
 const post=(p,s=sign(pay.pairs(p)))=>fetch(base+'/api/payments/alipay',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({...p,sign:s,sign_type:'RSA2'})});
 for(const bad of [post(data,'bad'),post({...data,seller_id:'other'}),post({...data,total_amount:'0.01'})])assert.equal((await bad).status,400);
 assert.equal(b.get(order.id).status,'pending');
 assert.equal(await (await post(data)).text(),'success');assert.equal(await (await post(data)).text(),'success');
 assert.equal(b.account(email).remaining,50);assert.equal(b.account(email).renewals.length,0);
 const other=b.create(email,opts());assert.equal((await post({...data,out_trade_no:other.id})).status,400);
 assert.equal(b.get(other.id).status,'pending');
 assert.equal(db.prepare('SELECT count(*) n FROM payment_receipts WHERE order_id=?').get(order.id).n,1);
});
test('微信 v3 RSA 验签、AES-GCM 解密、公钥序号与幂等回调',async()=>{
 const {email}=user(),order=b.create(email,{...opts(),channel:'wechat'});
 const ts=String(Math.floor(Date.now()/1000)),nonce='123456789012';
 const value={appid:'wapp',mchid:'merchant',trade_type:'APP',out_trade_no:order.id,transaction_id:'wechat001',amount:{total:1500,currency:'CNY'},trade_state:'SUCCESS'};
 const c=crypto.createCipheriv('aes-256-gcm',Buffer.from(process.env.WX_API_V3_KEY),nonce);
 c.setAAD(Buffer.from('transaction'));
 const ciphertext=Buffer.concat([c.update(JSON.stringify(value)),c.final(),c.getAuthTag()]).toString('base64');
 const body=JSON.stringify({event_type:'TRANSACTION.SUCCESS',resource:{algorithm:'AEAD_AES_256_GCM',associated_data:'transaction',nonce,ciphertext}});
 const headers={'Content-Type':'application/json','Wechatpay-Timestamp':ts,'Wechatpay-Serial':'test-key','Wechatpay-Nonce':nonce,'Wechatpay-Signature':sign([ts,nonce,body,''].join('\n'))};
 const post=(extra={},content=body)=>fetch(base+'/api/payments/wechat',{method:'POST',headers:{...headers,...extra},body:content});
 assert.equal((await post({'Wechatpay-Serial':'wrong'})).status,400);
 assert.equal((await post({},body+' ')).status,400);
 assert.equal((await post()).status,204);assert.equal((await post()).status,204);
 assert.equal(b.account(email).remaining,50);assert.equal(b.account(email).renewals.length,0);
});
test('次数购买立即到账、长期有效、可叠加，日账单差异不发权益，注销后拒绝旧流水',()=>{
 const {email}=user(),o=b.create(email,opts()),p=proof(o);
 b.grant(p,'callback');const first=b.account(email);
 assert.equal(first.type,'credits');assert.equal(first.remaining,50);assert.equal(first.renewals.length,0);
 const used=crypto.randomUUID();b.reserve(email,auth.generation(email),used,1,b.availablePeriod(email,'TRYON'));b.settle(used,1,true);
 assert.equal(b.account(email).remaining,49);
 const renewal=b.create(email,opts());b.grant(proof(renewal),'query');
 assert.equal(b.account(email).remaining,99);
 assert.equal(b.account(email,Date.now()+365*86400000).remaining,99);assert.equal(b.account(email,Date.now()+365*86400000).type,'credits');
 const date=new Date(Date.now()+8*3600000).toISOString().slice(0,10);
 const report=reconcile({date,channel:'alipay',rows:[{...p,priceFen:999}]});
 assert.ok(report.issues.some(i=>i.id===o.id));
 assert.equal(b.account(email).renewals.length,0);
 auth.remove(email);ensureUser(email);assert.throws(()=>b.grant(p,'callback'));
 assert.equal(b.account(email).type,'trial');
});
test('缺回调时后台查验签名原文后补发，重复补发不累加',async t=>{
 const {email}=user(),o=b.create(email,opts());
 const original=global.fetch;
 t.after(()=>{global.fetch=original;});
 let paid=false;
 global.fetch=async(url,options)=>{
   if(!String(url).startsWith('https://openapi.alipay.com/'))return original(url,options);
   const obj=JSON.stringify({code:'10000',trade_status:paid?'TRADE_SUCCESS':'WAIT_BUYER_PAY',trade_no:'query_001',out_trade_no:o.id,total_amount:'15.00'});
   return new Response('{"alipay_trade_query_response":'+obj+',"sign":"'+sign(obj)+'"}');
 };
 const action=()=>api('ops/orders/'+o.id+'/reissue',process.env.ADMIN_TOKEN,{});
 assert.equal((await action()).status,409);assert.equal(b.get(o.id).status,'pending');
 paid=true;assert.equal((await action()).status,200);assert.equal((await action()).status,200);
 assert.equal(b.account(email).remaining,50);assert.equal(b.account(email).renewals.length,0);
});
test('云端照片检查与生图通过预算网关、模型替身、私有结果，失败释放次数',async t=>{
 const service=require('../server/ai-service'),media=require('../server/media'),original=global.fetch;
 const {email}=user(),image='data:image/png;base64,'+fs.readFileSync('assets/real/f-daily-01-top.png').toString('base64');
 const seen=[];let down=false;
 global.fetch=async(url,opts)=>{
   assert.equal(url,'https://openrouter.ai/api/v1/chat/completions');
   const payload=JSON.parse(opts.body);seen.push(payload.model);
   if(down)throw Error('simulated offline');
   return Response.json({choices:[{message:payload.model==='check'?{content:'{"status":"passed","reason":"ok"}'}:{images:[{image_url:{url:image}}]}}]});
 };
 t.after(()=>{global.fetch=original;});
 async function run(kind,input){
   const op=service.start(email,kind,input);
   for(let i=0;i<200;i++){
     const r=service.result(email,op.operationId);
     if(!['queued','running'].includes(r.status))return r;
     await new Promise(resolve=>setTimeout(resolve,20));
   }
   assert.fail('timeout');
 }
 const model=await run('INSPECT',{image,purpose:'person',target:'full_body'});
 const item=await run('INSPECT',{image,purpose:'garment',target:'上衣'});
 assert.equal(model.inspection,'passed',model.error);assert.equal(b.account(email).remaining,3);
 const body={modelImage:image,inspectionId:model.operationId,items:[{image,id:'top',category:'上衣',inspectionId:item.operationId}]};
 const out=await run('TRYON',body);
 assert.equal(out.status,'done',out.error);assert.equal(b.account(email).remaining,2);
 assert.equal((await run('TRYON',body)).operationId,out.operationId);
 assert.deepEqual(seen,['check','check','try']);
 assert.throws(()=>media.read(user().email,out.image.slice(6)));
 assert.equal(db.prepare('SELECT count(*) n FROM ai_usage WHERE owner=?').get(email).n,3);
 down=true;
 const failure=await run('TRYON',{...body,modelId:'new'});
 assert.equal(failure.status,'failed');assert.match(failure.error,/试穿服务暂不可用/);
 assert.equal(b.account(email).remaining,2);
});
test('在线 WAL 快照校验数据库和图片，拒绝覆盖或恢复损坏的备份',async()=>{
 require("../server/media").upload(user().email,"data:image/png;base64,"+fs.readFileSync("assets/real/f-daily-01-top.png").toString("base64"));
 const src=await backup.snapshot(process.env.DATA_DIR,path.join(folder,'snapshots'));
 const dest=path.join(folder,'restored');
 backup.restore(src,dest);assert.ok(backup.verify(dest).count>0);
 assert.throws(()=>backup.restore(src,dest),/empty/);
 const row=db.prepare('SELECT path FROM media LIMIT 1').get();
 fs.writeFileSync(path.join(src,row.path),'broken');
 const next=path.join(folder,'fail');
 assert.throws(()=>backup.restore(src,next),/Media/);assert.equal(fs.existsSync(next),false);
});

test('次数用尽时阻止扣次操作，再次购买立即叠加',()=>{
 const {email}=user(),o=b.create(email,opts());
 b.grant(proof(o),'callback');
 for(let i=0;i<50;i++){
   const id=crypto.randomUUID();
   b.reserve(email,auth.generation(email),id,1,b.availablePeriod(email,'TRYON'));
   b.settle(id,1,true);
 }
 assert.equal(b.account(email).remaining,0);
 assert.throws(()=>b.availablePeriod(email,'RECOMMEND'),e=>e.code==='MEMBERSHIP_LIMIT'&&/次数已用完/.test(e.message));
 const next=b.create(email,{...opts(),planId:'standard',priceFen:2900});
 b.grant({...proof(next),priceFen:2900},'callback');
 assert.equal(b.account(email).period,'wallet');assert.equal(b.account(email).remaining,120);
});

test('组合试穿离页后继续，质检和生成共用一个任务，失败释放占用，按用户复用检查',async t=>{
 const a=user(),other=user(),old=global.fetch,image='data:image/png;base64,'+fs.readFileSync('assets/real/f-daily-01-top.png').toString('base64');
 const calls=[];let fail=false;
 global.fetch=async(url,opts)=>{
   if(String(url).startsWith(base+'/'))return old(url,opts);
   assert.equal(url,'https://openrouter.ai/api/v1/chat/completions');
   const {model}=JSON.parse(opts.body);calls.push(model);
   return Response.json({choices:[{message:model==='check'?{content:JSON.stringify({status:fail?'rejected':'passed',reason:fail?'主体模糊':'清晰'})}:{images:[{image_url:{url:image}}]}}]});
 };
 t.after(()=>{global.fetch=old;});
 const input={modelImage:image,workflow:'checked-v1',items:[{id:'tee',image,category:'上衣'}]};
 const send=async(input,who=a)=>{
   const res=await api('ai/operations',who.token,{kind:'TRYON',input,actionId:crypto.randomUUID()});
   const op=await res.json();assert.equal(res.status,202,op.error);return op.operationId;
 };
 async function settled(id,who=a){
   for(let i=0;i<150;i++){
     const row=db.prepare("SELECT status FROM ai_operations WHERE id=?").get(id);
     if(!['queued','running'].includes(row.status))return (await api('ai/operations/'+id,who.token)).json();
     await new Promise(r=>setTimeout(r,20));
   }
   assert.fail('server did not finish without polling');
 }
 const id=await send(input);
 assert.equal((await send(input)),id);
 const out=await settled(id);assert.equal(out.status,'done',out.error);
 assert.deepEqual(calls,['check','check','try']);assert.equal(b.account(a.email).remaining,2);
 assert.equal(db.prepare('SELECT count(*) n FROM ai_usage WHERE operation_id=?').get(id).n,3);
 assert.equal((await send(input)),id);
 const second=await settled(await send({...input,modelId:'new'}));
 assert.equal(second.status,'done',second.error);assert.deepEqual(calls,['check','check','try','try']);
 fail=true;
 const rejected=await settled(await send(input,other),other);
 assert.equal(rejected.status,'failed');assert.match(rejected.error,/主体模糊/);assert.equal(b.account(other.email).remaining,3);
 assert.deepEqual((await (await api('usage',a.token)).json()).rows.map(r=>r.status),['used','used']);
 assert.deepEqual((await (await api('usage',other.token)).json()).rows.map(r=>r.status),['released']);
 assert.equal((await api('ai/operations/'+id,other.token)).status,404);
 const invalid=await api('ai/operations',a.token,{kind:'TRYON',input:{...input,items:[{...input.items[0],category:'包包'}]},actionId:crypto.randomUUID()});
 assert.equal(invalid.status,400);assert.equal(calls.length,5);
});
test('暂停销售仍可结算、查单、反馈，用户间隔离，后台可答复',async()=>{
 const a=user(),other=user(),order=b.create(a.email,opts());
 process.env.MEMBERSHIP_SALES='off';
 try{
   assert.equal((await (await api('membership',a.token)).json()).sale.available,false);
   assert.equal((await api('orders',a.token,opts())).status,503);
   assert.equal((await api('orders/'+order.id+'/pay',a.token,{})).status,503);
   b.grant(proof(order),'callback');
   assert.equal((await (await api('orders/'+order.id+'/check',a.token,{})).json()).order.status,'paid');
   const body={orderId:order.id,body:'关于我的订单'};
   assert.equal((await api('support',other.token,body)).status,404);
   const {id}=await (await api('support',a.token,body)).json();assert.ok(id);
   assert.equal((await api('ops/support',a.token)).status,403);
   assert.equal((await api('ops/support/'+id,process.env.ADMIN_TOKEN,{reply:'请查看次数明细'})).status,200);
   assert.equal((await (await api('support',a.token)).json()).tickets[0].reply,'请查看次数明细');
   assert.deepEqual((await (await api('support',other.token)).json()).tickets,[]);
 }finally{delete process.env.MEMBERSHIP_SALES;}
 const max=process.env.AI_USER_DAILY_MICRO_USD;
 try{process.env.AI_USER_DAILY_MICRO_USD='299';assert.equal((await (await api('membership',a.token)).json()).sale.available,false);}
 finally{process.env.AI_USER_DAILY_MICRO_USD=max;}
});
test('预报只接受城市名单，同一城市并发请求和后续读取只取一次',async t=>{
 const w=require('../server/weather'),old=global.fetch;
 delete process.env.WEATHER_CONTACT;await assert.rejects(w.forecast('北京'));
 process.env.WEATHER_CONTACT='test@example.com';let calls=0;
 t.after(()=>{delete process.env.WEATHER_CONTACT;global.fetch=old;});
 global.fetch=async(url,options)=>{
   calls++;assert.equal(new URL(url).hostname,'api.met.no');assert.match(options.headers['User-Agent'],/test@example.com/);
   return Response.json({properties:{timeseries:[{time:new Date().toISOString(),data:{instant:{details:{air_temperature:9.7}}}}]}});
 };
 await assert.rejects(w.forecast('未知城市'));
 const [one,two]=await Promise.all([w.forecast('北京'),w.forecast('北京')]);
 assert.deepEqual(one,two);assert.equal((await w.forecast('北京')).rows[0].temperature,10);assert.equal(calls,1);
});
test('画布只接收引用内的有效坐标，选搭不超过三套，避免空提示重复',()=>{
 const rules=require('../js/wardrobe-model');
 const p={id:'top',x:.2,y:.4,z:1,w:.4};
 assert.deepEqual(rules.layout([p],['top']),[p]);
 for(const v of [{x:NaN},{w:2},{y:-1},{z:1.1},{id:'bag'}])assert.throws(()=>rules.layout([{...p,...v}],['top']));
 const mine=[{id:'skirt',cat:'下装'},{id:'shoe',cat:'鞋子'},{id:'coat',cat:'外套'},...['a','b','c','d'].map(id=>({id,cat:'上衣'}))];
 const list=rules.choices(mine,null,{scene:'通勤',temperature:6});
 assert.equal(list.length,3);assert.equal(new Set(list.map(r=>r.items.join(','))).size,3);
 assert.ok(list.every(r=>r.items.includes('coat')));
});
