// Scope unacknowledged requests to this account and retain their IDs for explicit retries only.
function checkoutSubmitter(api,recordKey,generation){
  function pendingReceipts(){
    const state=JSON.parse(localStorage.getItem(recordKey)||'null');
    return state?.generation===generation&&state.ids?state:{generation,ids:{}};
  }
  async function confirmChoice(input,valid){
    if(!valid())throw Error('当前账号或页面已切换');
    const signature=JSON.stringify(input);
    let id;
    try{
      const state=pendingReceipts();
      id=state.ids[signature]||crypto.randomUUID();
      state.ids[signature]=id;
      localStorage.setItem(recordKey,JSON.stringify(state));
    }catch{throw Error('无法保存请求，请检查本机存储后重试');}
    const controller=new AbortController();
    const timeout=setTimeout(()=>controller.abort(),15000);
    let receipt;
    try{
      ({receipt}=await api('/api/checkout-records',{...input,requestId:id},controller.signal));
    }catch(e){
      if(e.name==='AbortError'||e instanceof TypeError||e instanceof SyntaxError)throw Error('确认结果还未收到，请重试或查看我的订单。');
      throw e;
    }finally{clearTimeout(timeout);}
    if(!valid())throw Error('本次操作已结束');
    if(!receipt?.id||receipt.paidFen!==0||receipt.channel!==input.channel||receipt.priceFen!==input.priceFen||
      receipt.plan?.id!==input.planId||receipt.plan.credits!==input.credits)throw Error('未收到匹配的记录，请重试');
    const state=pendingReceipts();
    if(state.ids[signature]===id){
      delete state.ids[signature];
      if(Object.keys(state.ids).length)localStorage.setItem(recordKey,JSON.stringify(state));
      else localStorage.removeItem(recordKey);
    }
    return receipt;
  }
  return confirmChoice;
}
