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
    const open=context.waitForEvent('page');await shop.click('#checkoutResult a');const ops=await open;
    await ops.waitForSelector('#recordRows tr');
    await ops.waitForFunction(id=>document.querySelector('#search input[name=id]')?.value===id,id);
    await ops.waitForSelector('#recordRows tr');
    const row=await ops.innerText('#recordRows');
    for(const piece of [id,'标准版','支付宝','¥29.00','¥0.00'])assert.ok(row.includes(piece),piece);
    await ops.evaluate(()=>document.fonts.ready);
    await ops.screenshot({path:path.join(out,'linked-records.png')});
    await ops.click('[data-page=home]');await ops.waitForSelector('.checkout-summary');
    assert.equal(await ops.innerText('.metric:first-child strong'),'¥0.00');
    assert.match(await ops.innerText('.checkout-summary'),/29\.00/);
    await ops.screenshot({path:path.join(out,'linked-overview.png'),fullPage:true});
    await ops.click('[data-action=receipts]');await ops.waitForSelector('#recordRows tr');
    await ops.reload();await ops.waitForSelector('#recordRows tr');assert.ok((await ops.innerText('#recordRows')).includes(id));
    assert.equal(await ops.locator('[data-detail]').count(),0);
    assert.deepEqual(errors,[]);console.log('PASS local checkout to separate browser tab, matching receipt, persisted refresh, zero gross, no reissue');
  }finally{await browser?.close();if(lab.connected)lab.send('stop');}
})().catch(e=>{console.error(e);process.exitCode=1;});
