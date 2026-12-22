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
  // A separate local dialog cannot be promoted to a charge by refreshing the account.
  function preview(allowed){
    const view=el('checkoutView'),back=el('editChoice'),heading=el('checkoutTitle');
    const options=methods('viewMethods','viewChannel');
    let plan=null;
    function clear(){
      plan=null;options.forEach(r=>r.checked=false);
      for(const id of ['choiceName','choiceAmount','choiceChannel','choiceCredits'])el(id).replaceChildren();
    }
    function close(){view.close();clear();}
    function step(details){
      if(!plan||!allowed()){close();return;}
      const channel=options.find(r=>r.checked);
      if(!channel)return;
      el('choiceChannel').textContent=channel.value==='wechat'?'微信支付':'支付宝';
      heading.textContent=details?'付款明细':'付款方式';
      el('chooseMethod').hidden=details;
      el('paymentDetails').hidden=!details;
      back.hidden=!details;
      view.scrollTop=0;
      if(view.open)(details?back:channel).focus({preventScroll:true});
    }
    function open(selected){
      if(!selected||view.open||!allowed())return;
      plan={...selected};
      showAmount(el('choiceAmount'),plan);
      el('choiceName').textContent=plan.name+' · '+plan.credits+' 次';
      el('choiceCredits').textContent=plan.credits+' 次';
      options[0].checked=true;
      step(false);
      if(plan)view.showModal();
    }
    el('reviewChoice').onclick=()=>step(true);
    back.onclick=()=>step(false);
    el('closeChoice').onclick=el('finishChoice').onclick=close;
    view.addEventListener('close',()=>{if(!view.open)clear();});
    window.addEventListener('pagehide',close);
    return {open,close};
  }
  return {plans,methods,showAmount,preview};
})();
