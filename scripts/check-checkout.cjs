'use strict';
const {chromium}=require('@playwright/test');
const assert=require('node:assert/strict'),crypto=require('node:crypto'),fs=require('node:fs');
const os=require('node:os'),path=require('node:path'),{pathToFileURL}=require('node:url');
const dir=path.resolve('artifacts/checkout'),folder=fs.mkdtempSync(path.join(os.tmpdir(),'yxz-checkout-'));
Object.assign(process.env,{NODE_ENV:'test',AUTH_SECRET:crypto.randomUUID(),DATA_DIR:folder,PAYMENT_PREVIEW:'auto',
  PAY_PUBLIC_ORIGIN:'',MEMBERSHIP_SALES:'off',WX_MCH_ID:'',ALI_SELLER_ID:'',DM_ACCESS_KEY_ID:'',DM_ACCESS_KEY_SECRET:'',AI_IMAGE_PROVIDER:'local',LOCAL_AI_URL:''});
global.fetch=async()=>{throw Error('External traffic disabled');};
const app=require('../server/server'),auth=require('../server/auth'),billing=require('../server/billing');
const {ensureUser,db}=require('../server/database'),pay=require('../server/payments');
pay.query=pay.checkout=async()=>{throw Error('unexpected wallet call');};
const email='checkout@example.com',token=crypto.randomBytes(32).toString('base64url');
const errors=[],calls=[],remote=[];
async function capture(page,name){
  await page.evaluate(async()=>{await document.fonts.ready;await Promise.all(document.getAnimations().map(a=>a.finished.catch(()=>{})));});
  const layout=await page.evaluate(()=>{
    const popup=document.querySelector('dialog[open]');
    return {fits:document.documentElement.scrollWidth<=innerWidth&&(!popup||popup.scrollWidth<=popup.clientWidth),cta:!popup||popup.querySelector('section:not([hidden]) .btn').getBoundingClientRect().bottom<=innerHeight};
  });
  assert.ok(layout.fits&&layout.cta,name+' layout');
  await page.screenshot({path:path.join(dir,name+'.png')});
}
async function flow(page,name){
  await page.click('[data-plan=standard]');
  assert.equal(await page.innerText('#total'),'¥29');
  assert.equal(await page.locator('.plan[aria-pressed=true]').count(),1);
  const mark=await page.locator('.plan[aria-pressed=true] .pack-mark').boundingBox();
  assert.equal(mark.width,21);assert.equal(mark.height,21);
  await capture(page,name+'-plans');
  await page.click('#viewCheckout');
  const sheet=page.locator('#checkoutView');
  assert.equal(await sheet.locator('[value=wechat]').isChecked(),true);
  assert.equal(await sheet.locator('#choiceAmount strong').textContent(),'29.00');
  await sheet.locator('[value=alipay]').check();await capture(page,name+'-methods');
  await page.click('#reviewChoice');
  assert.equal(await page.innerText('#choiceChannel'),'支付宝');assert.match(await page.innerText('#choiceCredits'),/120/);
  assert.match(await page.innerText('#paymentDetails'),/不扣款/);await capture(page,name+'-details');
  await page.click('#editChoice');assert.equal(await sheet.locator('[value=alipay]').isChecked(),true);
  await sheet.locator('[value=wechat]').check();await page.click('#reviewChoice');
  assert.equal(await page.innerText('#choiceChannel'),'微信支付');
  await page.click('#submitChoice');await page.waitForSelector('#checkoutResult');
  assert.match(await page.innerText('#checkoutResult'),/¥0\.00/);
  assert.equal(await page.isVisible('#receiptId'),name.startsWith('app-'));
  await capture(page,name+'-result');
  await page.click('#finishChoice');await sheet.waitFor({state:'hidden'});
  await page.click('[data-plan=premium]');await page.click('#viewCheckout');
  assert.equal(await sheet.locator('#choiceAmount strong').textContent(),'49.00');
  await page.keyboard.press('Escape');await sheet.waitFor({state:'hidden'});
  assert.doesNotMatch(await page.innerText('body'),/mock|测试版|演示模式|支付成功|已到账/i);
}
(async()=>{
  ensureUser(email);
  db.prepare('INSERT INTO sessions VALUES(?,?,?,?)').run(crypto.createHash('sha256').update(token).digest('hex'),email,auth.generation(email),Date.now()+600000);
  const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));
  const base='http://127.0.0.1:'+server.address().port;
  let browser;
  try{
    browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe'});
    const page=await browser.newPage({viewport:{width:390,height:844}});
    page.setDefaultTimeout(7000);
    page.on('pageerror',e=>errors.push(e.message));
    page.on('request',req=>{
      const url=req.url();
      if(/^https?:/.test(url)&&!url.startsWith(base+'/'))remote.push(url);
      if(req.method()==='POST'&&/\/api\/(?:orders|payments|ai\/operations|segment\/start)/.test(url))calls.push([req.method(),url]);
    });
    await page.route('**/*',route=>{
      const url=route.request().url();
      return url.startsWith('file:')||url.startsWith(base+'/')?route.continue():route.abort();
    });
    await page.goto(pathToFileURL(path.join(dir,'yixianzhi-checkout.html')).href);
    for(const [width,height] of [[390,844],[1280,800]]){
      await page.setViewportSize({width,height});await flow(page,'offline-'+width);
    }
    assert.equal(await page.evaluate(()=>performance.getEntriesByType('resource').length),0);
    await page.addInitScript(()=>{
      window.walletCalls=[];
      window.Capacitor={isNativePlatform:()=>true,Plugins:{
        Payment:{pay:async()=>walletCalls.push('pay'),consumeCancel:async()=>walletCalls.push('cancel')},
        App:{addListener:()=>({remove:async()=>{}}),exitApp:async()=>{}}
      },addListener:()=>({remove:async()=>{}}),nativePromise:async()=>{throw Error('bridge called');}};
    });
    const visit=async url=>{await page.goto(base+'/'+url);await page.waitForFunction(()=>window.APP_READY);};
    await visit('login.html');
    await page.evaluate(async x=>{await LocalState.activate(x.email,x.token,x.generation);Store.set({onboarded:true});await LocalState.flush();},{email,token,generation:auth.generation(email)});
    await visit('membership.html');await page.waitForSelector('#viewCheckout');
    const account=billing.account(email);
    for(const [width,height] of [[360,640],[390,844],[430,932]]){
      await page.setViewportSize({width,height});await flow(page,'app-'+width);
    }
    const attempts=[];
    await page.route('**/api/checkout-records',async route=>{
      attempts.push(route.request().postDataJSON().requestId);
      const r=await route.fetch();
      if(attempts.length===1)return route.abort('failed');
      return route.fulfill({response:r});
    });
    async function start(){
      await page.click('[data-plan=basic]');await page.click('#viewCheckout');await page.click('#reviewChoice');
      await page.evaluate(()=>{document.querySelector('#submitChoice').click();document.querySelector('#submitChoice').click();});
    }
    await start();await page.waitForSelector('#choiceError:not(:empty)');
    assert.equal(await page.isVisible('#checkoutResult'),false);
    await page.reload();await page.waitForSelector('#viewCheckout');await start();
    await page.waitForSelector('#checkoutResult');assert.equal(attempts.length,2);assert.equal(attempts[0],attempts[1]);
    const id=await page.innerText('#receiptId');await page.click('#finishChoice');
    assert.equal(db.prepare('SELECT count(*) n FROM checkout_records').get().n,4);
    await page.click('#ordersTab');await page.waitForSelector('.receipt-row');
    assert.ok((await page.innerText('#orderRows')).includes(id));
    await page.click('#plansTab');await page.waitForSelector('#viewCheckout');
    await page.unroute('**/api/checkout-records');
    let release,started;
    const gate=new Promise(r=>release=r),inProgress=new Promise(r=>started=r);
    await page.route('**/api/checkout-records',async route=>{
      const r=await route.fetch();started();await gate;await route.fulfill({response:r});
    });
    await start();await inProgress;await page.click('#closeChoice');
    await page.click('[data-plan=premium]');await page.click('#viewCheckout');
    const received=page.waitForResponse(r=>r.url().endsWith('/api/checkout-records'));
    release();await received;await page.waitForTimeout(100);
    assert.ok(!(await page.isVisible('#checkoutResult')));assert.match(await page.innerText('#choiceName'),/300/);
    await page.click('#closeChoice');await page.unroute('**/api/checkout-records');
    await page.click('#viewCheckout');await page.click('#reviewChoice');
    await page.evaluate(()=>{LocalState.epoch++;document.querySelector('#submitChoice').click();});
    assert.equal(db.prepare('SELECT count(*) n FROM checkout_records').get().n,5);
    await visit('membership.html');await page.waitForSelector('#viewCheckout');
    await page.click('#viewCheckout');
    await page.evaluate(()=>{document.querySelector('#confirmPay').click();document.querySelector('#buy').click();});
    assert.ok(await page.isVisible('#checkoutView'));assert.ok(!await page.isVisible('#cashier'));
    await page.evaluate(()=>{location.hash='#rules';});await page.waitForSelector('#rules');
    assert.ok(!await page.isVisible('#checkoutView'));
    await page.click('#plansTab');await page.waitForSelector('#viewCheckout');
    assert.deepEqual(await page.evaluate(()=>walletCalls),[]);
    assert.equal(await page.evaluate(()=>localStorage.getItem('yxz-pay:'+LocalState.key)),null);
    assert.deepEqual(billing.account(email),account);
    for(const table of ['orders','payment_receipts','subscriptions','credit_usage','ai_operations']){
      assert.equal(db.prepare('SELECT count(*) n FROM '+table).get().n,0,table);
    }
    await page.route('**/api/membership',async route=>{
      const response=await route.fetch(),body=await response.json();delete body.checkoutMode;
      await route.fulfill({response,json:body});
    });
    await visit('membership.html');await page.waitForSelector('.plan');
    assert.ok(!await page.isVisible('#viewCheckout'));assert.ok(await page.isDisabled('#buy'));
    assert.deepEqual(errors,[]);assert.deepEqual(calls,[]);assert.deepEqual(remote,[]);
    console.log('PASS checkout standalone (file, no resources), app 360/390/430, completed receipts, lost response, reload/retry, late reply, old server, zero wallet or real orders');
  }finally{await browser?.close();server.close();db.close();fs.rmSync(folder,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1;});
