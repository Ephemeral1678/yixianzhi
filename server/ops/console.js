'use strict';
(()=>{
const $=selector=>document.querySelector(selector);
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const icon=name=>'<svg class="i" aria-hidden="true"><use href="/ops/marks.svg#'+name+'"></use></svg>';
const num=n=>Number(n).toLocaleString('zh-CN');
const cash=n=>n==null?'—':'¥'+(n/100).toLocaleString('zh-CN',{minimumFractionDigits:2,maximumFractionDigits:2});
const usd=n=>'$'+(n/1e6).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:6});
const bj=ms=>new Date(ms+28800000).toISOString();
const time=ms=>ms?bj(ms).slice(0,16).replace('T',' '):'—';
const day=ms=>bj(ms).slice(0,10);
const today=()=>day(Date.now());
const addDays=(date,n)=>day(Date.parse(date+'T00:00:00+08:00')+n*86400000);
const short=d=>d.slice(5).replace('-','/');
const roleNames={viewer:'只读成员',operator:'运营人员',admin:'管理员'};
const channels={wechat:'微信支付',alipay:'支付宝'};
const kinds={INSPECT:'照片质检',TRYON:'真人试穿',RECOMMEND:'搭配推荐',CUTOUT:'衣物去背景',SPLIT:'多件拆图',VALIDATE:'试衣照检查'};
const statuses={pending:'待支付',paid:'已支付',closed:'已关闭',running:'进行中',queued:'排队中',failed:'失败',done:'已完成',unknown:'结果未知',used:'已使用',held:'已冻结',released:'已释放'};
const fmt=(map,key)=>Object.hasOwn(map,key)?map[key]:esc(key);
const empty=what=>'<div class="empty">'+icon('info')+what+'</div>';
const pill=(label,tone='')=>'<span class="pill '+tone+'">'+label+'</span>';
const table=(header,rows,cls='')=>'<div class="scroll'+(header.length>4||header[0]==='订单号'?' records':'')+'"><table><thead><tr>'+header.map(h=>'<th>'+h+'</th>').join('')+'</tr></thead><tbody '+cls+'>'+rows.join('')+'</tbody></table></div>';
const tr=(...cells)=>'<tr>'+cells.map(c=>'<td>'+c+'</td>').join('')+'</tr>';
const target=$('#view'),modal=$('#modal');
let token='',staff=null,page='',revision=0,dialogAction=null,timeout;
let span=7,dates={},report=null,trend='revenueFen',history=[],cursor=null,filters={},answered=false;
let latest=null,live=null,lastInput=Date.now();
const lockAfter=20*60*1000;
function idleLock(){
  if(staff&&Date.now()-lastInput>=lockAfter)signOut('已闲置 20 分钟，请重新登录');
}
for(const type of ['pointerdown','keydown','wheel','touchmove']){
  document.addEventListener(type,()=>{idleLock();lastInput=Date.now();},{capture:true,passive:true});
}
setInterval(idleLock,30000);
document.addEventListener('visibilitychange',idleLock);
const admin=()=>staff?.role==='admin',write=()=>admin()||staff?.role==='operator';
function message(note){
  $('#toast').textContent=note;$('#toast').hidden=false;
  clearTimeout(timeout);timeout=setTimeout(()=>$('#toast').hidden=true,3600);
}
function menu(open){
  $('#shell').classList.toggle('open',open);
  $('#menu').setAttribute('aria-expanded',open);
  $('main').inert=open;
  if(open)$('#nav .active').focus();
}
function signOut(note=''){
  token='';staff=null;revision++;report=latest=latest=null;cursor=null;history=[];filters={};span=7;dates={};trend='revenueFen';answered=false;page='';
  menu(false);modal.close();dialogAction=null;
  for(const id of ['secret','who','avatar','role','updated','supportBadge','error','view','modalBody','modalHeading','modalError','toast']){
    $('#'+id).replaceChildren();
  }
  $('#secret').value='';$('#shell').hidden=true;$('#login').hidden=false;$('#loginError').textContent=note;
  $('#toast').hidden=true;$('#supportBadge').hidden=true;$('#secret').focus();
}
async function api(path,body){
  const key=token;
  const res=await fetch('/api/ops/'+path,{method:body?'POST':'GET',cache:'no-store',credentials:'omit',redirect:'error',
    headers:{Authorization:'Bearer '+key,...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined});
  const data=await res.json().catch(()=>null);
  if(key!==token)throw Error('已退出');
  if(!res.ok||!data){
    if(data?.code==='OPS_AUTH'&&staff)signOut('凭证失效，请重新登录');
    throw Object.assign(Error(data?.error||'无法获取数据，请检查服务连接'),{status:res.status});
  }
  return data;
}
$('#signIn').onsubmit=async event=>{
  event.preventDefault();if($('#enter').disabled)return;
  $('#enter').disabled=true;$('#loginError').textContent='';
  token=$('#secret').value.trim();$('#secret').value='';
  try{
    staff=await api('session');lastInput=Date.now();
    $('#who').textContent=staff.name;$('#avatar').textContent=Array.from(staff.name)[0].toUpperCase();
    $('#role').textContent=roleNames[staff.role];
    document.querySelectorAll('[data-level]').forEach(b=>b.hidden=b.dataset.level==='admin'?!admin():!write());
    $('#login').hidden=true;$('#shell').hidden=false;
    go('home');
  }catch(e){signOut(e.message);}
  finally{$('#enter').disabled=false;}
};
$('#exit').onclick=()=>signOut();
window.addEventListener('pagehide',()=>signOut());
$('#menu').onclick=()=>menu(true);
$('#shade').onclick=()=>menu(false);
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&$('#shell').classList.contains('open')){menu(false);$('#menu').focus();}});
matchMedia('(min-width:901px)').onchange=()=>menu(false);
$('#nav').onclick=e=>{const button=e.target.closest('button');if(button)go(button.dataset.page);};
$('#refresh').onclick=()=>load();
function dialog(title,html,label,action){
  $('#modalHeading').textContent=title;$('#modalBody').innerHTML=html;
  $('#modalError').textContent='';$('#confirm').textContent=label;$('#confirm').disabled=false;
  dialogAction=action;modal.showModal();
  $('#modalBody textarea, #modalBody input')?.focus();
}
$('#close').onclick=$('#cancel').onclick=()=>modal.close();
modal.oncancel=e=>{if($('#confirm').disabled)e.preventDefault();};
modal.onclose=()=>{$('#modalBody').replaceChildren();dialogAction=null;};
$('#modalForm').onsubmit=async e=>{
  e.preventDefault();if(!dialogAction||$('#confirm').disabled)return;
  const current=revision;
  $('#modalError').textContent='';
  $('#confirm').disabled=$('#close').disabled=$('#cancel').disabled=true;
  try{
    const done=await dialogAction(Object.fromEntries(new FormData(e.target)));
    if(revision!==current)return;
    modal.close();if(done)done();
  }catch(error){
    if(revision!==current)return;
    if(error.status===409){modal.close();message(error.message);load();}
    else $('#modalError').textContent=error.message;
  }finally{$('#confirm').disabled=$('#close').disabled=$('#cancel').disabled=false;}
};
function go(name,query={}){
  const item=$('#nav [data-page="'+name+'"]');if(!item||item.hidden)return;
  page=name;filters=query;answered=false;cursor=null;history=[];
  $('#nav .active')?.classList.remove('active');item.classList.add('active');
  menu(false);
  $('#title').textContent=$('#crumb').textContent=[...item.childNodes].find(n=>n.nodeType===Node.TEXT_NODE&&n.textContent.trim()).textContent.trim();
  $('#period').hidden=!['home','ai'].includes(page);$('#export').hidden=page!=='home';
  window.scrollTo(0,0);load();
}
const navPager=next=>'<div class="pager"><button class="btn" data-action="prev" '+(!history.length?'disabled':'')+'>上一页</button><span>第 '+(history.length+1)+' 页</span><button class="btn" data-action="next" '+(!next?'disabled':'')+'>下一页</button></div>';
function labelRecords(){
  for(const grid of target.querySelectorAll('.records table')){
    const labels=Array.from(grid.querySelectorAll('th'),th=>th.textContent);
    for(const cell of grid.querySelectorAll('td'))cell.dataset.label=labels[cell.cellIndex];
  }
}
async function load(){
  if(!staff)return;
  const current=++revision;latest=live=null;report=null;
  $('#error').hidden=true;$('#updated').textContent='更新中';$('#export').disabled=true;
  target.setAttribute('aria-busy','true');target.innerHTML='<div class="loading">正在读取数据…</div>';
  const query=cursor?'before='+cursor:'';
  try{
    let result,html;
    if(page==='home'||page==='ai'){
      const range=!span?dates:span===7?{}:{from:addDays(today(),1-span),to:today()};
      result=await api('overview?'+new URLSearchParams(range));
      if(write())live=await api('orders/search',{limit:8});
      if(current!==revision)return;
      report=result;
      document.querySelectorAll('[data-days]').forEach(el=>el.classList.toggle('active',Number(el.dataset.days)===span));
      $('#dates span').textContent=span?'自选日期':short(result.from)+' – '+short(result.to);
      $('#dates').classList.toggle('chosen',!span);$('#export').disabled=false;
      $('#supportBadge').hidden=!result.pending.support;$('#supportBadge').textContent=result.pending.support;
      html=page==='home'?overview(result):usage(result);
    }else if(page==='records'){
      result=await api('checkout-records/search',{...filters,before:cursor||''});html=records(result);
    }else if(page==='orders'){
      result=await api('orders/search',{...filters,limit:25,before:cursor||''});html=orders(result);
    }else if(page==='services'){
      result=await api('services');html=services(result);
    }else if(page==='support'){
      result=await api('support?state='+(answered?'answered':'open')+'&'+query);html=support(result);
      if(current===revision&&!answered&&!cursor){$('#supportBadge').hidden=!result.tickets.length;$('#supportBadge').textContent=result.next?'50+':result.tickets.length;}
    }else if(page==='bill'){html=bills();}
    else{result=await api('audit?'+query);html=logbook(result);}
    if(current!==revision)return;
    latest=result;target.innerHTML=html;
    labelRecords();
    $('#updated').textContent='更新于 '+bj(result?.asOf||Date.now()).slice(11,19);
  }catch(e){
    if(current!==revision)return;
    $('#error').textContent=e.message+'，可点击右上角刷新。';$('#error').hidden=false;
    $('#updated').textContent='更新失败';target.replaceChildren();
    if(page==='orders')target.innerHTML=orderFilter();
  }finally{if(current===revision)target.setAttribute('aria-busy','false');}
}
$('#ranges').onclick=e=>{if(e.target.dataset.days){span=Number(e.target.dataset.days);load();}};
const dateField=(name,label,value='',required=false)=>'<label>'+label+'<input type="date" name="'+name+'" value="'+esc(value)+'" '+(required?'required':'')+' max="'+today()+'"></label>';
$('#dates').onclick=()=>dialog('选择统计周期','<p>按北京时间统计，可选连续 1 至 93 天。</p><div class="fields">'+dateField('from','开始日期',report?.from,true)+dateField('to','结束日期',report?.to,true)+'</div>','查看数据',values=>{
  if(values.from>values.to||addDays(values.from,92)<values.to)throw Error('请选择连续 1 至 93 天');
  return ()=>{span=0;dates=values;load();};
});
$('#export').onclick=()=>{
  if(!report)return;
  const rows=['支付日期（北京时间）,实收金额（元）,支付订单数',...report.series.map(d=>[d.day,(d.revenueFen/100).toFixed(2),d.paid].join(','))];
  const link=document.createElement('a');
  link.href=URL.createObjectURL(new Blob(['\uFEFF'+rows.join('\r\n')],{type:'text/csv;charset=utf-8'}));
  link.download='衣先知-实收-'+report.from+'_'+report.to+'.csv';link.click();
  setTimeout(()=>URL.revokeObjectURL(link.href),3000);
};

