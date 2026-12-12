// Local outfit planning. Weather is opt-in and only a city name is sent to our server.
(()=>{
const today=()=>{const d=new Date();return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');};
const key=LocalState.key,epoch=LocalState.epoch,valid=()=>key===LocalState.key&&epoch===LocalState.epoch&&!LocalState.locked;
const dialog=$('#weatherDialog'),form=dialog.querySelector('form'),fields=form.elements;
let scene='日常',date=today(),temperature=null,city='',weather=null,options=[],index=0;
function refresh(){
 const own=wardrobeItems(),preset=!own.length;
 const pool=preset?presetItems():own;
 options=WardrobeModel.choices(pool,null,{scene,date,temperature},Store.get().profile.pref).filter(r=>r.items.length);
 if(index>=options.length)index=0;
 $('#todayTitle').textContent=date===today()?'今天穿什么':'明天穿什么';
 const label=city?city+' '+temperature+'°':temperature!==null?temperature+'° · 手动':'设置天气';
 $('#weatherLabel').textContent=label;
 $('#mixSource').textContent=preset?'预设试搭':'我的衣橱';
 $('#mixSource').href=preset?'add-clothes.html':'wardrobe.html';
 $('#mixScene').querySelectorAll('button').forEach(b=>b.setAttribute('aria-pressed',b.textContent===scene));
 $('#weatherByline').hidden=!weather;
 if(weather)$('#forecastTime').textContent='北京时间 '+new Date(weather.at).toLocaleTimeString('zh-CN',{timeZone:'Asia/Shanghai',hour:'2-digit',minute:'2-digit'})+' 预报 · 已取整 · ';
 $('#addFirst').hidden=!preset;render();
}
function render(){
 const r=options[index],items=(r?.items||[]).map(itemById).filter(Boolean);
 $('#dayImages').innerHTML=items.length?items.map(it=>'<div data-category="'+it.cat+'">'+itemImg(it)+'</div>').join(''):'<a class="btn btn-primary" href="add-clothes.html">添加第一件衣服</a>';
 $('#dayImages').dataset.count=items.length;
 $('#dayCounter').textContent=r?String(index+1).padStart(2,'0')+' / '+String(options.length).padStart(2,'0'):'';
 $('#dayNote').textContent=r?r.reason:'给衣橱添点衣服，试试按场景选搭';
 $('#nextSet').hidden=options.length<2;$('#useSet').disabled=!items.length;
}
$('#mixScene').innerHTML=WardrobeModel.scenes.map(s=>'<button>'+s+'</button>').join('');
$('#mixScene').onclick=e=>{if(e.target.tagName!=='BUTTON')return;scene=e.target.textContent;index=0;refresh();};
$('#nextSet').onclick=()=>{index=(index+1)%options.length;render();};
$('#useSet').onclick=()=>{const r=options[index];if(r)AppNav.go('tryon.html?'+new URLSearchParams({items:r.items.join(','),context:JSON.stringify(r.context)}));};
$('#weatherOpen').onclick=async()=>{
 fields.day.value=date===today()?'today':'tomorrow';fields.temperature.value=temperature??'';fields.city.value=city;fields.temperature.disabled=!!city;
 $('#weatherHint').textContent='可手动填温度，无需定位。';dialog.showModal();
 if(AppAPI.demo||!Store.get().account?.token||fields.city.options.length>1)return;
 try{
   const data=await Membership.api('/api/service-info');
   if(!valid()||fields.city.options.length>1)return;
   for(const name of data.cities||[])fields.city.add(new Option(name,name));
   $('#cityField').hidden=!data.cities?.length;
 }catch{}
};
$('#closeWeather').onclick=()=>dialog.close();
fields.city.onchange=()=>{fields.temperature.disabled=!!fields.city.value;$('#weatherHint').textContent=fields.city.value?'使用城市中心的北京时间预报，明天取中午温度。':'可手动填温度，无需定位。';};
form.onsubmit=async e=>{
 e.preventDefault();
 const selected=fields.city.value,chosen=fields.day.value==='today'?today():WardrobeModel.tomorrow();
 let temp=fields.temperature.value===''?null:Number(fields.temperature.value),meta=null;
 const submit=$('#applyWeather');submit.disabled=true;fields.day.disabled=true;fields.city.disabled=true;
 try{
   if(selected){
     $('#weatherHint').textContent='正在查询城市预报…';
     const data=await Membership.api('/api/weather?city='+encodeURIComponent(selected));
     const target=chosen===today()?Date.now():Date.parse(chosen+'T12:00:00+08:00');
     const row=data.rows.filter(r=>new Date(r.time+28800000).toISOString().slice(0,10)===chosen).sort((a,b)=>Math.abs(a.time-target)-Math.abs(b.time-target))[0];
     if(!row||Math.abs(row.time-target)>3*3600000)throw Error('该时段暂时没有预报，请手动填写');
     temp=row.temperature;meta={at:row.time};
   }
   if(!valid()||!dialog.open||selected!==fields.city.value)return;
   date=chosen;temperature=temp;city=selected;weather=meta;index=0;refresh();dialog.close();
 }catch{fields.city.value='';fields.temperature.disabled=false;fields.temperature.value='';$('#weatherHint').textContent='暂时取不到预报，请手动填温度。';}
 finally{submit.disabled=false;fields.day.disabled=false;fields.city.disabled=false;}
};
refresh();window.addEventListener('data-synced',refresh);
})();
