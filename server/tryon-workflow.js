// One durable TRYON operation. Inspection attempts share its supplier ledger and consent.
const {createHash,randomUUID}=require('node:crypto');
const {db,transaction}=require('./database');
const gateway=require('./ai/local-gateway'),control=require('./ai-control'),store=require('./store');
const progress=new Map();
async function check(owner,input,real,id){
  const version=input.adapterVersion;
  const photos=[
    [input.modelImage,real.modelImage,'person','full_body','人物照'],
    ...input.items.map((i,n)=>[i.image,real.items[n].image,'garment',i.category,i.category])
  ];
  db.prepare('DELETE FROM photo_checks WHERE expires_at<=?').run(Date.now());
  for(const [i,[ref,image,purpose,target,label]] of photos.entries()){
    control.assertCurrent();control.requireConsent(owner);
    const digest=createHash('sha256').update(JSON.stringify([ref,purpose,target,version,'quality-1'])).digest('hex');
    if(db.prepare('SELECT 1 FROM photo_checks WHERE owner=? AND digest=? AND expires_at>?').get(owner,digest,Date.now()))continue;
    progress.set(id,'检查'+label+' · '+(i+1)+' / '+photos.length);
    transaction(()=>{
      if(!control.quota(owner,'INSPECT'))throw control.fail('今日照片检查已达上限，请明天再试',429,'QUOTA');
      store.incr('quota:INSPECT:'+owner+':'+new Date().toISOString().slice(0,10),172800);
    });
    const result=await gateway.run('INSPECT',{image,purpose,target,adapterVersion:version,processingMode:'real'},randomUUID());
    control.assertCurrent();
    if(result.inspection!=='passed'||result.mock||result.fallback){
      throw control.fail(label+'未通过检查。'+(result.reason||'请换一张主体清晰的照片'),422,'INSPECTION_REQUIRED');
    }
    db.prepare('INSERT OR REPLACE INTO photo_checks VALUES(?,?,?)').run(owner,digest,Date.now()+7*86400000);
  }
}
async function generate(owner,input,real,id){
  try{
    await check(owner,input,real,id);
    control.assertCurrent();control.requireConsent(owner);
    progress.set(id,'正在生成试穿图');
    const {workflow,...request}=real;
    return await gateway.run('TRYON',request,id);
  }finally{progress.delete(id);}
}
module.exports={generate,progress};
