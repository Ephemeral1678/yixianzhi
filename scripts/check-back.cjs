const {chromium}=require('@playwright/test'),assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs'),crypto=require('node:crypto');
process.env.NODE_ENV='test';process.env.AUTH_SECRET='back-test-secret-at-least-32-characters';
for(const k of ['OPENROUTER_API_KEY','DASHSCOPE_API_KEY','DM_ACCESS_KEY_ID','DM_ACCESS_KEY_SECRET','LOCAL_AI_URL','LOCAL_AI_VERSION','LOCAL_AI_CAPABILITIES'])process.env[k]='';
process.env.DATA_DIR=path.resolve('.tooling/tests/back-'+Date.now());
const app=require('../server/server'),{ensureUser,db}=require('../server/database'),auth=require('../server/auth');
(async()=>{
 const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));const base='http://127.0.0.1:'+server.address().port;
 const browser=await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
 const context=await browser.newContext({viewport:{width:390,height:844}});
 await context.addInitScript(()=>{
  window.__backListeners=[];window.__exitCalls=0;
  window.Capacitor={isNativePlatform:()=>true,Plugins:{
   App:{addListener:(event,cb)=>{window.__backListeners.push({event,cb});return {remove:async()=>{}};},exitApp:async()=>{window.__exitCalls++;}},
   Payment:{},Backup:{}},addListener:()=>{},nativePromise:async()=>{throw Error('unexpected nativePromise')}};
  window.__pressBack=()=>{for(const l of window.__backListeners)if(l.event==='backButton')l.cb({canGoBack:true});};
 });
 const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
 const ready=()=>page.waitForFunction(()=>window.APP_READY);
 const visit=async p=>{await page.goto(base+'/'+p);await ready();};
 const back=async()=>{await page.evaluate(()=>window.__pressBack());await page.waitForTimeout(120);};
 const stack=()=>page.evaluate(()=>JSON.parse(sessionStorage.getItem('yxz-nav-stack')));
 const email='back@example.com',token=crypto.randomBytes(32).toString('base64url');ensureUser(email);
 db.prepare('INSERT INTO sessions VALUES(?,?,?,?)').run(crypto.createHash('sha256').update(token).digest('hex'),email,auth.generation(email),Date.now()+600000);
 try{
  // 退出登录状态：登录 -> 协议 -> 返回登录；登录页再按返回只提示，不离开
  await visit('login.html');assert.deepEqual(await stack(),['login.html']);
  await page.locator('a[href="help.html#terms"]').click();await page.waitForURL('**/help.html#terms');await ready();
  assert.deepEqual(await stack(),['login.html','help.html']);
  await page.locator('header button').click();await page.waitForURL('**/login.html');await ready();
  assert.deepEqual(await stack(),['login.html']);
  await back();assert.equal(new URL(page.url()).pathname,'/login.html');assert.equal(await page.evaluate(()=>window.__exitCalls),0);
  assert.match(await page.locator('.toast').innerText(),/再次点击将退出应用/);
  await back();await page.waitForFunction(()=>window.__exitCalls>=1,null,{timeout:3000});
  // 登录后进入主界面：第一次返回提示，第二次退出；不回到登录页
  await visit('login.html');
  await page.evaluate(async x=>{await LocalState.activate(x.email,x.token,x.generation);Store.set({onboarded:true});await LocalState.flush();},{email,token,generation:auth.generation(email)});
  page.evaluate(()=>{AppNav.replace('home.html');}).catch(()=>{});
  await page.waitForURL('**/home.html');await ready();assert.deepEqual(await stack(),['home.html']);
  await back();assert.equal(new URL(page.url()).pathname,'/home.html');assert.equal(await page.evaluate(()=>window.__exitCalls),0);
  assert.match(await page.locator('.toast').innerText(),/再次点击将退出应用/);
  await back();await page.waitForFunction(()=>window.__exitCalls>=1,null,{timeout:3000});
  // 子页面返回主界面：home -> tryon，返回回到 home，再返回才提示退出
  await visit('home.html');
  page.evaluate(()=>{AppNav.go('tryon.html');}).catch(()=>{});
  await page.waitForURL('**/tryon.html');await ready();assert.deepEqual(await stack(),['home.html','tryon.html']);
  // 系统返回先取消选衣，保留原来的真人试穿预览。再次返回才离开穿搭页。
  await page.click('#showPerson');
  const original=await page.evaluate(()=>Store.get().outfitDraft);
  await page.click('#btnPickClothes');await page.waitForURL('**/tryon.html#pick');
  await page.locator('#clothesPicker #mineGrid [data-i]').first().click();
  await back();await page.waitForURL('**/tryon.html');
  await page.locator('#modelWrap').waitFor({state:'visible'});
  assert.ok(await page.locator('#clothesPicker').isHidden());
  assert.deepEqual(await page.evaluate(()=>Store.get().outfitDraft),original);
  assert.deepEqual(await stack(),['home.html','tryon.html']);
  await back();await page.waitForURL('**/home.html');await ready();assert.deepEqual(await stack(),['home.html']);
  await back();assert.equal(new URL(page.url()).pathname,'/home.html');assert.equal(await page.evaluate(()=>window.__exitCalls),0);
  assert.match(await page.locator('.toast').innerText(),/再次点击将退出应用/);
  // 底部主 tab 作为根页面：在衣橱返回提示退出，不回到其他页面
  await visit('wardrobe.html');await back();
  assert.equal(new URL(page.url()).pathname,'/wardrobe.html');assert.equal(await page.evaluate(()=>window.__exitCalls),0);
  assert.match(await page.locator('.toast').innerText(),/再次点击将退出应用/);
  // 多级页面：我的 -> 设置 -> 账号，逐级返回，最后停在主页面
  await visit('profile.html');
  await page.locator('button[onclick*="settings.html"]').click();await page.waitForURL('**/settings.html');await ready();
  await page.locator('button[onclick*="account.html"]').click();await page.waitForURL('**/account.html');await ready();
  assert.deepEqual(await stack(),['profile.html','settings.html','account.html']);
  await page.locator('.pagehead .iconbtn').click();await page.waitForURL('**/settings.html');await ready();
  assert.deepEqual(await stack(),['profile.html','settings.html']);
  await back();await page.waitForURL('**/profile.html');await ready();assert.deepEqual(await stack(),['profile.html']);
  await page.evaluate(()=>window.__exitCalls=0);await back();
  assert.equal(new URL(page.url()).pathname,'/profile.html');assert.equal(await page.evaluate(()=>window.__exitCalls),0);
  assert.match(await page.locator('.toast').innerText(),/再次点击将退出应用/);
  // 深层页面退出登录后返回栈只保留登录页
  await page.evaluate(async()=>{Store.set({account:{...Store.get().account,token:''}});await LocalState.flush();});
  await page.locator('button[onclick*="settings.html"]').click();await page.waitForURL('**/settings.html');await ready();
  await page.locator('button[onclick*="account.html"]').click();await page.waitForURL('**/account.html');await ready();
  page.evaluate(()=>{AppNav.go('login.html',true);}).catch(()=>{});
  await page.waitForURL('**/login.html');await ready();assert.deepEqual(await stack(),['login.html']);
  assert.deepEqual(errors,[]);
  console.log('PASS: 系统返回键按应用内页面栈返回，主界面/登录/引导页不越界，双击返回退出应用');
 }finally{await browser.close();await new Promise(r=>server.close(r));db.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
