
  renderStatusbar();

  // After adding clothes, resume the latest local outfit instead of replaying an old entry link.
  const resumePicker = history.state?.accountKey === LocalState.key &&
    history.state?.generation === LocalState.record.generation && history.state?.resumePicker;
  const qs = new URLSearchParams(resumePicker ? '' : location.search);
  let wearing = [];           // 当前上身的单品 id
  let curOutfitId = null;
  let aiAround = null;
  let genImage = null;        // 真模型返回的整图结果（占位实现下为 null）
  let aiCaps={};
  AI.capabilities().then(c=>{aiCaps=c;setLoading(generating);syncAIBtn();});
  let generating = false;     // 是否正在生成（生成中显示加载态，不显示临时叠图）

  /* 初始状态：?outfit= / ?items= / ?item= */
  if (qs.get("outfit")) {
    const o = outfitById(qs.get("outfit"));
    if (o) { wearing = o.items.filter(id=>itemById(id)); curOutfitId = o.id; }
  } else if (qs.get("items")) {
    wearing = qs.get("items").split(",").filter(id => itemById(id));
  } else if (qs.get("item")) {
    wearing = itemById(qs.get("item")) ? [qs.get("item")] : [];
    aiAround = qs.get("item");
  } else {
    wearing = (Store.get().outfitDraft?.items || []).filter(id=>itemById(id));
    curOutfitId = Store.get().outfitDraft?.outfitId || null;
  }

  let outfitContext=WardrobeModel.context(outfitById(curOutfitId)?.context||Store.get().outfitDraft?.context||{date:WardrobeModel.tomorrow()});
  let ruleReason='',mode=resumePicker?.mode || 'flat',matching=false;
  if(qs.has('context'))try{outfitContext=WardrobeModel.context(JSON.parse(qs.get('context')));}catch{}
  wearing=[...new Set(wearing)].slice(0,7);
  const board=new FlatBoard($('#flatBoard'),(!qs.has('items')&&!qs.has('item')?(qs.has('outfit')?outfitById(curOutfitId)?.layout:Store.get().outfitDraft?.layout):null)||[],saveDraft);
  function saveDraft(){Store.set({outfitDraft:{items:[...wearing],outfitId:curOutfitId,context:outfitContext,layout:board.positions()}});}
  $('#showBoard').onclick=()=>{mode='flat';renderStage();};
  $('#showPerson').onclick=()=>{mode='person';renderStage();};
  addEventListener('tryon-accepted',()=>{if(generating){$('#stageProgress').textContent='已提交，可离开本页';$('#openTasks').hidden=false;}});
  addEventListener('tryon-stage',e=>{if(generating)$('#stageProgress').textContent=e.detail;});
  function anchorId(){return wearing.find(id=>itemById(id)?.ownership==='wishlist')||(aiAround&&wearing.includes(aiAround)?aiAround:null)||wearing.find(isPresetItem)||null;}
  function contextLabel(){const trial=wearing.some(id=>itemById(id)?.ownership==='wishlist');$('#outfitContext').textContent=[trial?'试搭 · 含未购买衣物':wearing.some(isPresetItem)?'预设试搭':'',outfitContext.date,outfitContext.scene,outfitContext.temperature===null?'':outfitContext.temperature+'°C',ruleReason].filter(Boolean).join(' · ');}
  let suggestRows=null;
  function setSuggestHint(hint,dateKey,loading=false){
    if(!hint)return;
    const picked=loading||!suggestRows?null:WeatherContext.pick(suggestRows,dateKey);
    hint.textContent=loading?'正在获取当地天气…':picked?('当地'+(dateKey===WeatherContext.today()?'当前':'预计')+' '+picked.temperature+'°C，已用于选搭。'):'天气暂不可用，将只按场景选搭。';
  }
  $('#btnSuggest').onclick=()=>{
    const d=document.createElement('dialog');d.className='product-dialog';
    d.innerHTML='<form><h2>选一套</h2><label>日期<input type="date" name="date" required></label><label>场景<select name="scene">'+WardrobeModel.scenes.map(x=>'<option>'+x+'</option>').join('')+'</select></label><p id="suggestWeather" role="status"></p><div class="product-actions"><button type="button" class="btn btn-ghost" data-close>取消</button><button class="btn btn-primary">按条件选搭</button></div></form>';
    const f=d.querySelector('form'),hint=d.querySelector('#suggestWeather');
    f.elements.date.value=outfitContext.date||WeatherContext.tomorrow();f.elements.scene.value=outfitContext.scene;
    const currentDate=()=>f.elements.date.value||WeatherContext.today();
    if(suggestRows)setSuggestHint(hint,currentDate(),false);
    else{
      setSuggestHint(hint,currentDate(),true);
      const peek=WeatherContext.peek();
      (peek?Promise.resolve(peek):WeatherContext.load()).then(memo=>{suggestRows=memo.rows||[];if(d.open)setSuggestHint(hint,currentDate(),false);}).catch(()=>{if(d.open)hint.textContent='天气暂不可用，将只按场景选搭。';});
    }
    f.elements.date.onchange=()=>setSuggestHint(hint,currentDate(),false);
    d.querySelector('[data-close]').onclick=()=>d.close();d.onclose=()=>d.remove();
    f.onsubmit=e=>{e.preventDefault();try{
      const chosenDate=f.elements.date.value;
      let temp=null;
      if(suggestRows){const picked=WeatherContext.pick(suggestRows,chosenDate);if(picked)temp=picked.temperature;}
      if(temp===null&&chosenDate===outfitContext.date&&outfitContext.temperature!==null)temp=outfitContext.temperature;
      outfitContext=WardrobeModel.context({date:chosenDate,scene:f.elements.scene.value,temperature:temp});
      const anchor=anchorId(),pool=recommendationItems(anchor),r=WardrobeModel.recommend(pool.length?pool:presetItems(),anchor,outfitContext,Store.get().profile.pref);
      board.restore([]);wearing=r.items;ruleReason=r.reason;curOutfitId=null;renderAll();applyTryon();d.close();if(!wearing.length)toast('先添加自己的衣服，或选择一件预设试搭');
    }catch(e){toast(e.message);}};document.body.append(d);d.showModal();
  };
  /* ---------- 模特与上身合成 ---------- */
  function curModel() {
    const s = Store.get();
    return s.models.find(x => x.id === s.curModel) || s.models[0];
  }

  /* 免费画布与真人试穿只共享选中的单品。 */
  function setLoading(on) {
    $('#genLoading').classList.toggle('show',on);
    $('#btnGenerate').disabled=on||!aiCaps.TRYON?.available;$('#btnGenerate').title=aiCaps.TRYON?.reason||'';
    $('#btnGenerate').textContent=on?'处理中…':aiCaps.TRYON?.available?'生成试穿':'试穿服务暂不可用';
    $('#previewKind').textContent=genImage?'AI 试穿效果':'试衣照片';contextLabel();
  }

  function renderStage() {
    const m = curModel();
    const wrap = $("#modelWrap");
    const flat=mode==="flat";$(".stage").classList.toggle("flat",flat);
    $("#showBoard").setAttribute("aria-pressed",flat);$("#showPerson").setAttribute("aria-pressed",!flat);
    $("#boardSpace").hidden=!flat;$("#boardTools").hidden=!flat||!wearing.length;wrap.hidden=flat;$("#previewKind").hidden=flat;
    const items = wearing.map(itemById).filter(Boolean);
    $('#pickPreview').innerHTML = items.slice(0, 3).map(it => itemImg(it)).join('');
    $('#pickCount').textContent = items.length ? '已选 ' + items.length + ' 件' : '';
    board.update(wearing);if(flat){setLoading(generating);return;}
    if (generating) {
      /* 生成中保留旧图或模特底图。 */
      if (genImage) {
        wrap.innerHTML = `<img class="gen" src="${MediaCache.src(genImage)}" alt="试穿效果">`;
      } else {
        const modelSrc = m.dataUrl || defaultModelSrc();
        wrap.innerHTML = `<img class="base" id="modelImg" src="${MediaCache.src(modelSrc)}"
            onerror="this.onerror=null;this.src='assets/ph/model.svg'"
            style="${m.dataUrl ? "border-radius:18px" : ""}" alt="试衣照片">`;
      }
      setLoading(true);
      return;
    }
    if (genImage) {
      /* 生图模型已把鞋子一起生成，直接展示整图，不再前端叠鞋 */
      wrap.innerHTML = `<img class="gen" src="${MediaCache.src(genImage)}" alt="试穿效果">`;
      setLoading(false);
      return;
    }
    const modelSrc = m.dataUrl || defaultModelSrc();
    setLoading(false);
    const base = `<img class="base" id="modelImg"
        src="${MediaCache.src(m.dataUrl || defaultModelSrc())}"
        onerror="this.onerror=null;this.src='assets/ph/model.svg'"
        style="${m.dataUrl ? "border-radius:18px" : ""}" alt="试衣照片">`;
    wrap.innerHTML=base;
  }

  /* ---------- 真实试穿：仅用户主动生成 ----------
     系统衣服/默认模特是图片文件，先转成 dataURL 再发给模型；
     衣服平铺图铺白底转 JPEG（透明 PNG 直接转会发黑）。转换结果缓存。 */
  const srcCache = new Map();
  function srcToDataUrl(src, maxW = 1000) {
    if (!src) return Promise.resolve(null);
    if (src.startsWith("media:")) return MediaCache.data(src);
    if (src.startsWith("data:")) return Promise.resolve(src);
    if (srcCache.has(src)) return srcCache.get(src);
    const p = new Promise(resolve => {
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, maxW / Math.max(img.width, img.height));
        const canvas = document.createElement("canvas");
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        const ctx = canvas.getContext("2d");
        ctx.fillStyle = "#fff";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL("image/jpeg", 0.85));
      };
      img.onerror = () => resolve(null);
      img.src = src;
    });
    srcCache.set(src, p);
    return p;
  }
  async function itemDataUrl(it) {
    if (it.dataUrl) return it.dataUrl;
    return (await srcToDataUrl(`assets/real/${it.id}.png`))
        || (await srcToDataUrl(`assets/real/${it.id}.jpg`));
  }

  let tryonSeq=0;
  function applyTryon() {
    tryonSeq++;
    generating=false;genImage=null;
    renderStage();saveDraft();
  }
  async function doTryon() {
    if(generating)return;
    if(!wearing.length){toast('请先选择衣物');return;}
    if(wearing.length>4||wearing.some(id=>['配饰','包包'].includes(itemById(id)?.cat))){toast('真人试穿限 1～4 件，请先移除包包和配饰。');return;}
    mode='person';$('#stageProgress').textContent='正在准备照片，请留在本页';$('#openTasks').hidden=true;
    const seq=++tryonSeq,epoch=LocalState.epoch,partition=LocalState.key;
    const snapshot={layout:board.positions(),items:structuredClone(wearing.map(itemById).filter(Boolean)),model:structuredClone(curModel()),outfitId:curOutfitId,time:Date.now(),base:defaultModelSrc(),context:structuredClone(outfitContext)};
    const current=()=>epoch===LocalState.epoch&&partition===LocalState.key&&!LocalState.locked;
    generating=true;renderStage();
    try {
      const modelImage=snapshot.model.dataUrl||await srcToDataUrl(snapshot.base,1200);
      const items=await Promise.all(snapshot.items.map(async it=>({id:it.id,category:it.cat,image:await itemDataUrl(it)})));
      if(!current()||seq!==tryonSeq)return;
      const r=await AI.tryon(modelImage,items,{modelId:snapshot.model.id,outfitId:snapshot.outfitId||'',scene:snapshot.context.scene,context:snapshot.context});
      const image=r.image;
      if(!image)throw Error('未生成图片，请重试');
      if(!current())return;
      // Remote records arrive through sync; a deleted result must never be reinserted here.
      if(seq===tryonSeq){genImage=image;toast('试穿效果已保存');}
    }catch(e){if(current()&&!e.handled)toast(e.message||'生成失败，请重试');}
    finally{if(current()&&seq===tryonSeq){generating=false;renderStage();}}
  }
  $('#btnGenerate').onclick=doTryon;
  $('#btnSaveOutfit').onclick=async()=>{const o=await saveOutfitDialog(wearing,curOutfitId,false,outfitContext,board.positions());if(o){curOutfitId=o.id;saveDraft();syncFav();}};

  /* ---------- 模特角标 ---------- */
  function renderModelBadge() {
    const m = curModel();
    $("#modelSwitch").innerHTML = `<span class="model-crop"><img src="${MediaCache.src(m.dataUrl || defaultModelSrc())}" alt="切换试衣照片"></span>`;
  }
  $("#modelSwitch").addEventListener("click", () => AppNav.go("create-model.html"));

  const picker = initClothesPicker(
    () => ({items: [...wearing], outfitId: curOutfitId, anchor: aiAround, mode}),
    (choice, outfit) => {
      const ids = (outfit ? outfit.items : choice.items).filter(id => itemById(id));
      if (!outfit && ids.length === wearing.length && ids.every(id => wearing.includes(id))) return;
      if (outfit) {
        board.restore(outfit.layout);
        outfitContext = WardrobeModel.context(outfit.context || {scene: outfit.scene});
      }
      wearing = ids;
      curOutfitId = outfit ? outfit.id : null;
      aiAround = choice.anchor;
      ruleReason = '';
      applyTryon();
      renderAll();
    }
  );
  window.addEventListener("segments-updated", syncAIBtn);

  /* ---------- AI 搭配 ---------- */
  function hasUploads() { return selectableItems().length > 0; }
  function syncAIBtn() { if(matching)return;$('#btnAI').disabled=matching||!hasUploads()||!aiCaps.RECOMMEND?.available;$('#btnAI').textContent=aiCaps.RECOMMEND?.available?'AI 推荐':'AI 推荐暂不可用';$('#btnAI').title=aiCaps.RECOMMEND?.reason||''; }

  async function aiMatch(around) {
    const btn = $("#btnAI");
    if (btn.disabled) return;            /* 搭配请求进行中，连点不再重复调用付费模型 */
    const seq=tryonSeq,epoch=LocalState.epoch,key=LocalState.key;
    const input=structuredClone(recommendationItems(around));
    if(!input.length){toast("请先选择一件预设试搭，或添加自己的衣物");return;}
    const cats=new Set(input.map(i=>i.cat));if(!cats.has("连体裙")&&!(cats.has("上衣")&&cats.has("下装"))){toast("衣物还不够，先添加上衣和下装，或一件连体裙。");return;}
    matching=true;btn.disabled = true;$('#btnPickClothes').disabled = true;
    btn.innerHTML = uiIcon('sparkles') + ' AI 正在选搭…';
    Track.send("recommend_click", { around: !!around });
    try {
      const r = await AI.recommend(input, around, outfitContext);
      if(seq!==tryonSeq||epoch!==LocalState.epoch||key!==LocalState.key||LocalState.locked)return;
      if (r.items && r.items.length) {
        board.restore([]);ruleReason=r.reason||"";wearing = r.items.filter(id=>input.some(i=>i.id===id)&&itemById(id));
        curOutfitId = null;   /* 旧生成图交给 doTryon 统一管理，失败时留旧图 */
        renderAll();
        await applyTryon();
        toast(r.reason
          ? r.reason
          : (around ? "已选好能和这件衣服搭配的单品" : "已选好一套搭配"));
      } else {
        toast("衣服还不够搭成一套，可以再添加几件。");
      }
    } catch(e) {if(!e.handled)toast(e.message||"推荐失败，请重试");
    } finally {
      matching=false;$('#btnPickClothes').disabled = false;syncAIBtn();
    }
  }

  $("#btnAI").addEventListener("click", () => {
    if (!hasUploads()) {
      toast("没有可搭配的衣物，请先添加");
      return;
    }
    if(!recommendationItems(anchorId()).length&&presetItems().length){if(!confirm('还没有自己的衣服。要用预设单品体验免费选搭吗？'))return;const choice=WardrobeModel.recommend(presetItems(),null,outfitContext,Store.get().profile.pref);wearing=choice.items;curOutfitId=null;ruleReason=choice.reason;renderAll();applyTryon();return;}
    aiMatch(anchorId());
  });




  /* ---------- 收藏 ---------- */
  function syncFav() {
    const active = !!curOutfitId && Store.get().favorites.includes(curOutfitId);
    $("#btnFav").setAttribute("aria-pressed", active);
    $("#btnFav").setAttribute("aria-label", active ? "取消收藏" : "收藏搭配");
  }
  $('#btnFav').onclick=async()=>{
    if(curOutfitId&&outfitById(curOutfitId)){toggleFavorite(curOutfitId);syncFav();}
    else{const o=await saveOutfitDialog(wearing,null,true,outfitContext,board.positions());if(o){curOutfitId=o.id;saveDraft();syncFav();}}
  };

  const selectionFingerprint=async()=>{const snapshot=[wearing.map(id=>{const i=itemById(id),photo=i?.dataUrl||'assets/real/'+id+'.png';return [id,i?.cat,photo,i?.originalImage||photo,i?.cutoutImage||null];}),curModel()?.id,curModel()?.dataUrl||defaultModelSrc()];return Entities.json((await MediaCache.encode(snapshot)).value);};
  let displayedSelection=selectionFingerprint();
  function renderAll() {
    displayedSelection=selectionFingerprint();
    renderStage(); picker.refresh(); renderModelBadge(); syncFav(); syncAIBtn();
  }
  let selectionSync=0;
  window.addEventListener('data-synced',async()=>{const seq=++selectionSync,key=LocalState.key,epoch=LocalState.epoch,previous=displayedSelection;
    wearing=wearing.filter(id=>itemById(id));if(aiAround&&!itemById(aiAround))aiAround=null;
    try{const [before,after]=await Promise.all([previous,selectionFingerprint()]);if(seq!==selectionSync||previous!==displayedSelection||key!==LocalState.key||epoch!==LocalState.epoch)return;
      if(before!==after)applyTryon();renderAll();
    }catch{if(key===LocalState.key&&epoch===LocalState.epoch){applyTryon();renderAll();}}
  });
  function applyWeatherToOutfit(memo){
    if(!memo?.rows)return;
    const picked=WeatherContext.pick(memo.rows,outfitContext.date);
    if(!picked||outfitContext.temperature===picked.temperature)return;
    outfitContext=WardrobeModel.context({...outfitContext,temperature:picked.temperature});
    saveDraft();contextLabel();
  }
  function startWeather(){
    if(!Store.get().account?.token)return;
    const peek=WeatherContext.peek();
    if(peek){applyWeatherToOutfit(peek);return;}
    WeatherContext.load().then(applyWeatherToOutfit).catch(()=>{});
  }
  renderAll();
  applyTryon();
  startWeather();

  /* Restore the current local partition without starting another AI operation. */
  window.KEEP_BFCACHE = true;
  window.addEventListener("pageshow", async e => {
    if (!e.persisted) return;
    const prev = Store.get().curModel, previousKey=LocalState.key;
    try { if(!await LocalState.load()) return; }
    catch { location.reload(); return; }
    if(previousKey!==LocalState.key) {genImage=null;location.reload();return;}
    if (Store.get().curModel !== prev) genImage = null;
    renderAll();
    applyTryon();
  });
