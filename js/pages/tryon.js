
  renderStatusbar();

  const qs = new URLSearchParams(location.search);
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
  let ruleReason='',mode='flat',matching=false;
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
  $('#btnSuggest').onclick=()=>{
    const d=document.createElement('dialog');d.className='product-dialog';
    d.innerHTML='<form><h2>选一套</h2><label>日期<input type="date" name="date" required></label><label>场景<select name="scene">'+WardrobeModel.scenes.map(x=>'<option>'+x+'</option>').join('')+'</select></label><label>温度（°C，手动设置）<input type="number" name="temperature" min="-50" max="60" placeholder="可选"></label><div class="product-actions"><button type="button" class="btn btn-ghost" data-close>取消</button><button class="btn btn-primary">按条件选搭</button></div></form>';
    const f=d.querySelector('form');f.elements.date.value=outfitContext.date||WardrobeModel.tomorrow();f.elements.scene.value=outfitContext.scene;f.elements.temperature.value=outfitContext.temperature??'';
    d.querySelector('[data-close]').onclick=()=>d.close();d.onclose=()=>d.remove();
    f.onsubmit=e=>{e.preventDefault();try{outfitContext=WardrobeModel.context({date:f.elements.date.value,scene:f.elements.scene.value,temperature:f.elements.temperature.value===''?null:Number(f.elements.temperature.value)});
      const anchor=anchorId(),pool=recommendationItems(anchor),r=WardrobeModel.recommend(pool.length?pool:presetItems(),anchor,outfitContext,Store.get().profile.pref);
      board.restore([]);wearing=r.items;ruleReason=r.reason;curOutfitId=null;renderAll();applyTryon();d.close();if(!wearing.length)toast('先添加自己的衣服，或选择一件预设试搭');
    }catch(e){toast(e.message);}};document.body.append(d);d.showModal();
  };
  /* ---------- 模特与上身合成 ---------- */
  function curModel() {
    const s = Store.get();
    return s.models.find(x => x.id === s.curModel) || s.models[0];
  }

  /* 舞台底色自动取当前展示图片的边缘颜色，让照片与背景无缝衔接（占满上半屏） */
  let stageCols = null;
  function syncStageBg(src) {
    const im = new Image();
    im.onload = () => {
      try {
        const c = document.createElement("canvas");
        c.width = im.width; c.height = im.height;
        const x = c.getContext("2d");
        x.drawImage(im, 0, 0);
        const col = (X, Y) => { const d = x.getImageData(X, Y, 1, 1).data; return `rgb(${d[0]},${d[1]},${d[2]})`; };
        stageCols = [col(3, 3), col(3, im.height - 4)];
        $(".stage").style.background = `linear-gradient(180deg, ${stageCols[0]} 0%, ${stageCols[1]} 100%)`;
        /* 页面外围与手机状态栏也跟着照片同色，整页无缝 */
        $(".app").style.background = stageCols[0];
        document.body.style.background = stageCols[0];
        const tm = document.querySelector('meta[name="theme-color"]');
        if (tm) tm.content = stageCols[0];
      } catch {}
    };
    MediaCache.url(src).then(url=>im.src=url).catch(()=>{});
  }

  /* 免费画布与真人试穿只共享选中的单品。 */
  function setLoading(on) {
    $('#genLoading').classList.toggle('show',on);
    $('#btnGenerate').disabled=on||(!AppAPI.demo&&!aiCaps.TRYON?.available);$('#btnGenerate').title=aiCaps.TRYON?.reason||'';
    $('#btnGenerate').textContent=on?'处理中…':AppAPI.demo?'保存拼图':aiCaps.TRYON?.available?'生成试穿':'试穿服务暂不可用';
    $('#previewKind').textContent=genImage?'AI 试穿效果':'试衣照片';contextLabel();
  }

  function renderStage() {
    const m = curModel();
    const wrap = $("#modelWrap");
    const flat=mode==="flat";$(".stage").classList.toggle("flat",flat);
    $("#showBoard").setAttribute("aria-pressed",flat);$("#showPerson").setAttribute("aria-pressed",!flat);
    $("#boardSpace").hidden=!flat;$("#boardTools").hidden=!flat||!wearing.length;wrap.hidden=flat;$("#previewKind").hidden=flat;
    board.update(wearing);if(flat){setLoading(generating);return;}
    if (generating) {
      /* 生成等待中：整页遮罩盖住模特与抽屉；台上保留旧生成图（没有则模特底图），失败时旧图不丢 */
      if (genImage) {
        wrap.innerHTML = `<img class="gen" src="${MediaCache.src(genImage)}" alt="试穿效果">`;
        syncStageBg(genImage);
      } else {
        const modelSrc = m.dataUrl || defaultModelSrc();
        syncStageBg(modelSrc);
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
      syncStageBg(genImage);
      setLoading(false);
      return;
    }
    const modelSrc = m.dataUrl || defaultModelSrc();
    syncStageBg(modelSrc);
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
    if(!AppAPI.demo&&(wearing.length>4||wearing.some(id=>['配饰','包包'].includes(itemById(id)?.cat)))){toast('真人试穿限 1～4 件，请先移除包包和配饰。');return;}
    if(!AppAPI.demo)mode='person';else mode='flat';$('#stageProgress').textContent='正在准备照片，请留在本页';$('#openTasks').hidden=true;
    const seq=++tryonSeq,epoch=LocalState.epoch,partition=LocalState.key;
    const snapshot={layout:board.positions(),items:structuredClone(wearing.map(itemById).filter(Boolean)),model:structuredClone(curModel()),outfitId:curOutfitId,time:Date.now(),base:defaultModelSrc(),context:structuredClone(outfitContext)};
    const current=()=>epoch===LocalState.epoch&&partition===LocalState.key&&!LocalState.locked;
    generating=true;renderStage();
    try {
      let image=null,mock=false;
      if(!image){
        const modelImage=snapshot.model.dataUrl||await srcToDataUrl(snapshot.base,1200);
        const items=await Promise.all(snapshot.items.map(async it=>({id:it.id,category:it.cat,image:await itemDataUrl(it)})));
        if(!current()||seq!==tryonSeq)return;
        const r=await AI.tryon(modelImage,items,{modelId:snapshot.model.id,outfitId:snapshot.outfitId||'',scene:snapshot.context.scene,context:snapshot.context});image=r.image;mock=!!r.mock;
        if(!image&&!mock)throw Error('未生成图片，请重试');
      }
      if(!current())return;
      await LocalState.prepare(async()=>{
        if(mock&&AppAPI.demo)image=await board.snapshot(snapshot.items,snapshot.layout);
        if(!current())return;
        if(AppAPI.demo){const id='h_'+crypto.randomUUID();Store.set({history:[{id,outfitId:snapshot.outfitId,modelId:snapshot.model.id,items:snapshot.items.map(i=>i.id),time:snapshot.time,scene:snapshot.context.scene,image,kind:'collage'},...Store.get().history].slice(0,1000)});await LocalState.flush();}
        // Remote records arrive through sync; a deleted result must never be reinserted here.
      });
      if(!current())return;
      if(seq===tryonSeq){genImage=mock?null:image;toast(mock?'演示拼贴已保存':'试穿效果已保存');}
    }catch(e){if(current()&&!e.handled)toast(e.message||'生成失败，请重试');}
    finally{if(current()&&seq===tryonSeq){generating=false;renderStage();}}
  }
  $('#btnGenerate').onclick=doTryon;
  $('#btnSaveOutfit').onclick=async()=>{const o=await saveOutfitDialog(wearing,curOutfitId,false,outfitContext,board.positions());if(o){curOutfitId=o.id;saveDraft();syncFav();renderOutfitGrid();}};

  /* ---------- 模特角标 ---------- */
  function renderModelBadge() {
    const m = curModel();
    $("#modelSwitch").innerHTML = `<span class="model-crop"><img src="${MediaCache.src(m.dataUrl || defaultModelSrc())}" alt="切换试衣照片"></span>`;
  }
  $("#modelSwitch").addEventListener("click", () => AppNav.go("create-model.html"));

  /* ---------- 穿搭 tab（场景筛选；被删衣服的搭配不再展示） ---------- */
  let dScene = "全部";
  function renderSceneChipsD() {
    const scenes = ["全部", "通勤", "约会", "旅行", "日常"];
    $("#sceneChipsD").innerHTML = scenes.map(c =>
      `<button class="dchip ${c === dScene ? "on" : ""}" data-c="${c}">${c}</button>`).join("");
    $$("#sceneChipsD .dchip").forEach(c => c.addEventListener("click", () => {
      dScene = c.dataset.c; renderSceneChipsD(); renderOutfitGrid();
    }));
  }
  function renderOutfitGrid() {
    $("#outfitGrid").innerHTML =
      `<div class="dcell add" data-add role="button" tabindex="0" aria-label="上传衣服">${uiIcon('plus')}</div>` +
      Store.get().customOutfits.filter(o => dScene === "全部" || o.scene === dScene).map(o => `
        <div class="dcell ${o.id === curOutfitId ? "on" : ""}" data-o="${o.id}">
          <div class="combo">${o.items.slice(0, 4).map(id => itemImg(itemById(id))).join("")}</div>
        </div>`).join("");
    $$("[data-o]").forEach(c => c.addEventListener("click", () => {
      const o = outfitById(c.dataset.o);
      wearing = o.items.filter(id=>itemById(id)); curOutfitId = o.id; board.restore(o.layout);outfitContext=WardrobeModel.context(o.context||{scene:o.scene});ruleReason=""; /* 旧生成图交给 doTryon 统一管理，失败时留旧图 */
      renderAll(); applyTryon();
      savedToast(`已打开搭配「${o.name}」`);
    }));
    bindAdd();
  }

  /* ---------- 我的衣服 tab ---------- */
  let cFilter = "全部";
  function renderCatChips() {
    $("#catChips").innerHTML = CATS.map(c =>
      `<button class="dchip ${c === cFilter ? "on" : ""}" data-c="${c}">${c}</button>`).join("");
    $$("#catChips .dchip").forEach(c => c.addEventListener("click", () => {
      cFilter = c.dataset.c; renderCatChips(); renderMineGrid();
    }));
  }
  function renderMineGrid() {
    const list = selectableItems().filter(i => cFilter === "全部" || i.cat === cFilter);
    /* 后台拆分任务进度卡：跨页面由轮询快照驱动（segCardList/segCardInner 在 app.js，衣橱页同款） */
    const localCard = localScan
      ? `<div class="dcell scan"><div class="split-prog"><span class="spname">AI 识别中…</span><div class="spbar"><i style="width:30%"></i></div></div></div>`
      : "";
    const splitCards = segCardList().map(c => `<div class="dcell scan">${segCardInner(c)}</div>`).join("");
    $("#mineGrid").innerHTML =
      `<div class="dcell add" data-add role="button" tabindex="0" aria-label="上传衣服">${uiIcon('plus')}</div>` + localCard + splitCards +
      list.map(it => `
        <div class="dcell ${wearing.includes(it.id) ? "on" : ""}" data-i="${it.id}">
          ${it.dataUrl ? `<img src="${MediaCache.src(it.dataUrl)}">` : itemImg(it)}${isPresetItem(it.id)?'<span class="preset-badge">预设</span>':it.ownership==='wishlist'?'<span class="preset-badge">想买</span>':''}
        </div>`).join("");
    $$("[data-i]").forEach(c => c.addEventListener("click", () => wearItem(c.dataset.i)));
    bindSegRetry();
    bindAdd();
  }

  /* + 号：打开系统相册选图 → 提交后台拆分任务 → 进度卡逐件点亮入橱（与衣橱页同一套机制） */
  let uploading = false;   /* 提交进行中锁住 + 号，连点不再重复起付费任务 */
  let localScan = false;   /* 离线回退的即时识别态 */

  function bindAdd() {
    $$("[data-add]").forEach(c => c.onclick = () => {
      if (uploading) { toast("正在提交上一张，稍等一下再传"); return; }
      AppNav.go("add-clothes.html");
    });
  }

  /* 后台任务状态推进/完成入橱后：本页在则实时刷新抽屉 */
  window.addEventListener("segments-updated", () => { renderMineGrid(); syncAIBtn(); });

  /* 穿上单品：同分类替换，连体裙与上/下装互斥 */
  function wearItem(id) {
    const it = itemById(id);
    if(!it){renderMineGrid();toast('这件衣物已移除');return;}
    const same = wearing.find(w => itemById(w)?.cat === it.cat);
    const takenOff = same === id;                       /* 点已穿的同一件 = 脱下 */
    if (takenOff) { wearing = wearing.filter(w => w !== id); }
    else if (same) { wearing = wearing.map(w => (w === same ? id : w)); }
    else {
      if (it.cat === "连体裙") wearing = wearing.filter(w => !["上衣", "下装"].includes(itemById(w)?.cat));
      if (["上衣", "下装"].includes(it.cat)) wearing = wearing.filter(w => itemById(w)?.cat !== "连体裙");
      wearing = [...wearing, id];
    }
    if(!takenOff&&it.ownership==='wishlist')wearing=wearing.filter(w=>w===id||itemById(w)?.ownership!=='wishlist');
    ruleReason="";aiAround = takenOff ? null : id;
    curOutfitId = null;                                 /* 旧生成图交给 doTryon 统一管理，失败时留旧图 */
    renderAll(); applyTryon();
    savedToast(takenOff ? `已取消选择「${it.name}」` : `已选中「${it.name}」`);
  }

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
    matching=true;btn.disabled = true;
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
      matching=false;syncAIBtn();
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
    $("#btnFav").style.color = curOutfitId && Store.get().favorites.includes(curOutfitId) ? "#101012" : "#c9c9c6";
  }
  $('#btnFav').onclick=async()=>{
    if(curOutfitId&&outfitById(curOutfitId)){toggleFavorite(curOutfitId);syncFav();}
    else{const o=await saveOutfitDialog(wearing,null,true,outfitContext,board.positions());if(o){curOutfitId=o.id;saveDraft();syncFav();renderOutfitGrid();}}
  };

  /* ---------- tab 切换 ---------- */
  $$(".dtabs button").forEach(b => b.addEventListener("click", () => {
    $$(".dtabs button").forEach(x => x.classList.remove("on"));
    b.classList.add("on");
    const t = b.dataset.t;
    $("#paneMine").classList.toggle("hidden", t !== "mine");
    $("#paneMine").style.display = t === "mine" ? "flex" : "none";
    $("#paneOutfit").classList.toggle("hidden", t !== "outfit");
    $("#paneOutfit").style.display = t === "outfit" ? "flex" : "none";
  }));

  /* ---------- 抽屉把手拖拽：按住横线上拉看更多衣服，下拉回到默认高度为极限 ---------- */
  const stageEl = $(".stage");
  const grabEl = $(".drawer .grab");
  const stageMax = () => Math.round(window.innerHeight * (window.innerHeight<=700 ? 0.64 : 0.66));  /* 默认高度 = CSS 的 56dvh */
  new ResizeObserver(()=>stageEl.style.setProperty('--controls-height',$('.tryon-controls').getBoundingClientRect().height+'px')).observe($('.tryon-controls'));
  new ResizeObserver(()=>stageEl.classList.toggle("folded",stageEl.clientHeight<$(".tryon-controls").offsetHeight+255)).observe(stageEl);
  const stageMin = () => Math.max(Math.round(window.innerHeight * 0.24),$('.tryon-controls').getBoundingClientRect().height+130);  /* 拉满时模特区收到 24dvh */
  let gDrag = null;
  grabEl.addEventListener("pointerdown", e => {
    gDrag = { y: e.clientY, h: stageEl.getBoundingClientRect().height };
    stageEl.classList.remove("snap");
    grabEl.setPointerCapture(e.pointerId);
    e.preventDefault();
  });
  grabEl.addEventListener("pointermove", e => {
    if (!gDrag) return;
    const h = Math.min(stageMax(), Math.max(stageMin(), gDrag.h + (e.clientY - gDrag.y)));
    stageEl.style.height = h + "px";
  });
  const gEnd = () => {
    if (!gDrag) return;
    gDrag = null;
    /* 松手吸附到更近的一端 */
    const h = stageEl.getBoundingClientRect().height;
    const to = (h - stageMin() < stageMax() - h) ? stageMin() : stageMax();
    stageEl.classList.add("snap");
    stageEl.style.height = to + "px";
  };
  grabEl.addEventListener("pointerup", gEnd);
  grabEl.addEventListener("pointercancel", gEnd);

  const selectionFingerprint=async()=>{const snapshot=[wearing.map(id=>{const i=itemById(id),photo=i?.dataUrl||'assets/real/'+id+'.png';return [id,i?.cat,photo,i?.originalImage||photo,i?.cutoutImage||null];}),curModel()?.id,curModel()?.dataUrl||defaultModelSrc()];return Entities.json((await MediaCache.encode(snapshot)).value);};
  let displayedSelection=selectionFingerprint();
  function renderAll() {
    displayedSelection=selectionFingerprint();
    renderStage(); renderOutfitGrid(); renderMineGrid(); renderModelBadge(); syncFav(); syncAIBtn();
  }
  let selectionSync=0;
  window.addEventListener('data-synced',async()=>{const seq=++selectionSync,key=LocalState.key,epoch=LocalState.epoch,previous=displayedSelection;
    wearing=wearing.filter(id=>itemById(id));if(aiAround&&!itemById(aiAround))aiAround=null;
    try{const [before,after]=await Promise.all([previous,selectionFingerprint()]);if(seq!==selectionSync||previous!==displayedSelection||key!==LocalState.key||epoch!==LocalState.epoch)return;
      if(before!==after)applyTryon();renderAll();
    }catch{if(key===LocalState.key&&epoch===LocalState.epoch){applyTryon();renderAll();}}
  });
  renderCatChips(); renderSceneChipsD(); renderAll();
  applyTryon();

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
