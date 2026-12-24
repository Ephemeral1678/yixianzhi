renderStatusbar();
(()=>{
const editingId=new URLSearchParams(location.search).get('id'),initial=Store.get().customItems.find(i=>i.id===editingId);
const key=LocalState.key,epoch=LocalState.epoch,current=()=>LocalState.key===key&&epoch===LocalState.epoch&&!LocalState.locked;
const form=$('#garmentForm'),strip=$('#batchStrip'),save=$('#saveGarment'),status=$('#pickStatus'),album=$('#fileInput'),camera=$('#camInput');
const fields={Name:'name',Category:'cat',Scene:'scene',Ownership:'ownership',Warmth:'warmth',Color:'color'};
let queue=[],active=0,busy=false,rejected=[],submitted=null;
function draft(photo,data={}){return {id:'c_'+crypto.randomUUID(),name:'我的衣物',cat:'上衣',ownership:'owned',scene:'日常',warmth:'',color:'',...data,photo};}
function collect(){if(!queue[active])return;for(const [input,field] of Object.entries(fields))queue[active][field]=$('#garment'+input).value.trim();}
function show(index){
 active=Math.max(0,Math.min(queue.length-1,index));const it=queue[active];
 form.hidden=!it;strip.replaceChildren();strip.hidden=queue.length<2;
 if(!it)return;
 $('#garmentPhoto').src=MediaCache.src(it.photo);
 for(const [input,field] of Object.entries(fields))$('#garment'+input).value=it[field]??'';
 save.textContent=queue.length>1?'保存全部 '+queue.length+' 件':'保存衣物';
 $('#batchPosition').textContent=queue.length>1?'第 '+(active+1)+' 件，共 '+queue.length+' 件':'';
 $('#removeDraft').hidden=!!editingId;
 if(queue.length>1)queue.forEach((q,i)=>{
   const b=document.createElement('button');b.type='button';b.setAttribute('aria-pressed',active===i);b.setAttribute('aria-label','编辑第 '+(i+1)+' 件');
   const img=document.createElement('img');img.src=MediaCache.src(q.photo);img.alt='';b.append(img);
   b.onclick=()=>{collect();show(i);};strip.append(b);
 });
 const chosen=strip.children[active];if(chosen)strip.scrollLeft=chosen.offsetLeft-strip.offsetLeft-strip.clientWidth/2+32;
}
const pending=Store.get().pendingUpload;
if(editingId){
 album.multiple=false;$('#wayAlbum').textContent='更换照片';$('#tagOptions').hidden=true;$('.entry h1').textContent='编辑衣物';
 if(!initial){status.textContent='这件衣物已移除，请返回衣橱';$('.ways').hidden=true;return;}
 queue=[draft(initial.originalImage||initial.dataUrl,initial)];
}else if(pending&&pending!=='ph')queue=[draft(pending.image||pending)];
show(0);
function classify(file){
 return [['外套',/外套|大衣|西装|夹克|羽绒|coat|jacket|blazer/i],['包包',/包|bag|tote/i],['配饰',/帽|表|巾|链|眼镜|belt|hat|scarf/i],['鞋子',/鞋|靴|shoe|boot|sneaker/i],['连体裙',/连衣裙|连体裙|dress/i],['下装',/裤|裙|jean|pant|skirt|trouser/i]].find(([,re])=>re.test(file))?.[0]||'上衣';
}
async function sample(photo){
 const image=new Image();image.src=photo;await image.decode();
 const c=document.createElement('canvas');c.width=c.height=30;const ctx=c.getContext('2d');ctx.drawImage(image,0,0,30,30);
 const d=ctx.getImageData(6,5,18,20).data,bins=new Map();
 for(let i=0;i<d.length;i+=4){
   const [r,g,b]=d.subarray(i,i+3),max=Math.max(r,g,b),delta=max-Math.min(r,g,b);
   if(max>245&&delta<12)continue;
   const h=((max===r?(g-b):max===g?(b-r)+2*delta:(r-g)+4*delta)*60/(delta||1)+360)%360;
   const color=max<48?'黑色':delta<24?max>212?'白色':'灰色':h<15||h>=345?'红色':h<48?max<180?'棕色':delta<90?'米色':'橙色':h<68?'黄色':h<164?'绿色':h<253?'蓝色':h<305?'紫色':'粉色';
   bins.set(color,(bins.get(color)||0)+1);
 }
 return [...bins].sort((a,b)=>b[1]-a[1])[0]?.[0]||'白色';
}
function lock(on){
 busy=on;for(const el of document.querySelectorAll('.ways button,#retryFiles,#tagHints,#batchStrip button,#garmentForm input,#garmentForm select,#garmentForm button'))el.disabled=on;
}
async function prepare(f){
 if(!f.type.startsWith('image/')||f.size>20*1024*1024)throw Error('单张图片须小于 20 MB');
 const raw=await new Promise((ok,no)=>{const r=new FileReader();r.onload=()=>ok(r.result);r.onerror=()=>no(r.error);r.readAsDataURL(f);});
 const photo=await compressImage(raw,1200,.85);if(!photo||photo.length>4*1024*1024+32||!/^data:image\/(jpeg|png|webp);base64,/.test(photo))throw Error();
 const decoded=new Image();decoded.src=photo;await decoded.decode();if(!decoded.naturalWidth||!decoded.naturalHeight)throw Error();
 if(initial)return {...queue[0],photo,changed:true};
 const item=draft(photo);
 if($('#tagHints').checked){item.cat=classify(f.name);item.color=await sample(photo).catch(()=>'');item.name=(item.color+item.cat)||item.name;}
 return item;
}
async function pick(files){
 if(busy||!files.length||!current())return;
 if(!editingId&&queue.length+files.length>12){status.textContent='每批最多 12 件，还能添加 '+(12-queue.length)+' 件。';return;}
 collect();lock(true);const first=queue.length;rejected=[];
 try{
  await LocalState.prepare(async()=>{
    for(const [i,f]of files.entries()){
      status.textContent='本机处理 '+(i+1)+' / '+files.length;
      try{const item=await prepare(f);if(!current())return;if(initial)queue[0]=item;else queue.push(item);}
      catch{rejected.push(f);}
    }
  });
  if(!current())return;
  show(initial?0:first);
  status.textContent=rejected.length?'未加入 '+rejected.length+' 张，请检查格式和大小。'+rejected.map(f=>f.name).join('、'):!initial&&$('#tagHints').checked?'请核对名称、分类和颜色，可逐件修改。':'';
  $('#retryFiles').hidden=!rejected.length;
 }finally{lock(false);}
}
for(const [b,input] of [['#wayAlbum',album],['#wayCam',camera]]){
 $(b).onclick=()=>input.click();input.onchange=()=>{const files=[...input.files];input.value='';pick(files).catch(()=>status.textContent='照片处理失败，请重新选择');};
}
$('#retryFiles').onclick=()=>pick(rejected);
$('#removeDraft').onclick=()=>{collect();queue.splice(active,1);show(active);};
form.onsubmit=async e=>{
 e.preventDefault();if(busy||!current()||!queue.length)return;collect();
 const invalid=queue.findIndex(q=>!q.name);if(invalid>=0){show(invalid);$('#garmentName').focus();return;}
 if(rejected.length&&!confirm('还有 '+rejected.length+' 张未加入，只保存已选的 '+queue.length+' 件吗？'))return;
 lock(true);
 try{
   const s=Store.get(),ids=new Set(queue.map(q=>q.id)),rest=s.customItems.filter(i=>!ids.has(i.id));
   if(rest.length+queue.length>1000)throw Error('衣物上限为 1000 件，请减少选择');
   const items=queue.map(q=>{
     const latest=s.customItems.find(i=>i.id===q.id),prev=submitted?.find(i=>i.id===q.id)||initial;
     if(prev&&!latest||s.deletedItems.includes(q.id))throw Error('这件衣物已移除，请返回衣橱');
     if(prev&&Entities.json(latest)!==Entities.json(prev))throw Error('衣物已在其他页面更新，请重新打开后编辑');
     const item=WardrobeModel.normalize({...latest,id:q.id,name:q.name,cat:q.cat,scene:q.scene,ownership:q.ownership,warmth:q.warmth,color:q.color,originalImage:q.photo,cutoutImage:q.changed?null:latest?.cutoutImage||null,ph:latest?.ph||'tee',source:latest?.source||'manual',createdAt:latest?.createdAt||Date.now(),updatedAt:Date.now()});
     if(q.changed)delete item.processing;return WardrobeModel.validate(item);
   });
   if(Store.set({customItems:[...items,...rest],pendingUpload:null})===false)throw Error('资料正在切换，请稍后重试');
   submitted=items;await LocalState.flush();
   if(current()){
     if(new URLSearchParams(location.search).get('from')==='picker')await AppNav.back('tryon.html#pick');
     else await AppNav.go('wardrobe.html');
   }
 }catch(err){status.textContent=err.message||'保存失败，请重试';toast(status.textContent);}
 finally{lock(false);if(submitted)$('#removeDraft').hidden=true;}
};
})();