function metric(data,key,label,mark,format){
  const n=data.totals[key],prior=data.previous[key],rate=prior&&n!=null?(n-prior)/prior*100:null;
  const delta=rate===null?'—':(rate>0?'+':'')+rate.toFixed(1)+'%';
  return '<article class="card metric"><div class="row">'+label+'<span>'+icon(mark)+'</span></div><strong>'+format(n)+'</strong><small title="'+data.previous.from+' 至 '+data.previous.to+'">较上期 <b class="'+(rate>0?'pos':rate<0?'neg':'')+'">'+delta+'</b></small></article>';
}
function chart(r){
  const money=trend==='revenueFen',values=r.series.map(d=>money?d.revenueFen/100:d.paid);
  const narrow=matchMedia('(max-width:560px)').matches;
  const width=narrow?340:680,height=240,x0=48,dx=(width-x0-16)/Math.max(1,values.length-1);
  const max=Math.max(...values),step0=Math.max(max/4,money?0.25:1);
  const base=10**Math.floor(Math.log10(step0)),step=[1,2,2.5,5,10].map(m=>m*base).find(m=>m>=step0&&(money||Number.isInteger(m)))||Math.ceil(step0);
  const x=i=>values.length===1?(width+x0)/2:x0+i*dx,y=v=>204-180*v/(4*step);
  const axis=v=>v>=100000?(v/10000).toFixed(1)+'万':v>=10000?(v/1000)+'k':Math.round(v*100)/100;
  const points=values.map((v,i)=>x(i)+','+y(v)).join(' ');
  let grid='',marks='',labels='';
  for(let i=0;i<=4;i++){
    grid+='<path d="M'+x0+' '+y(i*step)+' H'+(width-16)+'" stroke="#e5e7e9" stroke-dasharray="4 4"/><text x="'+(x0-10)+'" y="'+(y(i*step)+4)+'" text-anchor="end">'+axis(i*step)+'</text>';
  }
  const stride=Math.max(1,Math.ceil((values.length-1)/(narrow?4:7)));
  values.forEach((v,i)=>{
    const d=r.series[i],title=d.day+'　'+cash(d.revenueFen)+' · '+d.paid+' 单';
    if((i%stride===0&&values.length-1-i>=stride*.66)||i===values.length-1)
      labels+='<text text-anchor="middle" x="'+x(i)+'" y="231">'+short(d.day)+'</text>';
    marks+='<g class="point" tabindex="0" aria-label="'+title+'"><title>'+title+'</title><circle cx="'+x(i)+'" cy="'+y(v)+'" r="'+(values.length>16?2:4.2)+'" fill="#fff958" stroke="#23251e" stroke-width="2"/><rect x="'+(x(i)-Math.min(30,dx/2))+'" y="10" width="'+Math.min(60,dx)+'" height="200" fill="transparent"/></g>';
  });
  return '<svg class="chart" viewBox="0 0 '+width+' '+height+'" role="group" aria-label="按日'+(money?'实收金额（元）':'支付订单数')+'"><defs><linearGradient id="area" x2="0" y2="1"><stop stop-color="#fbe438" stop-opacity=".52"/><stop offset="1" stop-color="#fff958" stop-opacity=".03"/></linearGradient></defs>'+grid+
    '<polygon points="'+x(0)+',204 '+points+' '+x(values.length-1)+',204" fill="url(#area)"/><polyline points="'+points+'" stroke="#242622" fill="none" stroke-width="2.6" stroke-linejoin="round"/>'+marks+labels+'</svg>';
}
const colors=['#fedf38','#27292c','#aaa6f2','#73cbbd','#6f9cf7','#e3967c'];
function planColor(plan,index){
  const slot=['premium','standard','basic'].indexOf(plan.id);
  return colors[slot>=0?slot:3+index%3];
}
function mix(data){
  if(!data.totals.paid)return empty('这段时间还没有售出次数包');
  let offset=0;
  const arcs=data.plans.map((p,i)=>{
    const pct=p.paid/data.totals.paid*100;
    const arc='<circle cx="60" cy="60" r="50" pathLength="100" fill="none" stroke="'+planColor(p,i)+'" stroke-width="16" stroke-dasharray="'+(pct>1&&pct<100?pct-.65:pct)+' 100" stroke-dashoffset="-'+offset+'"/>';
    offset+=pct;return arc;
  }).join('');
  return '<div class="ring"><svg viewBox="0 0 120 120" aria-hidden="true">'+arcs+'</svg><strong>'+num(data.totals.paid)+'</strong><small>售出份数</small></div><div class="legend">'+data.plans.map((p,i)=>'<div><svg width="10" height="10"><circle fill="'+planColor(p,i)+'" r="5" cx="5" cy="5"/></svg>'+esc(p.name)+'<b>'+num(p.paid)+' 份</b><span>'+(100*p.paid/data.totals.paid).toFixed(1)+'%</span></div>').join('')+'</div>';
}
function todo(label,n,name,mark,status=''){
  const link=write()||name==='ai';
  return '<button class="task" data-go="'+name+'" data-status="'+status+'" '+(link?'':'disabled')+'>'+icon(mark)+label+'<strong>'+num(n)+'</strong>'+(link?icon('arrow'):'')+'</button>';
}
function overview(r){
  const p=r.pending;
  return '<div class="metrics">'+metric(r,'revenueFen','实收金额（元）','cash',cash)+metric(r,'paid','支付订单','orders',num)+metric(r,'buyers','付费人数','people',num)+metric(r,'avgFen','平均每单（元）','ticket',cash)+'</div>'+livePayments()+
    checkoutSummary(r)+'<div class="split"><article class="card"><div class="row"><h2>支付趋势</h2><div class="switch"><button data-trend="revenueFen" class="'+(trend==='revenueFen'?'active':'')+'">实收金额</button><button data-trend="paid" class="'+(trend==='paid'?'active':'')+'">订单数</button></div></div>'+
    '<small>'+r.from+' 至 '+r.to+' · 北京时间</small><div id="plot">'+chart(r)+'</div><output id="readout" hidden></output></article>'+
    '<article class="card"><h2>次数包销量</h2>'+mix(r)+'</article></div>'+
    '<div class="split"><article class="card"><div class="row"><h2>收款渠道</h2>'+(write()?'<button class="link" data-action="paid">查看订单 '+icon('arrow')+'</button>':'')+'</div>'+
    (r.channels.length?table(['渠道','支付订单','实收金额','金额占比'],r.channels.map(c=>tr('<b>'+fmt(channels,c.channel)+'</b>',num(c.paid),cash(c.revenueFen),(c.revenueFen/r.totals.revenueFen*100).toFixed(1)+'%'))):empty('暂无收款'))+
    '</article><article class="card"><div class="row"><h2>当前待办</h2><small>全部时间</small></div>'+todo('反馈待回复',p.support,'support','support')+todo('对账差异',p.issues,'orders','bill','issues')+todo('待支付订单',p.orders,'orders','orders','pending')+'</article></div>'+
    '<small class="note">按支付时间统计，未扣除退款、手续费和模型费用。上期为所选日期前等长的完整周期，今天的数据截至刷新时。</small>';
}
function usage(r){
  const sum=(list,key)=>list.reduce((s,t)=>s+t[key],0);
  const budget=r.budget;
  const card=(title,value,foot)=>'<article class="card metric"><div>'+title+'</div><strong>'+value+'</strong><small>'+foot+'</small></article>';
  return '<div class="metrics">'+card('今日预算预留',usd(budget.used),budget.limit?'日上限 '+usd(budget.limit):'未配置正预算')+
    card('新建 AI 任务',num(sum(r.tasks,'n')),'当前排队或执行中 '+num(r.pending.running))+
    card('供应商请求',num(sum(r.suppliers,'attempts')),'含重试和备用模型')+card('期间预留',usd(sum(r.suppliers,'reservedMicro')),'消耗未知 '+num(sum(r.suppliers,'unknown'))+' 笔')+'</div>'+
    '<article class="card"><h2>供应商用量</h2><p class="muted">'+r.from+' 至 '+r.to+' · 按请求预留美元预算，实际费用请核对供应商账单。</p>'+
    (r.suppliers.length?table(['服务商','请求数','预留金额','消耗未知','被拒绝'],r.suppliers.map(s=>tr(esc(s.provider),num(s.attempts),usd(s.reservedMicro),num(s.unknown),num(s.rejected)))):empty('期间没有模型请求'))+'</article>'+
    '<div class="split"><article class="card"><h2>任务状态</h2>'+(r.tasks.length?table(['服务','当前状态','任务数'],r.tasks.map(t=>tr(fmt(kinds,t.kind),fmt(statuses,t.status),num(t.n)))):empty('期间没有新任务'))+'</article>'+
    '<article class="card"><h2>次数使用</h2>'+(r.credits.length?table(['当前状态','次数'],r.credits.map(c=>tr(fmt(statuses,c.status),num(c.n)))):empty('期间没有次数记录'))+'</article></div>';
}
function services(d){
  const list=d.services;
  const group=(title,rows)=>'<article class="card"><div class="row"><h2>'+title+'</h2><small>生效状态 / 运营开关</small></div>'+rows.map(s=>{
    const price=s.credits?cash(s.priceFen)+' · '+s.credits+' 次':'';
    return '<div class="service"><div><b>'+esc(s.name)+'</b>'+(price?'<small>'+price+'</small>':'')+'</div><div class="state">'+pill(s.ready?'已开放':s.enabled?'暂不可用':'已暂停',s.ready?'ok':s.enabled?'warn':'')+(s.reason&&s.enabled?'<small>'+esc(s.reason)+'</small>':'')+'</div>'+
      '<button class="toggle" role="switch" aria-label="'+esc(s.name)+'运营开关" aria-checked="'+s.enabled+'" data-service="'+esc(s.key)+'" '+(!write()||(!s.enabled&&s.blocked)?'disabled':'')+'><span></span></button></div>';
  }).join('')+'</article>';
  return '<article class="card intro"><div class="row"><h2>支付渠道</h2>'+(!write()?pill('只读'):'')+'</div><div class="chips">'+Object.entries(d.channels).map(([k,v])=>pill(fmt(channels,k)+(v?' · 已配置':' · 未配置'),v?'ok':'')).join('')+'</div>'+
    '<p class="muted">'+(d.salesReason?'当前无法新购次数包。'+esc(d.salesReason)+'。':'')+'开放状态根据开关和部署配置判断，未向外部服务发起探测。</p></article>'+
    group('次数包销售',list.filter(s=>!s.key.startsWith('ai.')))+group('AI 服务',list.filter(s=>s.key.startsWith('ai.')));
}
function switchService(key){
  const s=latest.services.find(s=>s.key===key),product=key.startsWith('plan.');
  const verb=s.enabled?(product?'下架':'暂停'):(product?'上架':'开启');
  let effect=key.startsWith('ai.')?'暂停后不再接受该服务的新任务。已开始的任务和历史结果不受影响。':'暂停后不能新购或继续付款，已支付订单仍可到账，已购次数保留。';
  if(['ai.TRYON','ai.INSPECT','ai.RECOMMEND'].includes(key))effect+='同时暂停次数包销售。';
  if(key==='ai.INSPECT')effect+='真人试穿和去背景也会暂停。';
  if(!s.enabled)effect='开启后仍需满足部署配置和关联服务条件。';
  dialog(verb+'「'+s.name+'」','<p>'+effect+'</p><label>变更原因<textarea name="reason" required maxlength="160" rows="3" placeholder="写明此次变更的原因，方便后续核查"></textarea></label>','确认'+verb,async values=>{
    if(!values.reason.trim())throw Error('请填写变更原因');
    const result=await api('services/'+encodeURIComponent(key),{enabled:!s.enabled,version:s.version,reason:values.reason.trim()});
    const after=result.services.find(x=>x.key===key);
    return ()=>{message(after.enabled&&!after.ready?'开关已开启，服务暂不可用':s.name+'已'+verb);load();};
  });
}

