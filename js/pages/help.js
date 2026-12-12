(()=>{
 const tabs=$$('[data-tab]'),orderId=new URLSearchParams(location.search).get('order');
 function show(tab){tabs.forEach(b=>{const on=b.dataset.tab===tab;b.setAttribute('aria-pressed',on);$('#'+b.dataset.tab).hidden=!on;});}
 tabs.forEach(b=>b.onclick=()=>{history.replaceState(null,'','#'+b.dataset.tab);show(b.dataset.tab);});
 show(['#privacy','#terms'].includes(location.hash)?location.hash.slice(1):'support');
 const form=$('#feedback'),status=$('#supportStatus'),canSend=!AppAPI.demo&&!!Store.get().account?.token;
 if(!AppAPI.demo)Membership.api('/api/service-info').then(d=>$('#operator').textContent=[d.operator,d.email].filter(Boolean).join(' · ')).catch(()=>{});
 if(!canSend){status.textContent='请登录在线账号后提交反馈或查看回复。';return;}
 if(orderId)$('#orderHint').textContent='关联订单 '+orderId;
 form.hidden=false;
 async function list(){
   const {tickets}=await Membership.api('/api/support');
   const root=$('#ticketList');root.replaceChildren();
   for(const t of tickets){
     const box=document.createElement('section');box.className='ledger-row';
     for(const v of [Membership.date(t.createdAt),t.orderId,t.body,t.reply?'客服回复　'+t.reply:'等待回复'].filter(Boolean)){
       const p=document.createElement('p');p.textContent=v;box.append(p);
     }
     root.append(box);
   }
 }
 form.onsubmit=async e=>{
   e.preventDefault();const send=form.querySelector('button');if(send.disabled)return;send.disabled=true;
   try{await Membership.api('/api/support',{body:form.elements.body.value,orderId});form.reset();status.textContent='反馈已提交，回复会显示在这里。';await list().catch(()=>{status.textContent='已提交，稍后重新打开本页查看。';});}
   catch(err){status.textContent=err.message;}finally{send.disabled=false;}
 };
 list().catch(()=>status.textContent='暂时无法读取历史反馈');
})();
