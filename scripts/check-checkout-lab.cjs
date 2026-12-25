const {chromium}=require('@playwright/test'),assert=require('node:assert/strict'),{fork}=require('node:child_process');
const {once}=require('node:events'),path=require('node:path'),fs=require('node:fs');
const lab=fork(path.join(__dirname,'checkout-lab.cjs'),[],{stdio:['ignore','inherit','inherit','ipc']});
const out=path.resolve('artifacts/checkout');
(async()=>{
  const [{url,origin}]=await once(lab,'message');
  let browser;
  try{
    assert.equal((await fetch(origin+'/pay')).status,403);
    assert.equal((await fetch(origin+'/api/ops/checkout-records/search',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:'{}'})).status,403);
    browser=await chromium.launch({executablePath:process.env.CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
    const context=await browser.newContext({viewport:{width:1380,height:900}}),errors=[];
    context.on('page',page=>{page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error'&&!m.text().includes('404'))console.error(m.text());});});
    context.setDefaultTimeout(7000);
    const shop=await context.newPage();
    await shop.goto(url);await shop.waitForURL(origin+'/pay');
    await shop.click('[data-plan=standard]');await shop.click('#viewCheckout');
    await shop.check('[value=alipay]');await shop.click('#reviewChoice');
    await shop.click('#submitChoice');await shop.waitForSelector('#checkoutResult');
    const id=await shop.innerText('#receiptId');assert.match(id,/^XP-[0-9A-F]{20}$/);
    await shop.screenshot({path:path.join(out,'linked-result.png')});
    await shop.click('#closeChoice');
    const open=context.waitForEvent('page');await shop.click('a[href="/ops"]');const ops=await open;
    await ops.waitForSelector('.metric');
    assert.equal(await ops.innerText('.metric:first-child strong'),'¥0.00');
    assert.doesNotMatch(await ops.innerText('body'),/体验支付|XP-/);
    await ops.click('[data-page="orders"]');await ops.waitForSelector('#search');
    assert.equal(await ops.locator('[data-go="records"]').count(),0);
    assert.equal(await ops.locator('[data-detail]').count(),0);
    assert.deepEqual(errors,[]);console.log('PASS local checkout to separate browser tab, hidden preview records, zero gross, no reissue');
  }finally{await browser?.close();if(lab.connected)lab.send('stop');}
})().catch(e=>{console.error(e);process.exitCode=1;});
