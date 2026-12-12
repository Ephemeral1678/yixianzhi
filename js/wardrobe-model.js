/* Shared business rules. Image inspection is authoritative only on the server. */
(function(root){
  const categories=['上衣','下装','鞋子','连体裙','外套','包包','配饰'],scenes=['日常','通勤','约会','旅行','其他'];
  function normalize(i){const x={...i,ownership:i.ownership===undefined?'owned':i.ownership};
    x.originalImage=i.originalImage||i.dataUrl||null;x.cutoutImage=i.cutoutImage||null;
    x.dataUrl=x.cutoutImage||x.originalImage;return x;}
  function validate(i){
    if(!i||typeof i.name!=='string'||i.name.length>80||!categories.includes(i.cat))throw Error('衣物格式无效');
    if(i.ownership!==undefined&&!['owned','wishlist'].includes(i.ownership))throw Error('衣物归属无效');
    if(i.warmth!==undefined&&!['','light','medium','warm'].includes(i.warmth))throw Error('保暖标签无效');
    if(i.color!==undefined&&(typeof i.color!=='string'||i.color.length>30))throw Error('颜色格式无效');
    if(i.scene!==undefined&&!scenes.includes(i.scene))throw Error('衣物场景无效');
    if(i.processing!==undefined){const p=i.processing;if(!p||typeof p!=='object'||Array.isArray(p)||!/^media:[a-f0-9]{64}$/.test(p.source)||typeof p.operationId!=='string'||p.operationId.length>120||typeof p.version!=='string'||p.version.length>100)throw Error('图片处理关联无效');}
    return i;
  }
  function context(value={}){
    if(!value||typeof value!=='object'||Array.isArray(value))throw Error('穿搭条件无效');
    const {date='',scene='日常',temperature=null}=value;
    if(typeof date!=='string'||(date&&(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(Date.parse(date))||new Date(date).toISOString().slice(0,10)!==date)))throw Error('日期无效');
    if(!scenes.includes(scene)||temperature!==null&&(!Number.isFinite(temperature)||temperature<-50||temperature>60))throw Error('场景或温度无效');
    return {date,scene,temperature};
  }
  function tomorrow(){const d=new Date();d.setDate(d.getDate()+1);return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;}
  function layout(value,ids){
    if(!Array.isArray(value)||!Array.isArray(ids)||value.length>7||new Set(value.map(p=>p?.id)).size!==value.length)throw Error('画布格式无效');
    return value.map(p=>{
      if(!p||!ids.includes(p.id)||![p.x,p.y,p.w,p.z].every(Number.isFinite)||p.x<0||p.x>1||p.y<0||p.y>1||p.w<.12||p.w>.85||!Number.isInteger(p.z)||p.z<0||p.z>100)throw Error('画布位置无效');
      return {id:p.id,x:p.x,y:p.y,w:p.w,z:p.z};
    });
  }
  function palette(i){return i.color||i.labels?.颜色||'';}
  function choices(pool,around,settings={},pref=[]){
    const ctx=context(settings),anchor=pool.find(i=>i.id===around),t=ctx.temperature;
    const temp=t===null?'':t<=12?'warm':t>=25?'light':'medium';
    const gender=anchor?.gender||(pref.length===1?(pref[0]==='女装'?'f':'m'):null);
    const score=i=>(i.scene===ctx.scene?4:0)+(temp&&['上衣','外套','下装','连体裙'].includes(i.cat)?(i.warmth===temp?6:i.warmth?-3:0):0)
      +(gender&&i.gender===gender?3:0)+(/黑|灰|白|卡其|米/.test(palette(i))?1:0);
    const valid=pool.filter(i=>!anchor?.gender||!i.gender||i.gender===anchor.gender);
    const group=Object.fromEntries(categories.map(cat=>[cat,valid.filter(i=>i.cat===cat).sort((a,b)=>score(b)-score(a)||String(a.id).localeCompare(String(b.id))).slice(0,6)]));
    const core=anchor?.cat,types=[];
    if(core!=='连体裙'&&(core==='上衣'||core==='下装'||!group.连体裙.length||group.上衣.length&&group.下装.length))types.push(['上衣','下装']);
    if(group.连体裙.length&&!['上衣','下装'].includes(core))types.push(['连体裙']);
    const results=[];
    for(const type of types){
      const need=[...type,'鞋子'];
      if(t!==null&&t<=12||core==='外套')need.push('外套');
      if(core&&!need.includes(core))need.push(core);
      const parts=need.map(cat=>cat===core?[anchor]:group[cat].length?group[cat]:[null]);
      // Limit candidates before combining. Even a 1000-piece closet never enumerates the full wardrobe.
      function visit(index,list){
        if(index<parts.length){
          for(const item of parts[index])visit(index+1,item?[...list,item]:list);
          return;
        }
        const genders=new Set(list.map(i=>i.gender).filter(Boolean));if(genders.size>1)return;
        const missing=need.filter(cat=>!list.some(i=>i.cat===cat));
        const colors=list.map(palette).filter(Boolean);
        const notes=[];
        if(missing.length)notes.push('还缺'+missing.join('、'));
        if(t!==null&&t<=12&&!missing.includes('外套'))notes.push('低温加一件外套');
        if(t!==null&&list.some(i=>['上衣','外套','连体裙'].includes(i.cat)&&!i.warmth))notes.push('部分保暖标签未填');
        const points=list.reduce((sum,i)=>sum+score(i),0)/Math.max(list.length,1)-missing.length*8+(colors.length>1&&new Set(colors).size<colors.length?1:0);
        results.push({points,items:list.map(i=>i.id),missing,reason:notes.join(' · ')||ctx.scene+' · '+(temp?({warm:'保暖',light:'轻薄',medium:'适中'})[temp]+'优先':'按场景选搭'),context:ctx,method:'rules'});
      }
      visit(0,[]);
    }
    if(!results.some(r=>r.items.length)&&!anchor&&pool.length){
      const item=pool.slice().sort((a,b)=>score(b)-score(a))[0];return choices(pool,item.id,settings,pref);
    }
    const picked=[];
    while(results.length&&picked.length<3){
      const rank=r=>r.points-3*picked.reduce((s,p)=>s+r.items.filter(id=>p.items.includes(id)).length,0);
      let best=0;for(let i=1;i<results.length;i++)if(rank(results[i])>rank(results[best]))best=i;
      picked.push(results.splice(best,1)[0]);
    }
    return picked;
  }
  function recommend(pool,around,settings={},pref=[]){
    return choices(pool,around,settings,pref)[0]||{items:[],missing:[],context:context(settings),reason:'先添加衣物',method:'rules'};
  }
  const api={choices,layout,categories,scenes,normalize,validate,context,tomorrow,recommend};
  if(typeof module!=='undefined')module.exports=api;else root.WardrobeModel=api;
})(globalThis);
