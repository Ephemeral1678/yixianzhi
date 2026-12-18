// Local outfit planning. Weather uses the device location automatically; no manual temperature entry.
(()=>{
const today=()=>WeatherContext.today(),tomorrow=()=>WeatherContext.tomorrow();
const key=LocalState.key,epoch=LocalState.epoch,valid=()=>key===LocalState.key&&epoch===LocalState.epoch&&!LocalState.locked;
const dialog=$('#weatherDialog'),form=dialog.querySelector('form'),fields=form.elements;
let scene='日常',date=today(),temperature=null,weatherAt=null,weatherRows=[],weatherState='idle',loadingWeather=false,options=[],index=0;
const hasToken=()=>!!Store.get().account?.token;
function weatherLabel(){
 if(loadingWeather||weatherState==='loading')return '获取天气…';
 if(weatherState==='ready'&&temperature!==null)return temperature+'° · 当地';
 return '天气暂不可用';
}
function weatherHint(){
 if(loadingWeather||weatherState==='loading')return '正在获取当地天气…';
 if(!hasToken())return '登录后可按当地天气选搭。';
 if(weatherState==='ready'&&temperature!==null)return '当地天气约 '+temperature+'°C，已自动用于选搭。';
 return '天气暂不可用，仍可只按场景选搭。';
}
function refresh(){
 const own=wardrobeItems(),preset=!own.length;
 const pool=preset?presetItems():own;
 options=WardrobeModel.choices(pool,null,{scene,date,temperature},Store.get().profile.pref).filter(r=>r.items.length);
 if(index>=options.length)index=0;
 $('#todayTitle').textContent=date===today()?'今天穿什么':'明天穿什么';
 $('#weatherLabel').textContent=weatherLabel();
 $('#mixSource').textContent=preset?'预设试搭':'我的衣橱';
 $('#mixSource').href='wardrobe.html';
 $('#mixScene').querySelectorAll('button').forEach(b=>b.setAttribute('aria-pressed',b.textContent===scene));
 render();
}
function render(){
 const r=options[index],items=(r?.items||[]).map(itemById).filter(Boolean);
 $('#dayImages').innerHTML=items.length?items.map(it=>'<div data-category="'+it.cat+'">'+itemImg(it)+'</div>').join(''):'<div class="empty-board">暂时没有可用的搭配</div>';
 $('#dayImages').dataset.count=items.length;
 $('#dayCounter').textContent=r?String(index+1).padStart(2,'0')+' / '+String(options.length).padStart(2,'0'):'';
 $('#dayNote').textContent=r?r.reason:'给衣橱添点衣服，试试按场景选搭';
 $('#nextSet').hidden=options.length<2;$('#useSet').disabled=!items.length;
}
function applyDate(dateKey){
 const picked=WeatherContext.pick(weatherRows,dateKey);
 temperature=picked?picked.temperature:null;
 weatherAt=picked?picked.at:null;
 weatherState=weatherRows.length&&picked?'ready':weatherState==='loading'?'loading':'error';
}
async function loadWeather(force=false,announce=false){
 if(!hasToken()){weatherState='error';refresh();return;}
 loadingWeather=true;weatherState='loading';refresh();updateDialogStatus();
 try{
  const memo=await WeatherContext.load({force});
  weatherRows=memo.rows||[];applyDate(date);
  if(weatherAt===null)weatherState='error';
 }catch(e){
  weatherRows=[];temperature=null;weatherAt=null;weatherState='error';
  if(announce)toast(e.message||'天气暂不可用');
 }finally{loadingWeather=false;refresh();updateDialogStatus();}
}
function updateDialogStatus(){
 if(!fields.day)return;
 if(!dialog.open)fields.day.value=date===today()?'today':'tomorrow';
 $('#weatherHint').textContent=weatherHint();
 const btn=$('#applyWeather');btn.disabled=loadingWeather;
}
$('#mixScene').innerHTML=WardrobeModel.scenes.map(s=>'<button>'+s+'</button>').join('');
$('#mixScene').onclick=e=>{if(e.target.tagName!=='BUTTON')return;scene=e.target.textContent;index=0;refresh();};
$('#nextSet').onclick=()=>{index=(index+1)%options.length;render();};
$('#useSet').onclick=()=>{const r=options[index];if(r)AppNav.go('tryon.html?'+new URLSearchParams({items:r.items.join(','),context:JSON.stringify(r.context)}));};
$('#weatherOpen').onclick=()=>{
 updateDialogStatus();dialog.showModal();
 if(weatherState==='idle'||weatherState==='error')loadWeather(false,false);
};
$('#relocateWeather').onclick=()=>loadWeather(true,true);
$('#closeWeather').onclick=()=>dialog.close();
fields.day.onchange=()=>{
 const shown=fields.day.value==='today'?today():tomorrow();
 const picked=weatherRows.length?WeatherContext.pick(weatherRows,shown):null;
 $('#weatherHint').textContent=loadingWeather?'正在获取当地天气…':picked?('该日预计 '+picked.temperature+'°C。'):weatherHint();
};
form.onsubmit=e=>{
 e.preventDefault();
 const chosen=fields.day.value==='today'?today():tomorrow();
 const picked=weatherRows.length?WeatherContext.pick(weatherRows,chosen):null;
 date=chosen;temperature=picked?picked.temperature:null;weatherAt=picked?picked.at:null;
 if(picked)weatherState='ready';
 index=0;refresh();dialog.close();
};
refresh();
if(hasToken())loadWeather(false,false);
window.addEventListener('data-synced',refresh);
})();
