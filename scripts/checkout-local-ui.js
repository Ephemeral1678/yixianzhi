// Only included in the local, cookie-protected checkout lab.
(async()=>{
  const $=id=>document.getElementById(id);
  const api=async(path,data,signal)=>{
    const response=await fetch(path,{method:data?'POST':'GET',headers:{'Content-Type':'application/json'},
      body:data?JSON.stringify(data):undefined,signal,redirect:'error',cache:'no-store'});
    const result=await response.json();
    if(!response.ok)throw Error(result.error||'操作未完成');
    return result;
  };
  const link=document.createElement('a');
  link.href='/ops';link.textContent='查看后台记录 ›';link.target='_blank';link.rel='noopener';
  link.style.cssText='display:flex;min-height:44px;justify-content:center;align-items:center;font-size:14px;font-weight:600;margin-top:6px';
  $('checkoutResult').append(link);
  const fromShop=link.cloneNode(true);
  fromShop.textContent='运营中心 ↗';
  fromShop.style.cssText='display:flex;align-items:center;color:inherit;font-size:13px;min-height:44px;text-decoration:underline;text-underline-offset:4px';
  document.querySelector('.store-label').replaceWith(fromShop);
  if(matchMedia('(min-width:840px)').matches)document.querySelector('header').style.width='calc(42% - 68px)';
  try{
    const data=await api('/api/membership');
    if(!data.canRecordCheckout)throw Error('当前无法提交，请刷新后再试。');
    let selected=null;
    const send=checkoutSubmitter(api,'yxz-lab-retry',1);
    const sheet=CheckoutUI.preview(()=>!!selected,async(input,valid)=>{
      const record=await send(input,valid);
      link.href='/ops#'+record.id;
      return record;
    });
    CheckoutUI.plans(data.plans,null,p=>{selected=p;});
    $('timing').textContent='本次不扣款，不增加次数。';
    document.querySelector('.paybar').hidden=!selected;
    $('viewCheckout').hidden=false;
    $('viewCheckout').onclick=()=>sheet.open(selected);
  }catch(e){$('timing').textContent=e.message;}
})();
