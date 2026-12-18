const {test,before,after}=require('node:test'),assert=require('node:assert/strict'),path=require('node:path'),crypto=require('node:crypto'),sharp=require('sharp');
process.env.NODE_ENV='test';process.env.AUTH_SECRET='builtin-adapter-tests-secret-0000000';process.env.DATA_DIR=path.resolve('.tooling/tests/builtin-ai-'+Date.now());
for(const k of ['OPENROUTER_API_KEY','DASHSCOPE_API_KEY','DM_ACCESS_KEY_ID','DM_ACCESS_KEY_SECRET','LOCAL_AI_URL','LOCAL_AI_VERSION','LOCAL_AI_CAPABILITIES'])process.env[k]='';
Object.assign(process.env,{
 AI_IMAGE_PROVIDER:'builtin',ALIYUN_BAILIAN_API_KEY:'ali-test-key',ALIYUN_BAILIAN_BASE_URL:'https://aliyun.test',
 ALIYUN_INSPECT_MODEL:'qwen-3-plus',ALIYUN_TRYON_MODEL:'qwen-image-3.0-pro',ALIYUN_RECOMMEND_MODEL:'qwen-3-plus',ALIYUN_VALIDATE_MODEL:'qwen-3-plus',
 BAIDU_API_KEY:'baidu-test-key',BAIDU_SECRET_KEY:'baidu-test-secret',BAIDU_CUTOUT_MODEL:'baidu-image-process-segment',
 AI_GLOBAL_DAILY_MICRO_USD:'10000000',AI_USER_DAILY_MICRO_USD:'5000000',AI_MAX_ALIYUN_MICRO_USD:'1000',AI_MAX_BAIDU_MICRO_USD:'1000',
 AI_MAX_OPERATION_MICRO_USD:'100000',QUOTA_INSPECT_PER_DAY:'100',QUOTA_CUTOUT_PER_DAY:'100',QUOTA_TRYON_PER_DAY:'100',QUOTA_RECOMMEND_PER_DAY:'100',QUOTA_VALIDATE_PER_DAY:'100'
});

