'use strict';
const {chromium}=require('@playwright/test'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const folder=fs.mkdtempSync(path.join(os.tmpdir(),'yxz-ops-ui-'));
const operator=crypto.randomUUID(),viewer=crypto.randomUUID();
Object.assign(process.env,{NODE_ENV:'test',AUTH_SECRET:crypto.randomUUID(),ADMIN_TOKEN:crypto.randomUUID(),
 OPS_ACCOUNTS_JSON:JSON.stringify([{role:'operator',name:'小周',token:operator},{role:'viewer',name:'小陈',token:viewer}]),
 DATA_DIR:folder,MEMBERSHIP_SALES:'on',OPENROUTER_API_KEY:'fixture',AI_IMAGE_PROVIDER:'openrouter',OPENROUTER_INSPECT_MODEL:'check',OPENROUTER_TRYON_MODEL:'try',AI_GLOBAL_DAILY_MICRO_USD:'1000000',AI_USER_DAILY_MICRO_USD:'10000',AI_MAX_OPENROUTER_MICRO_USD:'100',DM_ACCESS_KEY_ID:'',DM_ACCESS_KEY_SECRET:''});
global.fetch=async()=>{throw Error('External traffic blocked');};
const app=require('../server/server'),pay=require('../server/payments'),b=require('../server/billing');
const {ensureUser,db}=require('../server/database');
pay.ready=()=>true;pay.requireReady=()=>{};
pay.query=async o=>({success:o.status==='paid',tradeId:o.trade_id,id:o.id,channel:o.channel,currency:'CNY',priceFen:o.price_fen});
const day=86400000,now=Date.now(),dir='artifacts/ops';
fs.mkdirSync(dir,{recursive:true});
const paid=[];
const user=i=>'member'+i+'@example.com';
function order(i,p){
  const owner=user(i%112);ensureUser(owner);
  return b.create(owner,{planId:p.id,channel:i%3?'wechat':'alipay',priceFen:p.priceFen,requestId:crypto.randomUUID()});
}
function seed(){
  let ix=0;
  [11,15,24,17,31,21,29,18,31,26,46,37,58,67].forEach((n,j)=>{
    for(let i=0;i<n;i++){
      const o=order(ix,b.plans[ix%9<4?0:ix%9<7?1:2]);
      const paidAt=now-(13-j)*day;
      db.prepare('UPDATE orders SET created_at=? WHERE id=?').run(paidAt-5000,o.id);
      paid.push(b.grant({id:o.id,tradeId:crypto.randomUUID(),success:true,currency:'CNY',priceFen:o.price_fen,paidAt,channel:o.channel},'fixture'));
      ix++;
    }
  });
  for(let j=0;j<7;j++)order(j,b.plans[0]);
  for(const [i,channel] of ['wechat','alipay'].entries()){
    db.prepare('INSERT INTO checkout_records(id,owner,generation,request_id,channel,plan,price_fen,created_at) VALUES(?,?,?,?,?,?,?,?)')
      .run('XP-'+String(i).padStart(20,'0'),user(i),1,crypto.randomUUID(),channel,JSON.stringify(b.plans[0]),b.plans[0].priceFen,now);
  }
  b.anomaly(paid[0].id,'本地已支付，渠道账单缺失');
  ['订单已支付，在哪里查看剩余的试穿次数？','想问下换手机以后能继续使用吗？','<img src=x onerror=alert(1)>'].forEach((body,i)=>{
    db.prepare('INSERT INTO support(id,owner,body,order_id,created_at) VALUES(?,?,?,?,?)').run(crypto.randomUUID(),user(i),body,paid[i].id,now-i*60000);
  });
  for(let i=0;i<25;i++){
    const id=crypto.randomUUID();
    db.prepare('INSERT INTO ai_operations(id,owner,kind,fingerprint,status,created_at,updated_at) VALUES(?,?,?,?,?,?,?)')
      .run(id,user(i),i%3?'TRYON':'RECOMMEND',id,'done',now,now);
    db.prepare('INSERT INTO ai_usage(id,operation_id,owner,provider,model,budget_day,reserved,status,started_at) VALUES(?,?,?,?,?,?,?,?,?)')
      .run(crypto.randomUUID(),id,user(i),'openrouter','fixture',new Date(now+28800000).toISOString().slice(0,10),14500,'done',now);
  }
}
(async()=>{
 const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));
 const base='http://127.0.0.1:'+server.address().port;
 let browser;
 try{
  browser=await chromium.launch({executablePath:process.env.CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
  const page=await browser.newPage({viewport:{width:1440,height:1000}});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',e=>{if(e.type()==='error'&&!e.text().includes('404'))errors.push(e.text());});
  await page.route('**/*',r=>r.request().url().startsWith(base+'/')?r.continue():r.abort());
  page.setDefaultTimeout(8000);
  const wait=()=>page.waitForSelector('#view[aria-busy="false"] .card');
  const click=s=>page.locator(s).first().click();
  const visit=async name=>{
    if(await page.isVisible('#menu'))await click('#menu');
    await click('[data-page="'+name+'"]');await wait();
  };
  const login=async key=>{await page.fill('#secret',key);await click('#enter');await wait();};
  const shot=async name=>{
    await page.evaluate(()=>document.fonts.ready);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),name+' overflow');
    await page.screenshot({path:dir+'/'+name+'.png',fullPage:true});
  };
  await page.goto(base+'/ops');await shot('login');await login(process.env.ADMIN_TOKEN);
  await shot('empty');assert.match(await page.innerText('.metric strong'),/0\.00/);
  seed();await click('#refresh');await wait();await shot('overview');
  assert.doesNotMatch(await page.innerText('#view'),/体验支付/);
  assert.match(await page.innerText('#view'),/67|283/);
  await click('[data-days="30"]');await wait();await click('[data-trend="paid"]');
  const done=page.waitForEvent('download');await click('#export');const download=await done;
  assert.equal(fs.readFileSync(await download.path(),'utf8').split(/\r?\n/).length,31);
  await click('#dates');await click('#confirm');await wait();
  await visit('ai');await shot('usage');
  await visit('services');await shot('services');
  await click('[data-service="plan.basic"]');await page.fill('[name="reason"]','暂停销售测试');await shot('confirm');
  await click('#confirm');await page.waitForSelector('[data-service="plan.basic"][aria-checked="false"]');
  await visit('log');assert.match(await page.innerText('#view'),/暂停销售测试/);
  await visit('support');await shot('support');assert.equal(await page.locator('.ticket img').count(),0);
  await click('[data-ticket]');await page.fill('[name="reply"]','可以在我的页面查看。');await click('#confirm');
  await page.waitForFunction(()=>document.querySelectorAll('.ticket').length===2);
  await click('[data-inbox="answered"]');await wait();assert.match(await page.innerText('.ticket'),/可以在我的页面/);
  await click('[data-order]');await wait();assert.equal(await page.locator('#list tr').count(),1);
  await click('[data-detail]');await click('#confirm');await wait();
  await visit('orders');await shot('orders');await click('[data-action="next"]');await wait();
  assert.match(await page.innerText('.pager'),/第 2 页/);
  assert.equal(await page.locator('[data-page="records"],[data-go="records"]').count(),0);
  await page.selectOption('#search [name="channel"]','alipay');
  await page.selectOption('#search [name="status"]','pending');
  await click('#search button.primary');await wait();
  assert.equal(await page.locator('#list tr').count(),3);
  await page.context().grantPermissions(['clipboard-read','clipboard-write'],{origin:base});
  {
    const rows='#list tr';
    const id=await page.locator(rows+' .mono').first().innerText();
    await page.fill('#search [name="id"]',id.slice(-8).toUpperCase());
    await page.fill('#search [name="owner"]','MEMBER');
    await click('#search button.primary');await wait();
    assert.equal(await page.locator(rows).count(),1);
    assert.equal(await page.innerText(rows+' .mono'),id);
    for(const btn of await page.locator(rows+' [data-copy]').all()){
      await btn.click();
      await page.waitForFunction(async v=>await navigator.clipboard.readText()===v,await btn.getAttribute('data-copy'));
    }
    assert.equal(await page.locator(rows+' [data-copy]').count(),2);
    await page.fill('#search [name="owner"]','%');
    await click('#search button.primary');await wait();
    assert.equal(await page.locator(rows).count(),0);
  }
  await visit('bill');
  const template=page.waitForEvent('download');
  await click('[data-action="bill-template"]');
  assert.equal(fs.readFileSync(await (await template).path(),'utf8').trim(),'id,tradeId,priceFen');
  const old=paid[0],date=new Date(old.paid_at+28800000).toISOString().slice(0,10);
  await page.selectOption('[name="channel"]',old.channel);await page.fill('[name="date"]',date);
  const csv=['id,tradeId,priceFen',...paid.filter(o=>o.paid_at===old.paid_at&&o.channel===old.channel).map(o=>[o.id,o.trade_id,o.price_fen].join(','))].join('\n');
  await page.setInputFiles('[name="file"]',{name:'fixture.csv',mimeType:'text/csv',buffer:Buffer.from(csv)});
  await click('#billForm button');await click('#confirm');await page.waitForSelector('#outcome h2');
  const count=String(csv.split('\n').length-1);
  assert.deepEqual(await page.locator('#outcome strong').allTextContents(),[count,count,count,'0']);
  const demoDay='2024-01-02';
  for(const o of paid.filter(o=>o.channel===old.channel).slice(0,2)){
    db.prepare('UPDATE orders SET paid_at=? WHERE id=?').run(Date.parse(demoDay+'T12:00:00+08:00'),o.id);
  }
  await page.fill('#billForm [name="date"]',demoDay);
  await page.setInputFiles('#billForm [name="file"]',{name:'demo.csv',mimeType:'text/csv',buffer:Buffer.from('id,tradeId,priceFen\n'+'a'.repeat(32)+',DEMO,1500')});
  await click('#billForm button');await click('#confirm');await page.waitForSelector('#outcome tbody tr');
  assert.deepEqual(await page.locator('#outcome strong').allTextContents(),['1','2','0','3']);
  assert.equal(await page.locator('#outcome tbody tr').count(),3);
  await shot('bill-differences');
  await click('#exit');assert.equal(await page.locator('#view').innerHTML(),'');await login(operator);
  await visit('orders');assert.match(await page.innerText('#list'),/m\*\*\*@example.com/);assert.equal(await page.isVisible('[data-page="bill"]'),false);
  await click('#exit');await login(viewer);await visit('services');
  assert.ok(await page.isDisabled('[data-service="sales"]'));assert.equal(await page.isVisible('[data-page="orders"]'),false);
  await click('#exit');await page.setViewportSize({width:360,height:640});await login(process.env.ADMIN_TOKEN);await shot('mobile');
  for(const p of ['services','orders','support','log','bill','ai']){await visit(p);await shot('mobile-'+p);
    if(p==='orders'){
      const visible=await page.locator('#list tr').first().evaluate(row=>[...row.cells].every(c=>c.getBoundingClientRect().right<=innerWidth));
      assert.ok(visible,'all order fields must fit without horizontal scrolling');await click('[data-detail]');await page.waitForSelector('#modal[open]');await click('#cancel');
    }}
  await page.reload();assert.ok(await page.isVisible('#login'));assert.equal(await page.inputValue('#secret'),'');
  assert.ok(await page.evaluate(()=>!localStorage.length&&!sessionStorage.length));
  assert.deepEqual(errors,[]);console.log('PASS /ops overview, CSV, roles, services, replies, order check, bill, audit, 1440/360px and logout');
 }finally{await browser?.close();server.close();db.close();fs.rmSync(folder,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1;});
