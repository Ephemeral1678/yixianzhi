/* Shared presentation only. This file has no account, wallet, storage or network access. */
const CheckoutUI = (() => {
  const el=id=>document.getElementById(id);
  const price=fen=>'¥'+(fen/100).toFixed(2).replace(/\.00$/,'');
  function element(parent,tag,value){
    const node=document.createElement(tag);
    if(value!=null)node.textContent=value;
    parent.append(node);
    return node;
  }
  function plans(list,selected,onPick){
    const options=el('options');
    options.replaceChildren();
    const choose=plan=>{
      for(const btn of options.children)btn.setAttribute('aria-pressed',String(btn.dataset.plan===plan.id));
      el('total').textContent=price(plan.priceFen);
      onPick(plan);
    };
    for(const plan of list){
      const btn=element(options,'button');btn.className='plan';btn.dataset.plan=plan.id;
      const label=element(btn,'span');label.className='tier';
      element(label,'b',plan.name);
      element(label,'small','约 ¥'+(plan.priceFen/plan.credits/100).toFixed(2)+' / 次');
      const count=element(btn,'span');count.className='count';
      element(count,'strong',plan.credits);element(count,'span','次');
      element(btn,'strong',price(plan.priceFen)).className='pack-price';
      element(btn,'span').className='pack-mark';
      btn.onclick=()=>choose(plan);
    }
    el('total').textContent='';
    const first=list.find(p=>p.id===selected?.id)||list[0];
    if(first)choose(first);
    else onPick(null);
  }
  function methods(id,name){
    const root=el(id);
    root.append(el('paymentMethods').content.cloneNode(true));
    const radios=[...root.querySelectorAll('input')];
    radios.forEach(r=>r.name=name);
    return radios;
  }
  function showAmount(root,plan){
    root.replaceChildren();
    element(root,'span','¥');element(root,'strong',(plan.priceFen/100).toFixed(2));
  }
  // No code path in this dialog can hand a request to a wallet.
  function preview(allowed,submit){
    const view=el('checkoutView'),back=el('editChoice'),heading=el('checkoutTitle');
    const options=methods('viewMethods','viewChannel');
    const confirm=el('submitChoice');
    let plan=null,turn=0;
    const submitting=busy=>{
      confirm.disabled=busy;back.disabled=busy;
      confirm.textContent=busy?'正在确认…':'确认支付 ¥0.00';
    };
    function clear(){
      ++turn;plan=null;options.forEach(r=>r.checked=false);submitting(false);
      for(const id of ['choiceName','choiceAmount','choiceChannel','choiceCredits','receiptId','receiptPlan','receiptMethod','receiptTime','choiceError'])el(id).replaceChildren();
    }
    function close(){view.close();clear();}
    function step(details){
      if(!plan||!allowed()){close();return;}
      const channel=options.find(r=>r.checked);
      if(!channel)return;
      el('choiceChannel').textContent=channel.value==='wechat'?'微信支付':'支付宝';
      el('choiceError').textContent='';
      heading.textContent=details?'确认支付':'付款方式';
      el('chooseMethod').hidden=details;el('paymentDetails').hidden=!details;
      el('checkoutResult').hidden=true;
      el('choiceAmount').hidden=el('choiceName').hidden=false;
      back.hidden=!details;
      view.scrollTop=0;
      if(view.open)(details?back:channel).focus({preventScroll:true});
    }
    function open(selected){
      if(!selected||view.open||!allowed())return;
      clear();plan={...selected};
      showAmount(el('choiceAmount'),plan);
      el('choiceName').textContent=plan.name+' · '+plan.credits+' 次';
      el('choiceCredits').textContent=plan.credits+' 次';
      options[0].checked=true;
      step(false);
      if(plan)view.showModal();
    }
    confirm.onclick=async()=>{
      if(!view.open||!plan||!allowed()||confirm.disabled||el('paymentDetails').hidden)return;
      const channel=options.find(r=>r.checked)?.value;
      if(!channel)return;
      const ticket=turn,selected=plan;
      const valid=()=>ticket===turn&&view.open&&allowed();
      submitting(true);el('choiceError').textContent='';
      try{
        const receipt=submit?await submit({planId:selected.id,priceFen:selected.priceFen,credits:selected.credits,channel},valid):null;
        if(!valid())return;
        if(submit&&(!receipt?.id||receipt.paidFen!==0))throw Error('未收到确认，请重试');
        heading.textContent='支付结果';
        el('paymentDetails').hidden=back.hidden=el('choiceAmount').hidden=el('choiceName').hidden=true;
        el('receiptPlan').textContent=selected.name+' · '+selected.credits+' 次 · '+price(selected.priceFen);
        el('receiptMethod').textContent=el('choiceChannel').textContent;
        el('receiptId').textContent=receipt?.id||'';
        el('receiptTime').textContent=receipt?new Date(receipt.createdAt).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false}):'';
        el('receiptTime').parentElement.hidden=el('receiptId').parentElement.hidden=!receipt;
        el('receiptNote').textContent=receipt?'记录已保存，未扣款、未增加次数。':'未扣款、未增加次数，离线页面不保存记录。';
        el('checkoutResult').hidden=false;view.scrollTop=0;
        el('finishChoice').focus({preventScroll:true});
      }catch(e){
        if(valid())el('choiceError').textContent=e.message||'未收到确认，请重试';
      }finally{if(ticket===turn)submitting(false);}
    };
    el('reviewChoice').onclick=()=>step(true);
    back.onclick=()=>step(false);
    el('closeChoice').onclick=el('finishChoice').onclick=close;
    view.addEventListener('close',()=>{if(!view.open)clear();});
    window.addEventListener('pagehide',close);
    return {open,close};
  }
  return {plans,methods,showAmount,preview};
})();
