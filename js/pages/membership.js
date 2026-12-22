(() => {
  const {api,date,amount,description}=Membership;
  const el=id=>document.getElementById(id);
  const key=LocalState.key,epoch=LocalState.epoch;
  const current=()=>key===LocalState.key&&epoch===LocalState.epoch&&!LocalState.locked;
  const pendingKey='yxz-pay:'+key;
  const dialog=el('cashier'),radios=CheckoutUI.methods('liveMethods','channel');
  const native=AppAPI.native && window.Capacitor.registerPlugin('Payment');
  let sale={},channels={},account,selected,order,busy=false,requestId,attemptChannel,checking=false,seq=0;
  let canView=false;
  const allowed=()=>canView&&current()&&!busy&&!checking&&!dialog.open&&!el('plans').hidden&&!localStorage.getItem(pendingKey);
  const recordKey='yxz-checkout:'+key;
  const generation=LocalState.record.generation||0;
  const confirmChoice=checkoutSubmitter(api,recordKey,generation);
  const preview=CheckoutUI.preview(allowed,confirmChoice);
  el('viewCheckout').onclick=()=>preview.open(selected);
  const message=text=>{el('notice').textContent=text;};
  const showError=e=>{if(current()){message(e.message);toast(e.message);}};
  function text(parent,tag,value){
    const node=document.createElement(tag);node.textContent=value;parent.append(node);return node;
  }
  function showAccount(a,ai){
    account=a;
    const card=el('accountCard');card.replaceChildren();
    text(card,'h2',description(a));
    if(a.type==='credits')text(card,'p','购买次数长期有效，可继续购买叠加');
    else if(a.type==='trial')text(card,'p','每天 3 次，试用至 '+date(a.endsAt));
    else text(card,'p','试用已结束，购买次数后即可继续生成和推荐。');
    if(!a.remaining&&!canView)text(card,'p',Membership.exhausted(a,sale));
    else if(a.remaining&&ai&&ai.available===false)text(card,'p',ai.reason||'AI 服务暂不可用');
  }
  const timing=()=>'支付确认后立即到账，次数长期有效，不自动扣款。';
  function showPlans(plans){
    const pending=!!localStorage.getItem(pendingKey);
    CheckoutUI.plans(plans,selected||account?.plan,plan=>{selected=plan;});
    document.querySelector('.paybar').hidden=!selected;
    el('buy').hidden=canView;
    el('buy').disabled=canView||!sale.available||pending;
    el('buy').textContent=sale.available?'立即支付':'暂停购买';
    el('viewCheckout').hidden=!canView;
    el('timing').textContent=pending?'有一笔支付待确认，请先在我的订单中查询。':canView?'本次不扣款，不增加次数。':sale.available?timing():sale.reason;
  }
  function openSheet(o){
    if(canView||!current()||!sale.available)return;const pending=localStorage.getItem(pendingKey);if(pending&&pending!==o?.id){toast('请先在我的订单查询待确认款项');return;}if(busy||checking){toast('正在核对上一笔支付，请稍候');return;}
    order=o;
    requestId=crypto.randomUUID();attemptChannel=null;
    const plan=o?.plan||selected;
    CheckoutUI.showAmount(el('cashAmount'),plan);
    el('summary').textContent=plan.name+' · '+plan.credits+' 次';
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
  function showOrders(orders,records=[]){
    const root=el('orderRows');root.replaceChildren();
    if(!orders.length&&!records.length)text(root,'p','还没有订单');
    if(records.length){
      text(root,'h3','体验支付记录');
      for(const r of records){
        const card=text(root,'div','');card.className='receipt-row';
        const head=text(card,'div','');head.className='order-top';
        text(head,'b',r.plan.name+' · '+r.plan.credits+' 次');
        text(head,'b','实付 ¥0.00');
        text(card,'p',(r.channel==='wechat'?'微信支付':'支付宝')+' · 标价 '+amount(r.priceFen)+' · '+date(r.createdAt));
        text(card,'p','记录号 '+r.id).className='receipt-ref';
      }
      text(root,'p','以上记录未扣款，不增加可用次数。');
      if(orders.length)text(root,'h3','购买订单');
    }
    for(const o of orders){
      const row=text(root,'div','');row.className='order';
      const head=text(row,'div','');head.className='order-top';
      text(head,'b',o.plan.name+' · '+amount(o.priceFen));
      text(head,'span',({pending:localStorage.getItem(pendingKey)===o.id?'支付待确认':'待支付',paid:'已支付',closed:'已关闭'})[o.status]);
      const help=text(row,'a','联系订单客服');help.href='help.html?order='+encodeURIComponent(o.id);text(row,'p','订单号 '+o.id);text(row,'p','下单时间 '+date(o.createdAt));
      if(o.status==='pending'){
        const pay=text(row,'button','继续支付');pay.disabled=o.listed===false||!sale.available||busy;pay.dataset.unlisted=String(o.listed===false);if(o.listed===false)pay.textContent='次数包已下架';else if(localStorage.getItem(pendingKey)===o.id)pay.textContent='我未付款，继续支付';pay.className='btn btn-primary';pay.onclick=()=>{if(localStorage.getItem(pendingKey)===o.id&&!confirm('请先核对支付记录。已付款请勿再付，确认未付款再继续。'))return;openSheet(o);};
        const check=text(row,'button','查询状态');check.className='btn btn-ghost';check.onclick=()=>verify(o.id,false);
      }
    }
  }
  async function usage(run,cursor){
    const data=await api('/api/usage'+(cursor?'?before='+cursor:''));if(run!==seq||!current())return;
    const root=el('usageRows'),more=el('moreUsage');if(!cursor)root.replaceChildren();
    if(!data.rows.length&&!cursor)text(root,'p','还没有计次任务');
    for(const r of data.rows){const row=text(root,'div','');row.className='ledger-row';const title=text(row,'b',r.kind==='TRYON'?'生成试穿':'AI 推荐');text(title,'small',({held:'暂占 1 次',used:'已扣 1 次',released:'已退回 1 次'})[r.status]);text(row,'p',date(r.createdAt)+' · '+r.operationId.slice(0,8)+' · 第 '+r.cycle+' 次提交');}
    more.hidden=!data.next;more.onclick=async()=>{more.disabled=true;try{await usage(run,data.next);}catch(e){showError(e);}finally{more.disabled=false;}};
  }
  async function load(){
    const run=++seq;
    canView=false;preview.close();
    if(dialog.open)dialog.close();
    el('viewCheckout').hidden=true;el('buy').disabled=true;
    document.querySelector('.paybar').hidden=true;
    const view=['#orders','#rules','#usage'].includes(location.hash)?location.hash.slice(1):'plans';
    for(const id of ['plans','orders','rules','usage'])el(id).hidden=id!==view;
    for(const id of ['plans','orders','usage'])el(id+'Tab').toggleAttribute('aria-current',id===view);
    if(view==='plans'){
      el('options').replaceChildren();el('timing').textContent='';
    }
    const offline=!Store.get().account?.token;
    el('rates').textContent='基础版 15 元 50 次，标准版 29 元 120 次，高级版 49 元 300 次。次数购买后长期有效，可叠加。';
    if(offline){el('accountCard').textContent='请先登录';return;}
    try{
      const data=await api(view==='orders'?'/api/orders':'/api/membership');
      if(!current()||seq!==run)return;
      sale=data.sale||{reason:'请升级服务后购买'};channels=data.channels;
      canView=view==='plans'&&data.canRecordCheckout===true&&data.checkoutMode==='preview'&&sale.available===false&&
        channels?.wechat===false&&channels?.alipay===false&&!!data.plans?.length&&!localStorage.getItem(pendingKey);
      if(sale.available&&(!native||!Object.values(channels).some(Boolean)))sale={available:false,reason:!native?'请在 Android 应用内购买。':'支付渠道暂不可用。'};showAccount(data.account,data.ai);
      if(view==='usage')await usage(run);else if(view==='orders')showOrders(data.orders,data.checkoutRecords);
      else{
        el('rates').textContent=data.plans.map(p=>p.name+' '+amount(p.priceFen)+'，'+p.credits+' 次').join('。');
        showPlans(data.plans);
      }
    }catch(e){showError(e);}
  }
  async function verify(id,returning=true,cancelled=false){
    if(!id||checking||!current())return;
    checking=true;message('正在确认支付结果，请勿重复付款');
    try{
      for(let i=0;i<(returning?3:1);i++){
        if(i)await new Promise(r=>setTimeout(r,2800));
        if(!current())return;
        const data=await api('/api/orders/'+encodeURIComponent(id)+'/check',{});
        if(!current())return;
        showAccount(data.account,data.ai);
        if(data.order.status!=='pending'){
          if(localStorage.getItem(pendingKey)===id)localStorage.removeItem(pendingKey);
          const note=data.order.status==='paid'?'支付成功':'订单已关闭';
          message(note);toast(note);await load();return;
        }

      }
      if(!current())return;
      if(cancelled&&localStorage.getItem(pendingKey)===id)localStorage.removeItem(pendingKey);
      message(cancelled?'支付未完成，你已取消支付。':'支付结果待确认，请在我的订单查询，避免重复付款。');
      await load();
    }catch{if(current()){message('支付状态待确认，请在我的订单查询，避免重复付款。');}}
    finally{checking=false;}
  }
  el('confirmPay').onclick=async()=>{
    const channel=radios.find(r=>r.checked&&!r.disabled)?.value;
    if(canView||!sale.available||!dialog.open||!current()||busy||!channel||!native)return;
    busy=true;el('confirmPay').disabled=true;
    try{
      if(attemptChannel&&attemptChannel!==channel)requestId=crypto.randomUUID();
      attemptChannel=channel;
      if(!order)order=await api('/api/orders',{planId:selected.id,priceFen:selected.priceFen,channel,requestId});
      if(!current())return;
      if(order.status!=='pending'){dialog.close();await verify(order.id,false);return;}
      const args=await api('/api/orders/'+order.id+'/pay',{});
      if(!current()||args.channel!==channel||!dialog.open)return;
      dialog.close();
      localStorage.setItem(pendingKey,order.id);el('buy').disabled=true;
      const result=await native.pay({...args,orderId:order.id});
      if(!current())return;
      if(!result.launched)await verify(order.id,!result.cancelled,!!result.cancelled);
      else message('已打开微信支付，返回后将核实订单。');
    }catch(e){
      if(!current())return;
      if(order){dialog.close();if(localStorage.getItem(pendingKey)!==order.id)message(e.message);else message('请在订单中确认支付状态，避免重复付款。'+e.message);await load();}
      else el('paymentHint').textContent=e.message;
    }finally{busy=false;el('confirmPay').disabled=false;document.querySelectorAll('.order button').forEach(btn=>btn.disabled=btn.dataset.unlisted==='true'||!sale.available&&btn.classList.contains('btn-primary'));}
  };
  el('buy').onclick=()=>openSheet(null);
  el('dismiss').onclick=()=>dialog.close();
  el('goBack').onclick=()=>AppNav.back('profile.html');
  const onReturn=async()=>{
    const id=localStorage.getItem(pendingKey);if(!id||!current()||document.hidden||dialog.open||busy||checking)return;
    let cancelled=false;
    try{cancelled=(await native?.consumeCancel?.({orderId:id}))?.cancelled===true;}catch{}
    if(current()&&localStorage.getItem(pendingKey)===id)verify(id,!cancelled,cancelled);
  };
  if(AppAPI.native)window.Capacitor.registerPlugin('App').addListener('resume',onReturn);
  addEventListener('visibilitychange',onReturn);
  addEventListener('storage',e=>{if(e.key===pendingKey&&current()&&!busy&&!checking)load();});
  addEventListener('data-synced',()=>{if(!current())preview.close();});
  document.querySelectorAll('.member a[href^="#"]').forEach(link=>link.onclick=e=>{
    e.preventDefault();history.replaceState(null,'',link.getAttribute('href'));message('');load();window.scrollTo(0,0);
  });
  addEventListener('hashchange',()=>{message('');load();});
  load().then(onReturn);
})();
