(() => {
  const {api,date,amount,description,limit}=Membership;
  const el=id=>document.getElementById(id);
  const key=LocalState.key,epoch=LocalState.epoch;
  const current=()=>key===LocalState.key&&epoch===LocalState.epoch&&!LocalState.locked;
  const pendingKey='yxz-pay:'+key;
  const dialog=el('cashier'),radios=[...dialog.querySelectorAll('input')];
  const native=AppAPI.native && window.Capacitor.registerPlugin('Payment');
  let channels={},account,selected,order,busy=false,requestId,attemptChannel,checking=false,seq=0;
  const message=text=>{el('notice').textContent=text;};
  const showError=e=>{if(current()){message(e.message);toast(e.message);}};
  function text(parent,tag,value){
    const node=document.createElement(tag);node.textContent=value;parent.append(node);return node;
  }
  function showAccount(a){
    account=a;
    const card=el('accountCard');card.replaceChildren();
    text(card,'h2',description(a));
    if(a.type==='member')text(card,'p',date(a.startsAt)+' 至 '+date(a.endsAt));
    else if(a.type==='trial')text(card,'p','每天 3 次，试用至 '+date(a.endsAt));
    else text(card,'p',a.type==='expired'?'订阅已到期，已恢复免费账号。':'试用已结束，可继续使用本地搭配。');
    if(!a.remaining)text(card,'p',limit);
    for(const period of a.renewals)text(card,'p',period.name+' 将于 '+date(period.startsAt)+' 生效');
  }
  const timing=()=>account?.type==='member'&&(account.remaining||account.held||account.renewals.length)?
    '预计 '+date(account.renewals.at(-1)?.endsAt||account.endsAt)+' 生效，不自动续费。':'支付确认后立即生效，不自动续费。';
  function showPlans(plans){
    const options=el('options');options.replaceChildren();
    selected=plans.find(p=>p.id===(selected?.id||account?.plan?.id))||plans[0];
    document.querySelector('.paybar').hidden=!selected;
    el('timing').textContent=timing();
    for(const p of plans){
      const btn=text(options,'button','');btn.className='plan';btn.dataset.plan=p.id;
      btn.setAttribute('aria-pressed',String(selected===p));
      const left=text(btn,'span','');text(left,'b',p.name);text(left,'small','大概能用 '+p.credits+' 次');
      const right=text(btn,'span','');text(right,'strong',amount(p.priceFen));right.append(p.months===1?'/月':'/'+p.months+'个月');
      btn.onclick=()=>{selected=p;showPlans(plans);};
    }
    el('buy').textContent=account?.type==='member'?'续费':'立即支付';
    el('total').textContent=selected?amount(selected.priceFen):'';
  }
  function openSheet(o){
    if(!current())return;if(busy){toast('正在核对上一笔支付，请稍候');return;}
    order=o;
    requestId=crypto.randomUUID();attemptChannel=null;
    const plan=o?.plan||selected;
    el('summary').textContent=plan.name+' · '+amount(plan.priceFen)+' · '+plan.credits+' 次';
    el('cashTiming').textContent=timing();
    for(const radio of radios){
      radio.checked=false;
      radio.disabled=!native||!channels[radio.value]||!!(o&&o.channel!==radio.value);
    }
    const first=radios.find(r=>!r.disabled);
    if(first)first.checked=true;
    el('confirmPay').disabled=!first;
    el('paymentHint').textContent=!native?'请在衣先知 Android 应用内支付。':!first?'支付服务暂不可用，请稍后再试。':'';
    dialog.showModal();
  }
  function showOrders(orders){
    const root=el('orderRows');root.replaceChildren();
    if(!orders.length)text(root,'p','还没有订单');
    for(const o of orders){
      const row=text(root,'div','');row.className='order';
      const head=text(row,'div','');head.className='order-top';
      text(head,'b',o.plan.name+' · '+amount(o.priceFen));
      text(head,'span',({pending:'待支付',paid:'已支付',closed:'已关闭'})[o.status]);
      text(row,'p','订单号 '+o.id);text(row,'p','下单时间 '+date(o.createdAt));
      if(o.status==='pending'){
        const pay=text(row,'button','继续支付');pay.disabled=busy;pay.className='btn btn-primary';pay.onclick=()=>openSheet(o);
        const check=text(row,'button','查询状态');check.className='btn btn-ghost';check.onclick=()=>verify(o.id,false);
      }
    }
  }
  async function load(){
    const run=++seq;
    const view=['#orders','#rules'].includes(location.hash)?location.hash.slice(1):'plans';
    for(const id of ['plans','orders','rules'])el(id).hidden=id!==view;
    for(const id of ['plans','orders'])el(id+'Tab').toggleAttribute('aria-current',id===view);
    const offline=AppAPI.demo||!Store.get().account?.token;
    el('rates').textContent='基础版每月 15 元 50 次，标准版每月 29 元 120 次，高级版每月 49 元 300 次。';
    if(offline){el('accountCard').textContent=AppAPI.demo?'本地演示不提供订阅，请登录在线账号。':'请先登录';return;}
    try{
      const data=await api(view==='orders'?'/api/orders':'/api/membership');
      if(!current()||seq!==run)return;
      channels=data.channels;showAccount(data.account);
      if(view==='orders')showOrders(data.orders);
      else{
        el('rates').textContent=data.plans.map(p=>p.name+' '+amount(p.priceFen)+' / '+p.months+' 个月，含 '+p.credits+' 次').join('。');
        showPlans(data.plans);
      }
    }catch(e){showError(e);}
  }
  async function verify(id,returning=true){
    if(!id||checking||!current())return;
    checking=true;
    try{
      for(let i=0;i<(returning?3:1);i++){
        if(i)await new Promise(r=>setTimeout(r,2800));
        if(!current())return;
        const data=await api('/api/orders/'+encodeURIComponent(id)+'/check',{});
        if(!current())return;
        showAccount(data.account);
        if(data.order.status!=='pending'){
          if(localStorage.getItem(pendingKey)===id)localStorage.removeItem(pendingKey);
          const note=data.order.status==='paid'?'支付成功':'订单已关闭';
          message(note);toast(note);await load();return;
        }
        if(!i){message('支付未完成，可在我的订单继续支付');toast('支付未完成');}
      }
      await load();
    }catch{if(current()){message('支付状态待确认，请在我的订单查询，避免重复付款。');if(!returning)toast('支付未完成');}}
    finally{checking=false;}
  }
  el('confirmPay').onclick=async()=>{
    const channel=radios.find(r=>r.checked&&!r.disabled)?.value;
    if(!current()||busy||!channel||!native)return;
    busy=true;el('confirmPay').disabled=true;
    try{
      if(attemptChannel&&attemptChannel!==channel)requestId=crypto.randomUUID();
      attemptChannel=channel;
      if(!order)order=await api('/api/orders',{planId:selected.id,priceFen:selected.priceFen,channel,requestId});
      if(!current())return;
      if(order.status!=='pending'){dialog.close();await verify(order.id,false);return;}
      localStorage.setItem(pendingKey,order.id);
      const args=await api('/api/orders/'+order.id+'/pay',{});
      if(!current()||args.channel!==channel||!dialog.open)return;
      dialog.close();
      const result=await native.pay(args);
      if(!current())return;
      if(!result.launched)await verify(order.id,!result.cancelled);
    }catch(e){
      if(!current())return;
      if(order){dialog.close();message('支付未完成 · '+e.message+'，可在我的订单继续支付。');toast('支付未完成');await load();}
      else el('paymentHint').textContent=e.message;
    }finally{busy=false;el('confirmPay').disabled=false;document.querySelectorAll('.order button').forEach(btn=>btn.disabled=false);}
  };
  el('buy').onclick=()=>openSheet(null);
  el('dismiss').onclick=()=>dialog.close();
  el('goBack').onclick=()=>AppNav.back();
  const onReturn=()=>{if(current()&&!document.hidden&&!dialog.open)verify(localStorage.getItem(pendingKey));};
  if(AppAPI.native)window.Capacitor.registerPlugin('App').addListener('resume',onReturn);
  addEventListener('visibilitychange',onReturn);
  document.querySelectorAll('.member a[href^="#"]').forEach(link=>link.onclick=e=>{
    e.preventDefault();history.replaceState(null,'',link.getAttribute('href'));message('');load();window.scrollTo(0,0);
  });
  addEventListener('hashchange',()=>{message('');load();});
  load().then(onReturn);
})();
