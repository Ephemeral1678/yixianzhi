/* AI only starts after an explicit user action. Existing tasks are queried without replay. */

const AI = {
  guard(){const key=LocalState.key,epoch=LocalState.epoch;return ()=>{if(key!==LocalState.key||epoch!==LocalState.epoch||LocalState.locked)throw Error('账号已切换或资料正在保存');};},
  async submit(path,body){if(LocalState.locked)throw Error('资料正在保存，请稍后重试');const actionId=body.actionId||crypto.randomUUID(),key=LocalState.key,epoch=LocalState.epoch;
    Store.set({pendingAIActions:[...(Store.get().pendingAIActions||[]).slice(-99),{actionId,path,at:Date.now()}]});await LocalState.flush();if(key!==LocalState.key||epoch!==LocalState.epoch)throw Error('账号已切换');
    const result=await this._post(path,{...body,actionId});if(key!==LocalState.key||epoch!==LocalState.epoch||LocalState.locked)throw Error('账号已切换，原任务可在原账号中查看');Store.set({pendingAIActions:(Store.get().pendingAIActions||[]).filter(a=>a.actionId!==actionId)});await LocalState.flush();if(key!==LocalState.key||epoch!==LocalState.epoch||LocalState.locked)throw Error('账号已切换');return result;
  },
  async operation(kind,input){
    const key=LocalState.key,epoch=LocalState.epoch,current=()=>key===LocalState.key&&epoch===LocalState.epoch&&!LocalState.locked;await this.requireCapability(kind);if(!current())throw Error('账号已切换');await Consent.ensure();if(!current())throw Error('账号已切换');
    const encoded=await MediaCache.upload(input,current,{force:true});if(!current())throw Error('资料已切换');let op;
    try{op=await this.submit('/api/ai/operations',{kind,input:encoded});}
    catch(e){if(!current())throw Error('账号已切换');if(e.code!=='AI_RETRY_REQUIRED'||!confirm(['TRYON','RECOMMEND'].includes(kind)?'上次任务结果未确认。重试可能再次消耗额度，是否继续？':'重新处理会再次调用 AI，不扣会员次数。继续吗？'))throw e;op=await this.submit('/api/ai/operations',{kind,input:encoded,retry:true});}
    if(!current())throw Error('账号已切换');const id=op.operationId;if(kind==='TRYON')window.dispatchEvent(new CustomEvent('tryon-accepted',{detail:id}));Store.set({pendingOperations:[...new Set([...(Store.get().pendingOperations||[]),id])]});await LocalState.flush();
    for(let i=0;i<240;i++){
      if(!current())throw Error('任务已提交，可在试穿记录中查看');
      if(kind==='TRYON'&&op.stage)window.dispatchEvent(new CustomEvent('tryon-stage',{detail:op.stage}));
      if(op.status==='done'){if(op.deleted)throw Error('此结果已删除');await CloudSync.run({pull:true});if(!current())throw Error('账号已切换');return op;}
      if(['failed','unknown'].includes(op.status))throw Error(op.error||'任务未完成，请查看记录后决定是否重试');
      await new Promise(r=>setTimeout(r,1500));const r=await AppAPI.request('/api/ai/operations/'+encodeURIComponent(id));op=await r.json();if(!r.ok)throw Error(op.error||'任务查询失败');
    }throw Error('任务仍在处理，可稍后在试穿记录查看');
  },
  async capabilities(){
    try{const r=await AppAPI.request('/api/ai/capabilities');if(!r.ok)throw Error();return (await r.json()).capabilities;}catch{return Object.fromEntries(['TRYON','CUTOUT','INSPECT','RECOMMEND'].map(k=>[k,{available:false,reason:'AI 服务暂时无法连接'}]));}},
  async requireCapability(kind){const guard=this.guard(),cap=(await this.capabilities())[kind];guard();if(!cap?.available)throw Error(kind==='TRYON'?'试穿服务暂不可用':cap?.reason||'此 AI 功能暂不可用');},
  async inspect(image,purpose,target){const r=await this.operation('INSPECT',{image,purpose,target});if(r.inspection!=='passed'){const who=purpose==='person'?'试衣照片':('「'+target+'」衣物照片');const msg=r.inspection==='needs_selection'?who+'检查未通过：照片中有多件衣物或多个人物，请换一张只拍一件衣服或一个人的照片。':who+'检查未通过：'+(r.reason||'请换一张清晰完整的照片。');throw Error(msg);}return r.operationId;},
  async cutout(item){const guard=this.guard();await this.requireCapability('CUTOUT');guard();if(!confirm('先检查照片，再去背景。这两步会调用 AI，不扣会员次数。继续？'))throw Object.assign(Error('已取消'),{handled:true});
    const key=LocalState.key,epoch=LocalState.epoch;await CloudSync.run();if(key!==LocalState.key||epoch!==LocalState.epoch||LocalState.locked)throw Error('账号已切换');
    const input={image:item.originalImage||item.dataUrl,purpose:'garment',target:item.cat,itemId:item.id};input.inspectionId=await this.inspect(input.image,'garment',item.cat);if(key!==LocalState.key||epoch!==LocalState.epoch||LocalState.locked)throw Error('账号已切换');return this.operation('CUTOUT',input);},
  _online: null,   // 后端是否在线（null=未探测）

  async _post(path, body, timeout = 30000) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeout);
    try {
      /* 生成类接口服务端要求登录：带上登录发的 token */
      const token = (Store.get().account || {}).token || "";
      /* 会话号 + 当前页：让后端权威事件（生成成功/失败、配额拦截）能关联到会话/来源页 */
      const sid = (typeof Track !== "undefined" && Track.sid) ? Track.sid() : "";
      const resp = await AppAPI.request(path, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          ...(sid ? { "X-Sid": sid } : {}),
          "X-Page": location.pathname.split("/").pop() || "",
        },
        body: JSON.stringify(body),
        signal: ctrl.signal,
      });
      if (!resp.ok) {
        const data = await resp.json().catch(() => ({}));
        const err = new Error(data.error || ("HTTP " + resp.status));
        /* 未登录(401)/额度用完(429)：这里统一 toast 并标记 handled，
           页面 catch 里请判 e.handled 再决定要不要再报通用失败提示（防覆盖） */
        if (resp.status === 401 || resp.status === 429) {
          toast(data.error || "请先登录后使用 AI 功能");
          err.handled = true;
        }
        err.status=resp.status;err.code=data.code;throw err;
      }
      return await resp.json();
    } finally {
      clearTimeout(timer);
    }
  },

  /* ---------- ⓪ 上传照片质检（创建模特前） ---------- */
  async validatePhoto(image) {
    return await this.operation("VALIDATE", {image});
  },

  /* ---------- ① 衣物识别/平铺图/标签 ---------- */
  async segment(image) {
    try {
      return await this._post("/api/segment", { image }, 240000);
    } catch (e) {
      console.warn("segment 请求失败", e);
      throw e;
    }
  },

  /* ---------- ①b 拆分（后台化 · 逐件粒度）：提交任务 ----------
     识别与逐件生成都在服务器跑（并发上限2），
     app.js 的全局轮询取回逐件状态驱动进度卡、完成落库，用户可离开页面。 */
  async segmentStart(image, requestId = crypto.randomUUID()) {
    const key=LocalState.key,epoch=LocalState.epoch,current=()=>key===LocalState.key&&epoch===LocalState.epoch&&!LocalState.locked;await Consent.ensure();if(!current())throw Error('账号已切换');const encoded=await MediaCache.upload({image},current,{force:true});if(!current())throw Error('账号已切换');try{return await this.submit('/api/segment/start',{...encoded,requestId});}catch(e){if(e.code!=='AI_RETRY_REQUIRED'||!confirm('上次整理未完成。重新提交可能消耗额度，继续吗？'))throw e;return this.submit('/api/segment/start',{...encoded,requestId,retry:true});}
  },

  /* 拆分单件重试：把任务里 fail 的一件重新排队，进度由轮询接管 */
  async segmentRetry(jobId, index) {
    const guard=this.guard();await Consent.ensure();guard();if(!confirm('重试可能再次消耗额度，继续吗？'))throw Object.assign(Error('已取消'),{handled:true});return await this.submit('/api/segment/retry',{jobId,index});
  },

  /* ---------- ② 虚拟试穿 ----------
     返回 { image }；结果记录由服务端同步带回 */
  async tryon(modelImage, items, meta={}) {
    const entryGuard=this.guard();
    try {
      await this.requireCapability('TRYON');entryGuard();
      if(typeof Membership!=='undefined'){await Membership.preflight('TRYON');entryGuard();}
      if(!confirm('照片检查不扣次数，生成试穿图成功扣 1 次，复用已有结果不扣次数。继续？'))throw Object.assign(Error('已取消'),{handled:true});
      return await this.operation("TRYON", {modelImage,items,...meta,workflow:"checked-v1"}).finally(()=>{if(typeof Membership!=="undefined")Membership.refresh();});
    } catch (e) {
      console.warn("tryon 请求失败", e);
      throw e;
    }
  },

  /* ---------- ③ 搭配推荐 ---------- */
  async recommend(wardrobe, around = null, context = {}) {
    if(!wardrobe.length)throw Error('请先添加衣物');
    const guard=this.guard();if(typeof Membership!=='undefined')await Membership.preflight('RECOMMEND');guard();if(!confirm('AI 将根据衣物标签和选搭条件推荐一套，成功扣 1 次。继续？'))throw Object.assign(Error('已取消'),{handled:true});
    // Send a bounded shortlist, never wardrobe photos, to the text model.
    if(wardrobe.length>42){
      const ranked=WardrobeModel.choices(wardrobe,around,context).flatMap(v=>v.items);
      const shortlist=new Set([around,...ranked].filter(Boolean));
      for(const cat of WardrobeModel.categories){
        const candidates=wardrobe.filter(i=>i.cat===cat).sort((a,b)=>Number(b.scene===context.scene)-Number(a.scene===context.scene));
        for(const item of candidates.slice(0,5))if(shortlist.size<42)shortlist.add(item.id);
      }
      wardrobe=wardrobe.filter(i=>shortlist.has(i.id));
    }
    const payload = {
      wardrobe: wardrobe.map(i => ({
        id: i.id, category: i.cat, custom: !!i.dataUrl,
        name: i.name || "", labels: {...i.labels,scene:i.scene||'',warmth:i.warmth||'',color:i.color||''},
        gender: i.gender || null,
      })),
      around, context:WardrobeModel.context(context),
    };
    const r = await this.operation("RECOMMEND", payload).finally(()=>{if(typeof Membership!=="undefined")Membership.refresh();});
    return r && Array.isArray(r.items) ? r : { items: [] };
  },
};
