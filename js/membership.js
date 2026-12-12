const Membership = (() => {
  const limit='本期次数已用完';
  const date=t=>new Date(t).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false});
  const amount=fen=>'¥'+(fen/100).toFixed(2).replace(/\.00$/,'');
  async function api(path,body){
    const epoch=LocalState.epoch,key=LocalState.key;
    const r=await AppAPI.request(path,body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{});
    const data=await r.json();
    if(epoch!==LocalState.epoch||key!==LocalState.key||LocalState.locked)throw Error('账号已切换');
    if(!r.ok)throw Error(data.error||'暂时无法查询，请稍后重试');
    return data;
  }
  function description(a){
    const prefix={trial:'今日试用',member:a.plan?.name,expired:'会员已到期',free:'试用已结束'}[a.type];
    return (a.type==='trial'?'今日免费剩余':prefix+' · 本期剩余')+' '+a.remaining+' 次'+(a.held?'（处理中 '+a.held+' 次）':'');
  }
  const exhausted=(a,sale)=>a.held?'任务正在处理，失败后次数会退回':a.type==='trial'?'今日试用已用完，明天恢复':sale?.available?limit+'，可查看套餐':sale?.reason||limit;
  let sequence=0;
  async function refresh(){
    const tags=document.querySelectorAll('[data-credit]');
    if(!tags.length)return;
    const seq=++sequence;
    let notice='登录后查看剩余次数';
    if(AppAPI.demo)notice='本地演示 · 不扣次数';
    else if(Store.get().account?.token){
      try{const {account,sale}=await api('/api/membership');notice=account.remaining?description(account):exhausted(account,sale);}
      catch{notice='本月剩余次数 · 暂时无法查询';}
    }
    if(seq===sequence)tags.forEach(t=>{t.textContent=notice;if(notice===limit)t.closest('a').href='membership.html';});
  }
  async function preflight(){
    const {account,sale}=await api('/api/membership');
    if(!account.remaining){refresh();throw Error(exhausted(account,sale));}
  }
  // The wallet may return after Android has recreated the activity.
  async function recover(){
    if(AppAPI.demo||!Store.get().account?.token||document.body.dataset.page==='membership')return;
    const key='yxz-pay:'+LocalState.key,id=localStorage.getItem(key);
    if(!id)return;
    try{
      const {order}=await api('/api/orders/'+encodeURIComponent(id)+'/check',{});
      if(localStorage.getItem(key)!==id)return;
      if(order.status==='paid'){localStorage.removeItem(key);toast('支付成功');await refresh();}
      else if(order.status==='closed')localStorage.removeItem(key);
    }catch{/* The order can still be checked from the member center. */}
  }
  addEventListener('app-ready',()=>{refresh();recover();});
  addEventListener('pageshow',refresh);
  return {api,description,amount,date,preflight,refresh,limit,exhausted};
})();
