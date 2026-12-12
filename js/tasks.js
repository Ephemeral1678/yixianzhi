(()=>{
 const root=$('#taskList'),taskButton=$('#showTasks'),photoButton=$('#showPhotos'),more=$('#earlierTasks');
 const mine=LocalState.key,epoch=LocalState.epoch,current=()=>LocalState.key===mine&&LocalState.epoch===epoch&&!LocalState.locked;
 const names={TRYON:'生成试穿',RECOMMEND:'AI 推荐',SPLIT:'衣物整理',VALIDATE:'照片检查',INSPECT:'照片检查',CUTOUT:'去背景'};
 const done={CUTOUT:'已完成去背景',TRYON:'已保存到试穿记录',RECOMMEND:'已完成推荐',INSPECT:'照片检查通过'};
 let running=false,timer,next=null,items=[],complete=false;
 const online=!AppAPI.demo&&!!Store.get().account?.token;
 function tab(tasks){
   if(tasks&&editing)$('#btnEdit').click();
   $('#taskPanel').hidden=!tasks;$('#grid').hidden=tasks;$('#btnEdit').hidden=tasks;$('#countNote').hidden=tasks;
   $('#historyTitle').textContent=tasks?'任务中心':'试穿记录';
   taskButton.setAttribute('aria-pressed',tasks);photoButton.setAttribute('aria-pressed',!tasks);
   history.replaceState(null,'',tasks?'#tasks':'#photos');
 }
 taskButton.onclick=()=>{tab(true);refresh();};photoButton.onclick=()=>tab(false);tab(location.hash==='#tasks');
 function button(row,title,fn,primary=false){
   const b=document.createElement('button');b.className='btn '+(primary?'btn-primary':'btn-ghost');b.textContent=title;b.onclick=()=>fn(b);row.append(b);
 }
 async function retry(o,b){
   if(!current()||b.disabled||!confirm(['TRYON','RECOMMEND'].includes(o.kind)?'重试可能再次消耗额度，成功扣 1 次。继续吗？':'重试会再次调用 AI，不扣会员次数。继续吗？'))return;
   b.disabled=true;
   try{await Consent.ensure();if(!current())return;const response=await AI.submit('/api/ai/operations/'+encodeURIComponent(o.operationId)+'/retry',{});items=items.map(r=>r.operationId===response.operationId?response:r);toast('任务已提交');render();}
   catch(e){if(!e.handled)toast(e.message);}finally{b.disabled=false;refresh();}
 }
 function render(){
   root.replaceChildren();more.hidden=!next;
   const active=items.filter(o=>['queued','running'].includes(o.status));
   taskButton.textContent='AI 任务'+(active.length?' · '+active.length:'');
   if(!items.length){root.textContent=online?'还没有 AI 任务':'登录在线账号后，可以在这里查看 AI 任务。';return;}
   for(const o of items.filter(o=>!o.deleted).sort((a,b)=>Number(active.includes(b))-Number(active.includes(a))||b.updatedAt-a.updatedAt)){
     const card=document.createElement('article');card.className='ledger-row';
     const title=document.createElement('b');title.textContent=names[o.kind]||'AI 任务';
     const time=document.createElement('small');time.textContent=Membership.date(o.updatedAt);title.append(time);card.append(title);
     const note=document.createElement('p');
     note.textContent=o.stage||({queued:'排队中',running:'正在处理，可以离开本页',failed:'失败 · '+(o.error||'请稍后再试'),unknown:'结果待确认 · 请先核对次数，再决定是否重试'}[o.status])||o.reason||(o.kind==='CUTOUT'&&!o.applied?'原图已变更，未覆盖衣物':o.kind==='INSPECT'&&o.inspection!=='passed'?'照片未通过检查':done[o.kind]||'已完成');
     card.append(note);
     const row=document.createElement('div');row.className='task-actions';
     if(o.status==='done'&&o.kind==='RECOMMEND'&&Array.isArray(o.items)){
       const pieces=o.items.map(itemById).filter(Boolean),photos=document.createElement('div');photos.className='task-images';photos.innerHTML=pieces.map(i=>itemImg(i)).join('');card.append(photos);
       if(pieces.length!==o.items.length||!pieces.length)note.textContent+=' · 衣物已移除，无法还原整套';
       else{
         button(row,'去搭配',()=>AppNav.go('tryon.html?'+new URLSearchParams({items:o.items.join(','),context:JSON.stringify(o.context||{})})));
         button(row,'保存搭配',()=>saveOutfitDialog(o.items,null,false,o.context),true);
       }
     }
     if(o.kind==='TRYON'&&o.status==='done')button(row,'查看照片',async()=>{
       if(!list().some(h=>h.operationId===o.operationId))await CloudSync.run({pull:true});
       if(!current())return;const i=list().findIndex(h=>h.operationId===o.operationId);
       if(i<0)toast('照片已移除或尚未同步');else openViewer(i);
     });
     if(['failed','unknown'].includes(o.status))button(row,'重新提交',b=>o.kind==='SPLIT'?AppNav.go('wardrobe.html'):retry(o,b));
     card.append(row);root.append(card);
   }
   if(!root.childElementCount)root.textContent="还没有可查看的 AI 任务";
 }
 async function refresh(older=false){
   clearTimeout(timer);if(!online){render();return;}if(running||!current()||document.hidden)return;
   running=true;
   try{
     const data=await Membership.api('/api/ai/operations'+(older&&next?'?before='+next:''));
     if(!current())return;
     const map=new Map(items.map(o=>[o.operationId,o]));
     for(const o of data.operations)map.set(o.operationId,o);
     if(!older)for(const o of items.filter(o=>['queued','running'].includes(o.status)&&!data.operations.some(v=>v.operationId===o.operationId))){
       map.set(o.operationId,await Membership.api('/api/ai/operations/'+encodeURIComponent(o.operationId)));
     }
     if(!current())return;
     if(older||!complete)next=data.next;
     complete=true;
     const latest=[...map.values()],sync=latest.some(o=>o.status==='done'&&['TRYON','CUTOUT'].includes(o.kind)&&!items.some(v=>v.operationId===o.operationId&&v.status==='done'));
     items=latest;if(sync)await CloudSync.run({pull:true});
     if(current())render();
   }catch{if(current()&&!items.length)root.textContent='任务暂时无法读取，请点刷新重试';}
   finally{running=false;if(current()&&items.some(o=>['queued','running'].includes(o.status)))timer=setTimeout(()=>refresh(),5000);}
 }
 more.onclick=()=>refresh(true);$('#refreshTasks').onclick=()=>refresh();document.addEventListener('visibilitychange',()=>refresh());refresh();
})();
