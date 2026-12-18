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
      const reason=String(result.reason||'').trim().slice(0,200);
      const person=purpose==='person';
      let message;
      if(person){
        message=result.inspection==='needs_selection'
          ? '试衣照片检查未通过：照片中有多个人物或主体不清晰，请换一张单人正面全身照。'
          : '试衣照片检查未通过：'+(reason||'请换一张正面、全身、清晰的人物照片。');
      }else{
        message=result.inspection==='needs_selection'
          ? '「'+target+'」衣物照片检查未通过：照片中有多件衣物，请换一张只拍单件衣物的照片。'
          : '「'+target+'」衣物照片检查未通过：'+(reason||'请换一张清晰完整的单件衣物照片。');
      }
      throw control.fail(message,422,'INSPECTION_REQUIRED');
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