function select(name,label,choices,value){
  return '<label>'+label+'<select name="'+name+'">'+Object.entries(choices).map(([id,title])=>'<option value="'+id+'" '+(value===id?'selected':'')+'>'+title+'</option>').join('')+'</select></label>';
}
const ownerField=f=>admin()?'<label>购买账号<input name="owner" placeholder="邮箱关键字" value="'+esc(f.owner)+'"></label>':'';
const copyButton=(value,label)=>'<button type="button" class="copy" data-copy="'+esc(value)+'" aria-label="复制'+label+'" title="复制'+label+'">'+icon('copy')+'</button>';
const account=value=>esc(value)+(value&&value!=='已注销'?copyButton(value,'账号'):'');
const numberCell=(id,label='订单号')=>'<span class="mono">'+esc(id)+'</span>'+copyButton(id,label);
document.addEventListener('click',async e=>{
  const button=e.target.closest('button[data-copy]');
  if(!button)return;
  try{
    await navigator.clipboard.writeText(button.dataset.copy);
    button.classList.add('copied');button.innerHTML=icon('check');
    setTimeout(()=>{button.classList.remove('copied');button.innerHTML=icon('copy');},1200);
  }catch{
    const note='复制失败，请手动选择文本复制';
    if($('#modal').open)$('#modalError').textContent=note;else message(note);
  }
});
function records(d){
  const f=filters;
  const form='<form id="search" class="card fields"><label>记录号<input name="id" placeholder="记录号或片段" value="'+esc(f.id)+'"></label>'+
    ownerField(f)+select('channel','付款方式',{'':'全部方式',...channels},f.channel)+dateField('from','从',f.from)+dateField('to','至',f.to)+
    '<div class="buttons"><button class="primary">'+icon('search')+'查询</button><button type="button" class="btn" data-go="records">重置</button></div></form>';
  const rows=d.records.map(row=>tr(
    numberCell(row.id,'记录号'),time(row.createdAt),account(row.owner),
    esc(row.plan.name)+'<small>'+num(row.plan.credits)+' 次</small>',fmt(channels,row.channel),
    '<b>'+cash(row.priceFen)+'</b>',cash(row.paidFen),pill('已完成','ok')));
  return form+'<article class="card"><div class="row"><h2>体验支付记录</h2><small>北京时间</small></div>'+
    '<p class="muted">仅记录用户选择的套餐和付款方式。实际扣款为零，不计入实收、对账或次数发放。</p>'+
    (rows.length?table(['记录号','完成时间','账号','次数包','付款方式','选购金额','实付','状态'],rows,'id="recordRows"'):empty('没有匹配的体验支付记录'))+
    navPager(d.next)+'</article>';
}
function livePayments(){
  if(!live)return '';
  const list=live.orders||[];
  const rows=list.map(o=>tr(
    numberCell(o.id)+'<small>'+time(o.createdAt)+'</small>',account(o.owner),
    esc(o.plan?.name||'')+'<small>'+num(o.plan?.credits||0)+' 次</small>',cash(o.priceFen),fmt(channels,o.channel),
    pill(fmt(statuses,o.status),o.status==='paid'?'ok':o.status==='pending'?'warn':'')+'<small>'+time(o.paidAt)+'</small>',
    '<button class="link" data-detail="'+esc(o.id)+'">详情</button>'));
  return '<article class="card live-pay"><div class="row"><h2>最近支付订单</h2>'+
    (write()?'<button class="link" data-go="orders">查看全部订单 '+icon('arrow')+'</button>':'')+'</div>'+
    '<small>含已支付、待支付和已关闭订单。支付成功后自动发放次数，未确认的订单可在订单详情向渠道核验。</small>'+
    (rows.length?table(['订单号 / 下单时间','账号','次数包','金额','渠道','状态 / 支付时间','操作'],rows,'id="liveOrders"'):empty('还没有支付订单'))+
    '</article>';
}
function checkoutSummary(r){
  if(!r.checkout?.count)return '';
  return '<article class="card checkout-summary"><div class="row"><h2>体验支付</h2>'+
    (write()?'<button class="link" data-action="receipts">查看记录 '+icon('arrow')+'</button>':'')+'</div>'+
    '<div class="checkout-stats"><div>完成笔数<b>'+num(r.checkout.count)+'</b></div><div>选购金额<b>'+cash(r.checkout.selectedFen)+'</b></div>'+
    '<div>实付金额<b>¥0.00</b></div></div><small>以上数据不计入实收及次数包销量。</small></article>';
}
function orderFilter(){
  const f=filters;
  return '<form id="search" class="card fields"><label>订单号<input name="id" placeholder="订单号或片段" value="'+esc(f.id)+'"></label>'+
    ownerField(f)+
    select('channel','渠道',{'':'全部渠道',...channels},f.channel)+select('status','状态',{'':'全部状态',pending:'待支付',paid:'已支付',closed:'已关闭'},f.status)+
    select('basis','时间依据',{created:'下单时间',paid:'支付时间'},f.basis)+dateField('from','从',f.from)+dateField('to','至',f.to)+
    '<div class="buttons"><button class="primary">'+icon('search')+'查询</button><button type="button" class="btn" data-action="reset">重置</button></div></form>';
}
const orderLink=id=>'<button data-order="'+esc(id)+'" class="link mono">'+esc(id)+'</button>'+copyButton(id,'订单号');
function orders(d){
  const issues=d.issues;
  const diff=issues.length?'<details class="card diff" '+(filters.focus?'open':'')+'><summary>未处理的对账差异 · '+issues.length+(issues.length===500?'（最近 500 条）':'')+'</summary>'+
    table(['订单号','原因','更新时间'],issues.map(i=>tr(orderLink(i.order_id),esc(i.reason),time(i.updated_at))))+'</details>':'';
  const data=table(['订单 / 下单时间','账号','次数包','实收 / 应付','渠道','状态 / 支付时间','操作'],d.orders.map(o=>tr(
    numberCell(o.id)+'<small>'+time(o.createdAt)+'</small>',account(o.owner),esc(o.plan.name)+'<small>'+num(o.plan.credits)+' 次</small>',
    '<b>'+cash(o.priceFen)+'</b>',fmt(channels,o.channel),pill(fmt(statuses,o.status),o.status==='paid'?'ok':o.status==='pending'?'warn':'')+'<small>'+time(o.paidAt)+'</small>',
    '<button class="link" data-detail="'+esc(o.id)+'">详情</button>')),'id="list"');
  return orderFilter()+diff+'<article class="card"><div class="row"><h2>订单列表</h2><button class="link" data-go="records">体验支付记录 ›</button></div>'+data+(!d.orders.length?empty('没有匹配的订单'):'')+navPager(d.next)+'</article>';
}
function orderDetail(id){
  const o=latest?.orders?.find(x=>x.id===id)||live?.orders?.find(x=>x.id===id);
  const pairs=[['订单号',numberCell(id)],['账号',account(o.owner)],['商品',esc(o.plan.name)+' · '+num(o.plan.credits)+' 次'],['支付渠道',fmt(channels,o.channel)],['订单金额',cash(o.priceFen)],['订单状态',fmt(statuses,o.status)],['下单时间',time(o.createdAt)],['支付时间',time(o.paidAt)]];
  if(admin())pairs.push(['交易流水',esc(o.tradeId||'—')]);
  const options=admin()?select('action','渠道操作',{check:'向渠道核验订单',reissue:'核验并补发次数'})+'<p>仅在渠道确认已付款后发放，已到账的订单不会重复增加次数。</p>':'';
  dialog('订单详情','<dl>'+pairs.map(([k,v])=>'<dt>'+k+'</dt><dd>'+v+'</dd>').join('')+'</dl>'+options,admin()?'确认执行':'知道了',async values=>{
    if(!admin())return;
    const result=await api('orders/'+encodeURIComponent(id)+'/'+values.action,{});
    return ()=>{message('订单状态 · '+fmt(statuses,result.status));load();};
  });
}
function support(d){
  return '<article class="card"><div class="row"><h2>反馈收件箱</h2><div class="switch"><button data-inbox="open" class="'+(!answered?'active':'')+'">待回复</button><button data-inbox="answered" class="'+(answered?'active':'')+'">已回复</button></div></div>'+
    (d.tickets.length?d.tickets.map(t=>'<section class="ticket"><div class="row"><b>'+account(t.owner)+'</b><small>'+time(t.created_at)+'</small></div><p>'+esc(t.body)+'</p>'+
      (t.order_id?'<div>关联订单 '+orderLink(t.order_id)+'</div>':'')+(t.reply?'<blockquote>'+esc(t.reply)+'<small>'+time(t.answered_at)+'</small></blockquote>':'<button class="btn" data-ticket="'+esc(t.id)+'">回复用户</button>')+'</section>').join(''):empty(answered?'还没有回复记录':'没有待回复的反馈'))+navPager(d.next)+'</article>';
}
function reply(id){
  const t=latest.tickets.find(x=>x.id===id);
  dialog('回复用户','<blockquote>'+esc(t.body)+'</blockquote><label>回复内容<textarea required maxlength="800" name="reply" rows="6" placeholder="回复会展示在用户的反馈记录中"></textarea></label>','发送回复',async values=>{
    if(!values.reply.trim())throw Error('请填写回复内容');
    await api('support/'+encodeURIComponent(id),values);
    return ()=>{message('回复已发送');cursor=null;history=[];load();};
  });
}
function bills(){
  return '<article class="card"><h2>导入渠道日账单</h2><p>请选择同一支付渠道、同一北京时间自然日的全部成功交易。缺少交易会产生对账差异。</p>'+
    '<form class="fields" id="billForm">'+select('channel','账单渠道',channels)+dateField('date','支付日期',addDays(today(),-1),true)+
    '<label class="file">CSV 账单<input type="file" name="file" required accept=".csv,text/csv"></label><button class="primary">预览核对</button></form>'+
    '<p class="muted">请先将渠道账单整理为 UTF-8 CSV，最多 2 MB、10,000 行。三列依次为本地订单号、渠道交易号和支付金额（整数分）。</p>'+
    '<code>id,tradeId,priceFen</code><output id="billError" class="error"></output></article><div id="outcome"></div>';
}
async function previewBill(form){
  const {date,channel,file}=Object.fromEntries(new FormData(form));
  if(file.size>2*1024*1024)throw Error('文件超过 2 MB');
  const [head,...lines]=(await file.text()).replace(/^\uFEFF/,'').trim().split(/\r?\n/);
  if(!form.isConnected)return;
  if(head!=='id,tradeId,priceFen'||!lines.length||lines.length>10000)throw Error('请核对表头和交易行数');
  const ids=new Set();
  const rows=lines.map((line,i)=>{
    const [id,tradeId,price,...rest]=line.split(',');
    if(rest.length||!/^[a-f0-9]{32}$/.test(id)||ids.has(id)||!/^[-\w]{1,100}$/.test(tradeId)||!/^[1-9]\d{0,9}$/.test(price))
      throw Error('第 '+(i+2)+' 行格式不符或订单重复');
    ids.add(id);return {id,tradeId,priceFen:Number(price)};
  });
  dialog('确认账单范围','<p>'+date+' · '+channels[channel]+'</p><h2>'+num(rows.length)+' 笔 · '+cash(rows.reduce((s,o)=>s+o.priceFen,0))+'</h2><p>核对会更新差异记录，不会发放次数。请确认已导入整天的成功交易。</p>','开始核对',async()=>{
    const r=await api('reconcile',{date,channel,rows});
    return ()=>{
      form.reset();
      $('#outcome').innerHTML='<article class="card"><h2>已核对 '+r.checked+' 笔，发现 '+r.issues.length+' 项差异</h2>'+
        (r.issues.length?table(['订单号','差异原因'],r.issues.map(i=>tr(orderLink(i.id),esc(i.reason)))):'')+'</article>';
      labelRecords();
    };
  });
}
function logbook(d){
  const actions={switch:'服务变更',check:'请求核验',reissue:'请求补发',reply:'回复反馈',reconcile:'核对账单'};
  return '<article class="card"><div class="row"><h2>变更与操作</h2><small>北京时间</small></div>'+
    (d.entries.length?table(['时间','操作人','操作','对象','变化','原因 / 摘要'],d.entries.map(e=>tr(time(e.created_at),esc(e.actor)+'<small>'+fmt(roleNames,e.role)+'</small>',fmt(actions,e.action),esc(e.subject),e.action==='switch'?(e.before_value?'开启 → 暂停':'暂停 → 开启'):'—','<div class="reason">'+esc(e.reason)+'</div>'))):empty('还没有操作记录'))+navPager(d.next)+'</article>';
}
function showPoint(e){
  const output=$('#readout');if(!output)return;
  const point=e.target.closest('.point');
  output.hidden=!point;if(point)output.textContent=point.getAttribute('aria-label');
}
for(const event of ['pointerover','focusin','pointerdown'])target.addEventListener(event,showPoint);
target.addEventListener('pointerleave',()=>{if($('#readout'))$('#readout').hidden=true;});
target.onsubmit=async e=>{
  e.preventDefault();const form=e.target;
  if(form.matches('#search')){
    filters=Object.fromEntries([...new FormData(form)].map(([k,v])=>[k,v.trim()]));
    cursor=null;history=[];load();
  }else if(form.id==='billForm'){
    $('#billError').textContent='';form.querySelector('button').disabled=true;
    try{await previewBill(form);}catch(error){if(form.isConnected)$('#billError').textContent=error.message;}
    finally{form.querySelector('button').disabled=false;}
  }
};
target.onclick=e=>{
  const button=e.target.closest('button');if(!button||button.disabled)return;
  const d=button.dataset;
  if(d.trend){
    trend=d.trend;$('#plot').innerHTML=chart(report);
    document.querySelectorAll('[data-trend]').forEach(el=>el.classList.toggle('active',el===button));
  }else if(d.go)go(d.go,d.status==='issues'?{focus:true}:d.status?{status:d.status}:{});
  else if(d.action==='receipts')go('records',{from:report.from,to:report.to});
  else if(d.action==='paid')go('orders',{from:report.from,to:report.to,status:'paid',basis:'paid'});
  else if(d.action==='reset')go('orders');
  else if(d.action==='prev'||d.action==='next'){
    if(d.action==='next'){history.push(cursor);cursor=latest.next;}else cursor=history.pop();
    window.scrollTo(0,0);load();
  }else if(d.service)switchService(d.service);
  else if(d.ticket)reply(d.ticket);
  else if(d.inbox){answered=d.inbox==='answered';cursor=null;history=[];load();}
  else if(d.detail)orderDetail(d.detail);
  else if(d.order)go('orders',{id:d.order});
};
})();