const nativeFetch=global.fetch;let calls=[],handler;
global.fetch=async(url,opts={})=>{const u=String(url);
 if(!u.startsWith('https://aliyun.test')&&!u.startsWith('https://oss.aliyun.test')&&!u.startsWith('https://aip.baidubce.com'))throw Error('External calls forbidden: '+u);
 const req={url:u,method:opts.method||'GET',headers:opts.headers||{},body:opts.body===undefined?undefined:String(opts.body)};
 calls.push(req);return handler(req,opts);
};
const json=(value,status=200)=>new Response(JSON.stringify(value),{status,headers:{'Content-Type':'application/json'}});
const service=require('../server/ai-service'),control=require('../server/ai-control'),gateway=require('../server/ai/local-gateway'),sync=require('../server/sync-v2'),media=require('../server/media'),auth=require('../server/auth'),{db,ensureUser}=require('../server/database'),baidu=require('../server/ai/baidu');
let image,portrait,ref,cutout,resultPng,cutoutPng;
const owners=[];
function owner(name){const email=name+'-'+owners.length+'@example.com';owners.push(email);ensureUser(email);control.setConsent(email,'ai_processing',true);return email;}
async function done(email,id){for(let i=0;i<400;i++){const r=control.output(control.owned(email,id));if(!['queued','running'].includes(r.status))return r;await new Promise(r=>setTimeout(r,5));}throw Error('test task timeout');}
function addItem(email,id,source){const old=sync.get(email,'customItems',id);return sync.push(email,{mutationId:crypto.randomUUID(),changes:[{kind:'customItems',id,expectedVersion:old?.version||0,deleted:false,data:{id,name:'上衣',cat:'上衣',dataUrl:source,originalImage:source,ownership:'owned'}}]}).results[0].current;}
function defaultHandler(req){
 if(req.url.includes('/oauth/2.0/token'))return json({access_token:'baidu-token-1',expires_in:2592000});
 if(req.url.includes('/rest/2.0/image-process/v1/segment'))return json({log_id:9,image:cutoutPng.toString('base64')});
 if(req.url.endsWith('/compatible-mode/v1/chat/completions')){
  const body=JSON.parse(req.body);const content=body.messages[0].content;const text=Array.isArray(content)?content.filter(c=>c.type==='text').map(c=>c.text).join('\n'):String(content);
  if(text.includes('图片准入质检模型'))return json({choices:[{message:{content:JSON.stringify({pass:true,fail_reasons:[],primary_reason:'',confidence:0.9,short_observation:'ok'})}}]});
  if(text.includes('穿搭搭配助手'))return json({choices:[{message:{content:JSON.stringify({items:['a','b','c'],reason:'通勤协调'})}}]});
  return json({choices:[{message:{content:JSON.stringify({status:'passed',reason:'单件衣物',suggestions:{category:'上衣'}})}}]});
 }
 if(req.url.includes('/api/v1/services/aigc/multimodal-generation/generation'))return json({output:{choices:[{message:{content:[{image:'https://oss.aliyun.test/result.png'}]}}]},usage:{total_tokens:12},request_id:'req-1'});
 if(req.url.startsWith('https://oss.aliyun.test/'))return new Response(resultPng,{status:200,headers:{'Content-Type':'image/png'}});
 throw Error('Unexpected URL: '+req.url);
}
before(async()=>{image='data:image/png;base64,'+(await sharp({create:{width:64,height:64,channels:3,background:'#e8b320'}}).png().toBuffer()).toString('base64');
 portrait='data:image/png;base64,'+(await sharp({create:{width:72,height:96,channels:3,background:'#d8d8d8'}}).png().toBuffer()).toString('base64');
 const transparent=await sharp({create:{width:64,height:64,channels:4,background:{r:0,g:0,b:0,alpha:0}}}).png().toBuffer();
 const inner=await sharp({create:{width:32,height:32,channels:4,background:{r:230,g:160,b:30,alpha:1}}}).png().toBuffer();
 cutout='data:image/png;base64,'+(await sharp(transparent).composite([{input:inner,left:16,top:16}]).png().toBuffer()).toString('base64');
 cutoutPng=Buffer.from(cutout.split(',')[1],'base64');
 resultPng=await sharp({create:{width:128,height:128,channels:3,background:'#ffffff'}}).png().toBuffer();
 handler=defaultHandler;});
after(async()=>{global.fetch=nativeFetch;db.close();});

