const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {spawnSync}=require('node:child_process'),crypto=require('node:crypto'),express=require('express'),{chromium}=require('@playwright/test');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'yxz-prod-'));
const output=path.join(dir,'www');
function build(mode,apiOrigin){
 const run=spawnSync(process.execPath,['scripts/build-web.cjs',mode],{cwd:dir,env:{...process.env,APP_API_ORIGIN:apiOrigin},encoding:'utf8'});
 return run.status;
}
(async()=>{
 let browser,server;
 try {
  const entries=['package.json','scripts/build-web.cjs','scripts/web-files.cjs','css','assets','js',...require('./web-files.cjs')];
  for(const name of entries)fs.cpSync(name,path.join(dir,name),{recursive:true});
  assert.notEqual(build('--release',''),0);assert.notEqual(build('--release','http://example.org'),0);
  assert.notEqual(build('--release','https://admin@example.org'),0);
  const origin='https://app.example.invalid';
  assert.equal(build('--release',origin),0);
  assert.ok(!fs.existsSync(path.join(output,'server')));
  assert.ok(!fs.existsSync(path.join(output,'ops.html')));
  const site=express();site.use(express.static(output));
  server=site.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));
  const base='http://127.0.0.1:'+server.address().port;
  browser=await chromium.launch({executablePath:process.env.CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
  const page=await browser.newPage({viewport:{width:375,height:812}});
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',route=>route.request().url().startsWith(base+'/')?route.continue():route.abort());
  await page.addInitScript(()=>localStorage.setItem('yxz-connection','{"mode":"demo","base":"https://other.example.invalid"}'));
  async function visit(name){
    await page.goto(base+'/'+name+'.html');await page.waitForFunction(()=>window.APP_READY,null,{timeout:6000});
    assert.equal(await page.evaluate(()=>AppAPI.demo),false);
    assert.equal(await page.locator('#endpoint,#save,#demo,.connection-link,#modalReset').count(),0);
  }
  for(const name of ['login','settings','connection']){
    await visit(name);assert.equal(await page.evaluate(()=>AppAPI.base),origin);
  }
  for(const id of ['syncNow','export','import'])assert.ok(await page.locator('#'+id).isVisible());
  assert.equal(build('--production-web',''),0);
  await visit('login');assert.equal(await page.evaluate(()=>AppAPI.base),base);
  assert.deepEqual(errors,[]);
  // Never load developer credentials. Configure the production process after requiring the test loader.
  Object.assign(process.env,{NODE_ENV:'test',DATA_DIR:path.join(dir,'prod-db'),AUTH_SECRET:crypto.randomUUID(),DEMO_MODE:'true',
    DM_ACCESS_KEY_ID:'',DM_ACCESS_KEY_SECRET:'',OPENROUTER_API_KEY:'',DASHSCOPE_API_KEY:'',LOCAL_AI_URL:'',LOCAL_AI_VERSION:'',AI_IMAGE_PROVIDER:'local'});
  require('../server/ai/config');process.env.NODE_ENV='production';
  const app=require('../server/server');
  const svc=app.listen(0,'127.0.0.1');await new Promise(r=>svc.once('listening',r));
  try{
    const api='http://127.0.0.1:'+svc.address().port+'/api/';
    const health=await (await fetch(api+'health')).json();assert.equal(health.demo,false);assert.equal(health.aiReady,false);
    const otp=await fetch(api+'auth/send-code',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:'test@example.com'})});
    assert.equal(otp.status,503);assert.ok(!(await otp.json()).devCode);
  }finally{svc.close();require('../server/database').db.close();}
  console.log('PASS HTTPS pin, no debug controls, sync and backup present, same-origin web, production OTP fail-closed');
 }finally{if(browser)await browser.close();if(server)server.close();fs.rmSync(dir,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1;});
