'use strict';
// Isolated loopback demonstration. Never import this process into the deployed server.
if(require.main!==module)throw Error('Start as a separate process');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto');
const express=require('express');
const folder=fs.mkdtempSync(path.join(os.tmpdir(),'yxz-local-checkout-'));
const random=()=>crypto.randomBytes(32).toString('hex');
const staffKey=random(),memberKey=crypto.randomBytes(32).toString('base64url'),session=random(),cookie='yxz'+random().slice(0,12);
let entry=random();
for(const key of Object.keys(process.env)){
  if(/^(WX_|ALI_|ALIYUN_|BAIDU_|OPENROUTER_|DASHSCOPE_|PAY_|DM_|AI_|LOCAL_AI_|ADMIN_|OPS_|AUTH_|WEATHER_|TRUST_PROXY|ALLOWED_ORIGINS)/.test(key))delete process.env[key];
}
Object.assign(process.env,{NODE_ENV:'test',DATA_DIR:folder,AUTH_SECRET:random(),MEMBERSHIP_SALES:'off',PAYMENT_PREVIEW:'auto',
  OPS_ACCOUNTS_JSON:JSON.stringify([{name:'体验运营',role:'operator',token:staffKey}])});
global.fetch=async()=>{throw Error('External connections disabled');};
const service=require('../server/server'),{db,ensureUser}=require('../server/database'),auth=require('../server/auth');
const email='visitor@example.invalid',lifetime=4*60*60*1000;
ensureUser(email);
db.prepare('INSERT INTO sessions VALUES(?,?,?,?)').run(crypto.createHash('sha256').update(memberKey).digest('hex'),email,auth.generation(email),Date.now()+lifetime);
const page=require('./build-checkout.cjs')(true);
const consolePage=fs.readFileSync(path.join(__dirname,'../server/ops.html'),'utf8')
  .replace('</head>','<script defer src="/desk.js"></script></head>');
const local=express();
local.disable('x-powered-by');
let origin;
const allowedOps=new Set(['GET /api/ops/session','GET /api/ops/overview','GET /api/ops/services','GET /api/ops/support','GET /api/ops/audit',
  'POST /api/ops/checkout-records/search','POST /api/ops/orders/search']);
const publicFiles=new Set(['/ops/console.js','/ops/console.css','/ops/marks.svg']);
local.get('/favicon.ico',(_req,res)=>res.sendStatus(204));
local.use((req,res,next)=>{
  res.set({'Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Frame-Options':'DENY','X-Content-Type-Options':'nosniff'});
  if(req.headers.host!==origin.slice(7)||req.headers.origin&&req.headers.origin!==origin||
     req.method==='POST'&&req.headers.origin!==origin)return res.sendStatus(403);
  if(allowedOps.has(req.method+' '+req.path))return service(req,res);
  const valid=(req.headers.cookie||'').split(/;\s*/).includes(cookie+'='+session);
  if(req.path==='/'&&req.method==='GET'){
    if(valid)return res.redirect('/pay');
    return res.type('html').send('<meta charset="utf-8"><title>衣先知</title><p>正在连接收银台…</p><script>const key=location.hash.slice(1);history.replaceState(null,"","/");fetch("/enter",{method:"POST",body:key}).then(r=>{if(r.ok)location.replace("/pay");else document.querySelector("p").textContent="请使用本次启动生成的入口打开。"})</script>');
  }
  if(req.path==='/enter')return next();
  if(!valid)return res.status(403).json({error:'请重新打开本机收银台。'});
  if(['GET /api/membership','GET /api/checkout-records','POST /api/checkout-records'].includes(req.method+' '+req.path)){
    req.headers.authorization='Bearer '+memberKey;
    return service(req,res);
  }
  next();
});
local.post('/enter',express.text({limit:'256b'}),(req,res)=>{
  if(!entry||req.body!==entry)return res.sendStatus(403);
  entry=null;
  res.cookie(cookie,session,{httpOnly:true,sameSite:'strict',maxAge:lifetime,path:'/'}).sendStatus(204);
});
local.get('/pay',(req,res)=>res.type('html').send(page));
local.get('/ops',(req,res)=>res.set('Content-Security-Policy',"default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'").type('html').send(consolePage));
local.post('/desk-access',(req,res)=>res.json({key:staffKey}));
local.get('/desk.js',(req,res)=>res.type('js').send(
  'const details=location.hash.slice(1);'+
  'const redirect=new MutationObserver(()=>{if(document.getElementById("shell").hidden)return;redirect.disconnect();'+
  'const tab=document.querySelector("[data-page=records]");tab.click();if(/^XP-[A-F0-9]{20}$/.test(details)){'+
  'const wait=new MutationObserver(()=>{const form=document.getElementById("search");if(!form)return;wait.disconnect();form.elements.id.value=details;form.requestSubmit()});wait.observe(document.getElementById("view"),{childList:true});}});'+
  'redirect.observe(document.getElementById("shell"),{attributes:true});'+
  'fetch("/desk-access",{method:"POST"}).then(r=>r.json()).then(d=>{document.getElementById("secret").value=d.key;document.getElementById("enter").click()});'
));
local.get('/assets/fonts/NotoSansSC-Variable.ttf',(req,res)=>res.sendFile(path.resolve(__dirname,'../assets/fonts/NotoSansSC-Variable.ttf')));
local.use((req,res)=>req.method==='GET'&&publicFiles.has(req.path)?service(req,res):res.sendStatus(404));
const out=path.resolve(__dirname,'../artifacts/checkout');
fs.mkdirSync(out,{recursive:true});
const server=local.listen(0,'127.0.0.1',()=>{
  origin='http://127.0.0.1:'+server.address().port;
  const url=origin+'/#'+entry;
  if(process.send)process.send({url,origin});
  else{
    const launcher=path.join(out,'open-live.html');
    fs.writeFileSync(launcher,'<!doctype html><meta charset="utf-8"><meta name="referrer" content="no-referrer"><title>衣先知</title><a href="'+url+'">打开衣先知收银台</a><script>location.replace(document.querySelector("a").href)</script>');
    console.log('请打开 '+launcher+' 。服务地址 '+origin+'，仅本机可用，四小时后自动关闭。');
  }
});
function stop(){
  server.close(()=>{db.close();fs.rmSync(folder,{recursive:true,force:true});process.exit(0);});
  server.closeAllConnections();
}
setTimeout(stop,lifetime).unref();
process.once('SIGINT',stop);process.once('SIGTERM',stop);
if(process.send){process.once('message',m=>{if(m==='stop')stop();});process.once('disconnect',stop);}
