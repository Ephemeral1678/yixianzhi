const Membership = (() => {
  const limit='次数已用完';
  const date=t=>new Date(t).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false});
  const amount=fen=>'¥'+(fen/100).toFixed(2).replace(/\.00$/,'');
  async function api(path,body,signal){
    const epoch=LocalState.epoch,key=LocalState.key;
    const r=await AppAPI.request(path,body?{method:'POST',signal,headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{});
    const data=await r.json();
    if(epoch!==LocalState.epoch||key!==LocalState.key||LocalState.locked)throw Error('账号已切换');
    if(!r.ok)throw Error(data.error||'暂时无法查询，请稍后重试');
    return data;
  }
  function description(a){
    const suffix=a.remaining+' 次'+(a.held?'（处理中 '+a.held+' 次）':'');
    if(a.type==='trial')return '今日免费剩余 '+suffix;
    if(a.type==='credits')return '剩余 '+suffix;
    return '试用已结束';
  }
  const exhausted=(a,sale)=>a.held?'任务正在处理，失败后次数会退回':a.type==='trial'?'今日试用已用完，明天恢复':sale?.available?'次数已用完，可购买次数包':sale?.reason||'次数已用完';
  let sequence=0;
  async function refresh(){
    const tags=document.querySelectorAll('[data-credit]');
    if(!tags.length)return;
    const seq=++sequence;
    let notice='登录后查看剩余次数';
    if(Store.get().account?.token){
      try{const {account,sale,ai}=await api('/api/membership');notice=account.remaining?(ai&&ai.available===false?(ai.reason||'AI 服务暂不可用'):description(account)):exhausted(account,sale);}
      catch{notice='本月剩余次数 · 暂时无法查询';}
    }
    if(seq===sequence)tags.forEach(t=>{t.textContent=notice;});
  }
  async function preflight(kind){
    const {account,sale,ai}=await api('/api/membership');
    if(!account.remaining){refresh();throw Error(exhausted(account,sale));}
    if(ai?.byKind?.[kind]?.available===false)throw Error(ai.byKind[kind].reason||'服务暂不可用');
    if(ai&&ai.available===false){refresh();throw Error(ai.reason||'AI 服务暂不可用');}
  }
  // The wallet may return after Android has recreated the activity.
  async function recover(){
    if(!Store.get().account?.token||document.body.dataset.page==='membership')return;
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
