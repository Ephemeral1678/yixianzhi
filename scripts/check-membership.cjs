const {chromium}=require('@playwright/test'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const folder=fs.mkdtempSync(path.join(os.tmpdir(),'yxz-member-'));
Object.assign(process.env,{NODE_ENV:'test',AUTH_SECRET:crypto.randomUUID(),ADMIN_TOKEN:crypto.randomUUID(),
 DATA_DIR:folder,OPENROUTER_API_KEY:'fixture',AI_IMAGE_PROVIDER:'openrouter',OPENROUTER_INSPECT_MODEL:'check',OPENROUTER_TRYON_MODEL:'try',AI_GLOBAL_DAILY_MICRO_USD:'10000',AI_USER_DAILY_MICRO_USD:'1000',AI_MAX_OPENROUTER_MICRO_USD:'100',DASHSCOPE_API_KEY:'',DM_ACCESS_KEY_ID:'',DM_ACCESS_KEY_SECRET:''});
global.fetch=async()=>{throw Error('External calls disabled');};
const app=require('../server/server'),pay=require('../server/payments'),auth=require('../server/auth');
const {ensureUser,db}=require('../server/database');
let paid=false;
pay.ready=()=>true;pay.requireReady=()=>{};
pay.checkout=async o=>({channel:o.channel,orderInfo:'test'});
pay.query=async o=>({success:paid,tradeId:'test-'+o.id,id:o.id,channel:o.channel,currency:'CNY',priceFen:o.price_fen});
(async()=>{
 const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));
 const base='http://127.0.0.1:'+server.address().port;
 const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
 try {
  const page=await browser.newPage({viewport:{width:360,height:640}});
  const errors=[];page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(10000);
  await page.addInitScript(()=>{
   /* Match the real Android bridge: Capacitor.Plugins is injected, registerPlugin is not. */
   window.Capacitor={isNativePlatform:()=>true,Plugins:{
    Payment:{pay:async args=>{
     const first=!localStorage.getItem('channel');localStorage.setItem('channel',args.channel);return {cancelled:first};
    },consumeCancel:async()=>({cancelled:false})},
    App:{addListener:()=>({remove:async()=>{}}),exitApp:async()=>{}},
    Backup:{begin:async()=>({session:'test'}),write:async()=>{},finish:async()=>{},cancel:async()=>{}}
   },addListener:()=>({remove:async()=>{}}),nativePromise:async()=>{throw Error('unexpected nativePromise')}};
  });
  const visit=async url=>{await page.goto(base+'/'+url);await page.waitForFunction(()=>window.APP_READY);};
  const email='billing@example.com',token=crypto.randomBytes(32).toString('base64url');ensureUser(email);
  db.prepare('INSERT INTO sessions VALUES(?,?,?,?)').run(crypto.createHash('sha256').update(token).digest('hex'),email,auth.generation(email),Date.now()+600000);
  await visit('login.html');
  await page.evaluate(async x=>{await LocalState.activate(x.email,x.token,x.generation);Store.set({onboarded:true});await LocalState.flush();},{email,token,generation:auth.generation(email)});
  await visit('login.html');await page.waitForURL('**/home.html',{timeout:8000});
  await visit('profile.html');await page.waitForFunction(()=>document.querySelector('[data-credit]')?.textContent.includes('3 次'));
  await page.locator('a[href="membership.html"]').first().click();
  await page.waitForSelector('.plan');assert.equal(await page.locator('.plan').count(),3);
  await page.locator('[data-plan=standard]').click();await page.click('#buy');
  await page.waitForSelector('dialog[open]');
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await page.waitForFunction(()=>document.getAnimations().every(a=>a.playState!=='running'));await page.screenshot({path:'artifacts/membership-checkout.png'});
  await page.check('#cashier [value=alipay]');await page.click('#confirmPay');
  await page.waitForFunction(()=>document.getElementById('notice').textContent.includes('支付未完成'));
  assert.equal(await page.evaluate(()=>localStorage.getItem('channel')),'alipay');
  await page.click('#ordersTab');
  await page.waitForSelector('.order button');assert.match(await page.locator('#orderRows').innerText(),/待支付/);
  await page.evaluate(()=>{window.paymentNotes=[];new MutationObserver(()=>window.paymentNotes.push(document.querySelector('#notice').textContent)).observe(document.querySelector('#notice'),{childList:true,subtree:true});});
  paid=true;
  await page.locator('.order button').first().click();await page.click('#confirmPay');
  await page.waitForFunction(()=>document.querySelector('#accountCard').textContent.includes('120 次'));
  await page.waitForFunction(()=>document.querySelector('#orderRows').textContent.includes('已支付'));
  assert.equal(db.prepare('SELECT count(*) n FROM orders').get().n,1);
  const notes=await page.evaluate(()=>window.paymentNotes);assert.ok(notes.some(n=>n.includes('正在确认支付结果')));assert.ok(!notes.some(n=>n.includes('支付未完成')));
  await page.screenshot({path:'artifacts/membership-orders.png'});
  await visit('membership.html#rules');assert.match(await page.locator('#rules').innerText(),/不自动续费/);
  await visit('tryon.html');assert.equal(await page.locator('[data-credit]').count(),0);
  await page.goto(base+'/ops');await page.fill('#secret',process.env.ADMIN_TOKEN);await page.click('#enter');await page.click('#menu');await page.click('[data-page="orders"]');await page.click('#search button');
  await page.waitForSelector('#list tr');assert.match(await page.locator('#list').innerText(),/标准版/);
  await page.click('#menu');await page.click('[data-page="services"]');
  await page.click('[data-service="plan.standard"]');await page.fill('[name="reason"]','暂停标准版');await page.click('#confirm');
  await page.waitForSelector('[data-service="plan.standard"][aria-checked="false"]');
  await visit('membership.html');await page.waitForSelector('.plan');assert.equal(await page.locator('.plan').count(),2);
  assert.equal(await page.locator('[data-plan=standard]').count(),0);assert.match(await page.innerText('#accountCard'),/120 次/);
  await page.click('#ordersTab');await page.waitForSelector('.order');assert.match(await page.innerText('#orderRows'),/标准版/);
  assert.deepEqual(errors,[]);console.log('PASS 360px membership, cancel, resume same order, server-only confirmation, trial, rules, profile, tryon, ops, delisting and retained credits');
 }finally{await browser.close();server.close();db.close();fs.rmSync(folder,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1;});