test('builtin provider advertises configured capabilities and rejects missing keys or budgets',()=>{
 const caps=gateway.capabilities();assert.equal(caps.INSPECT.available,true);assert.equal(caps.TRYON.available,true);assert.equal(caps.CUTOUT.available,true);
 assert.doesNotThrow(()=>service.configured('RECOMMEND'));assert.doesNotThrow(()=>service.configured('VALIDATE'));
 assert.match(gateway.version(),/^builtin-v1:[a-f0-9]{32}$/);
 process.env.BAIDU_API_KEY='';let c=gateway.capabilities();assert.equal(c.CUTOUT.available,false);assert.match(c.CUTOUT.reason,/去背景服务尚未配置/);assert.equal(c.INSPECT.available,true);
 process.env.BAIDU_API_KEY='baidu-test-key';process.env.AI_MAX_ALIYUN_MICRO_USD='0';c=gateway.capabilities();assert.equal(c.INSPECT.available,false);assert.equal(c.INSPECT.code,'BUDGET_DISABLED');process.env.AI_MAX_ALIYUN_MICRO_USD='1000';
});
test('inspect uses Bailian OpenAI-compatible chat with server-side key and records budget',async()=>{
 const o=owner('inspect'),before=calls.length;
 const result=await done(o,service.start(o,'INSPECT',{image,purpose:'garment',target:'上衣'}).operationId);
 assert.equal(result.status,'done');assert.equal(result.inspection,'passed');assert.equal(result.reason,'单件衣物');assert.equal(result.suggestions.category,'上衣');
 const req=calls.slice(before).find(c=>c.url.endsWith('/compatible-mode/v1/chat/completions'));assert.ok(req);
 assert.equal(req.headers.Authorization,'Bearer ali-test-key');const body=JSON.parse(req.body);assert.equal(body.model,'qwen-3-plus');assert.equal(body.enable_thinking,false);
 assert.equal(body.messages[0].content[0].image_url.url,image);
 const usage=db.prepare('SELECT provider,model,reserved,status FROM ai_usage WHERE owner=? ORDER BY rowid DESC LIMIT 1').get(o);
 assert.deepEqual({...usage},{provider:'aliyun',model:'qwen-3-plus',reserved:1000,status:'returned'});
});
test('integrated try-on checks every photo then generates with qwen-image and validates the returned image',async()=>{
 const o=owner('tryon1'),before=calls.length;
 const result=await done(o,service.start(o,'TRYON',{workflow:'checked-v1',modelImage:portrait,items:[{id:'c1',category:'上衣',image}],modelId:'m1',context:{date:'2026-12-13',scene:'通勤',temperature:10}}).operationId);
 assert.equal(result.status,'done');assert.match(result.image,/^media:[a-f0-9]{64}$/);
 const inspectCalls=calls.slice(before).filter(c=>c.url.endsWith('/compatible-mode/v1/chat/completions'));assert.equal(inspectCalls.length,2);
 const gen=calls.slice(before).find(c=>c.url.includes('/api/v1/services/aigc/multimodal-generation/generation'));assert.ok(gen);
 const body=JSON.parse(gen.body);assert.equal(body.model,'qwen-image-3.0-pro');assert.equal(body.parameters.size,'866*1155');const content=body.input.messages[0].content;
 assert.equal(content.length,3);assert.ok(content[0].image.startsWith('data:image/'));assert.ok(content[1].image.startsWith('data:image/'));assert.match(content[2].text,/图1是试穿者/);assert.match(content[2].text,/构图、人物大小与位置/);
 const stored=media.read(o,result.image.slice(6));const outMeta=await sharp(Buffer.from(stored.split(',')[1],'base64')).metadata();
 assert.deepEqual({width:outMeta.width,height:outMeta.height},{width:866,height:1155});
 const record=sync.get(o,'history',result.record.id);assert.ok(record&&!record.deleted);
});
test('try-on with three garments folds garment references into one board to stay within provider image limit',async()=>{
 const o=owner('tryon3'),before=calls.length;
 const items=[{id:'g1',category:'上衣',image},{id:'g2',category:'下装',image},{id:'g3',category:'鞋子',image}];
 const result=await done(o,service.start(o,'TRYON',{workflow:'checked-v1',modelImage:portrait,items,modelId:'m1',context:{date:'2026-12-13',scene:'通勤',temperature:10}}).operationId);
 assert.equal(result.status,'done');
 const gen=calls.slice(before).find(c=>c.url.includes('/api/v1/services/aigc/multimodal-generation/generation'));assert.ok(gen);
 const body=JSON.parse(gen.body);assert.equal(body.parameters.size,'866*1155');
 const content=body.input.messages[0].content;assert.equal(content.length,3);assert.equal(content.filter(c=>c.image).length,2);
 assert.match(content[2].text,/衣物参考拼图，从左到右依次为：上衣、下装、鞋子/);
});
test('try-on output size follows the model photo aspect ratio within provider limits',()=>{
 const aliyun=require('../server/ai/aliyun');
 for(const [w,h,ew,eh] of [[1024,1536,1024,1536],[72,96,866,1155],[1200,900,1200,900],[120,2000,512,2048],[2000,4000,1024,2048]]){
  const s=aliyun.tryonSize({width:w,height:h});assert.deepEqual(s,{width:ew,height:eh});
  assert.ok(s.width>=512&&s.width<=2048&&s.height>=512&&s.height<=2048&&s.width*s.height<=2048*2048);
 }
});
test('try-on frame normalizes any provider output to the model photo aspect ratio',async()=>{
 const {frameImage}=require('../server/ai/tryon-frame');
 const wide='data:image/png;base64,'+(await sharp({create:{width:400,height:120,channels:3,background:'#ffffff'}}).png().toBuffer()).toString('base64');
 const framed=await frameImage(wide,portrait);
 const meta=await sharp(Buffer.from(framed.split(',')[1],'base64')).metadata();
 assert.deepEqual({width:meta.width,height:meta.height},{width:866,height:1155});
});
test('cutout exchanges Baidu token and requests rgba segment, preserving original and transparent result',async()=>{
 const o=owner('cutout'),source=media.upload(o,image);addItem(o,'bcut',source);
 const inspection=await done(o,service.start(o,'INSPECT',{image:source,purpose:'garment',target:'上衣'}).operationId);assert.equal(inspection.inspection,'passed');
 const before=calls.length;
 const result=await done(o,service.start(o,'CUTOUT',{image:source,itemId:'bcut',target:'上衣',inspectionId:inspection.operationId}).operationId);
 assert.equal(result.status,'done');assert.equal(result.applied,true);
 const item=sync.get(o,'customItems','bcut').data;assert.equal(item.originalImage,source);assert.notEqual(item.cutoutImage,source);
 const stored=media.read(o,item.cutoutImage.slice(6));assert.ok(stored.startsWith('data:image/png;base64,'));
 const storedMeta=await sharp(Buffer.from(stored.split(',')[1],'base64')).metadata();assert.equal(storedMeta.width,64);assert.equal(storedMeta.height,64);assert.equal(storedMeta.hasAlpha,true);
 const newCalls=calls.slice(before);const tokenCall=newCalls.find(c=>c.url.includes('/oauth/2.0/token'));
 assert.ok(tokenCall);assert.match(tokenCall.url,/client_id=baidu-test-key/);assert.match(tokenCall.url,/client_secret=baidu-test-secret/);
 const seg=newCalls.find(c=>c.url.includes('/rest/2.0/image-process/v1/segment'));assert.ok(seg);assert.match(seg.url,/access_token=baidu-token-1/);
 const body=JSON.parse(seg.body);assert.equal(body.method,'auto');assert.equal(body.refine_mask,'true');assert.equal(body.return_form,'rgba');
 const prepared=Buffer.from(body.image,'base64');const meta=await sharp(prepared).metadata();assert.equal(meta.width,128);assert.equal(meta.height,128);
 const usage=db.prepare('SELECT provider,model,reserved,status FROM ai_usage WHERE owner=? ORDER BY rowid DESC LIMIT 1').get(o);
 assert.deepEqual({...usage},{provider:'baidu',model:'baidu-image-process-segment',reserved:1000,status:'returned'});
});
test('opaque cutout response fails and keeps original image',async()=>{
 const o=owner('cutout-opaque'),source=media.upload(o,image);addItem(o,'opaque',source);
 const inspection=await done(o,service.start(o,'INSPECT',{image:source,purpose:'garment',target:'上衣'}).operationId);
 const prior=handler;handler=(req)=>req.url.includes('/rest/2.0/image-process/v1/segment')?json({log_id:1,image:Buffer.from(image.split(',')[1],'base64').toString('base64')}):defaultHandler(req);
 try{
  const result=await done(o,service.start(o,'CUTOUT',{image:source,itemId:'opaque',target:'上衣',inspectionId:inspection.operationId}).operationId);
  assert.equal(result.status,'failed');assert.match(result.error,/透明 PNG/);
  const item=sync.get(o,'customItems','opaque').data;assert.equal(item.originalImage,source);assert.equal(item.cutoutImage||null,null);
 }finally{handler=prior;}
});
test('builtin recommendation and photo quality use Bailian chat instead of OpenRouter',async()=>{
 const o=owner('text');
 const wardrobe=[{id:'a',category:'上衣',name:'白衬衫',custom:true},{id:'b',category:'下装',name:'黑裤',custom:true},{id:'c',category:'鞋子',name:'皮鞋',custom:true}];
 const rec=await done(o,service.start(o,'RECOMMEND',{wardrobe,around:null,context:{date:'2026-12-13',scene:'通勤',temperature:10}}).operationId);
 assert.equal(rec.status,'done');assert.deepEqual(rec.items,['a','b','c']);assert.equal(rec.fallback,undefined);
 const qc=await done(o,service.start(o,'VALIDATE',{image}).operationId);
 assert.equal(qc.status,'done');assert.equal(qc.pass,true);
 const models=calls.slice(-2).map(c=>JSON.parse(c.body).model);assert.deepEqual(models,['qwen-3-plus','qwen-3-plus']);
});
test('Baidu token is cached across cutout operations instead of exchanged each time',async()=>{
 const o=owner('cutout-token');const s1=media.upload(o,image);addItem(o,'t1',s1);addItem(o,'t2',s1);baidu.resetTokenCache();
 const insp=await done(o,service.start(o,'INSPECT',{image:s1,purpose:'garment',target:'上衣'}).operationId);assert.equal(insp.inspection,'passed');
 const before=calls.length;
 for(const itemId of ['t1','t2']){const r=await done(o,service.start(o,'CUTOUT',{image:s1,itemId,target:'上衣',inspectionId:insp.operationId}).operationId);assert.equal(r.status,'done');}
 const tokens=calls.slice(before).filter(c=>c.url.includes('/oauth/2.0/token'));
 assert.equal(tokens.length,1);
});
test('Aliyun cutout routes to qwen-image-2.1-pro and keeps transparent PNG at original dimensions',async()=>{
 const priorEnv=process.env.ALIYUN_CUTOUT_MODEL,priorHandler=handler;
 const versionBefore=gateway.version();
 process.env.ALIYUN_CUTOUT_MODEL='qwen-image-2.1-pro';
 assert.notEqual(gateway.version(),versionBefore);
 assert.match(gateway.version(),/^builtin-v1:[a-f0-9]{32}$/);
 const transparent=await sharp({create:{width:96,height:64,channels:4,background:{r:0,g:0,b:0,alpha:0}}}).png().toBuffer().then(async(base)=>sharp(base).composite([{input:await sharp({create:{width:48,height:24,channels:4,background:{r:220,g:180,b:90,alpha:1}}}).png().toBuffer(),left:24,top:20}]).png().toBuffer());
 handler=(req)=>{
  if(req.url.includes('/api/v1/services/aigc/multimodal-generation/generation')){
   const body=JSON.parse(req.body),text=(body.input.messages[0].content||[]).find((part)=>part.text)?.text||'';
   if(text.includes('透明背景'))return json({output:{choices:[{message:{content:[{image:'https://oss.aliyun.test/cutout.png'}]}}]},request_id:'cut-req'});
  }
  if(req.url==='https://oss.aliyun.test/cutout.png')return new Response(transparent,{status:200,headers:{'Content-Type':'image/png'}});
  return defaultHandler(req);
 };
 try{
  const o=owner('aliyun-cutout'),source=media.upload(o,image);addItem(o,'acut',source);
  const insp=await done(o,service.start(o,'INSPECT',{image:source,purpose:'garment',target:'上衣'}).operationId);assert.equal(insp.inspection,'passed');
  const before=calls.length;
  const result=await done(o,service.start(o,'CUTOUT',{image:source,itemId:'acut',target:'上衣',inspectionId:insp.operationId}).operationId);
  assert.equal(result.status,'done');assert.equal(result.applied,true);
  const newCalls=calls.slice(before);assert.equal(newCalls.some((c)=>c.url.includes('aip.baidubce.com')),false);
  const gen=newCalls.find((c)=>c.url.includes('/api/v1/services/aigc/multimodal-generation/generation'));assert.ok(gen);
  const body=JSON.parse(gen.body);assert.equal(body.model,'qwen-image-2.1-pro');
  const content=body.input.messages[0].content;assert.equal(content.length,2);assert.ok(content[0].image.startsWith('data:image/png;base64,'));assert.match(content[1].text,/真实 Alpha 透明通道/);assert.match(content[1].text,/不要绘制棋盘格/);
  const item=sync.get(o,'customItems','acut').data,stored=Buffer.from(media.read(o,item.cutoutImage.slice(6)).split(',')[1],'base64');
  const meta=await sharp(stored).metadata();assert.equal(meta.width,64);assert.equal(meta.height,64);assert.equal(meta.hasAlpha,true);
  assert.equal((await sharp(stored).stats()).isOpaque,false);
  const usage=db.prepare('SELECT provider,model,status FROM ai_usage WHERE owner=? ORDER BY rowid DESC LIMIT 1').get(o);
  assert.deepEqual({...usage},{provider:'aliyun',model:'qwen-image-2.1-pro',status:'returned'});
 }finally{
  handler=priorHandler;
  if(priorEnv===undefined)delete process.env.ALIYUN_CUTOUT_MODEL;else process.env.ALIYUN_CUTOUT_MODEL=priorEnv;
 }
});
