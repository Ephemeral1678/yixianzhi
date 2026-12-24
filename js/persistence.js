/* A snapshot is saved together with its revision/dirty flags in one IDB transaction. */
const LocalState = window.LocalState = {
  db:null, record:null, key:'', queue:Promise.resolve(), error:null, locked:false, epoch:0,
  fresh() { return {state:{},revision:0,dirty:false,seq:0,conflict:false,lastSync:null}; },
  async open() {
    this.db=await new Promise((resolve,reject)=>{const r=indexedDB.open('yixianzhi',2);r.onupgradeneeded=()=>{for(const name of ['snapshots','media'])if(!r.result.objectStoreNames.contains(name))r.result.createObjectStore(name);};r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
    await this.load();
    // Import only an unambiguously owned, same-origin legacy snapshot. Keep the source.
    const old=localStorage.getItem('aiwd-state');
    if(old && !Object.keys(this.record.state).length && !this.record.migrated) {
      try {const legacy=JSON.parse(old),email=legacy.account?.email||'';
        if(email && email===(localStorage.getItem('yxz-active-account')||'')) {this.record.state=legacy;this.record.dirty=true;this.record.migrated=true;await this.persist();}
      } catch(e) {console.warn('旧资料保留，等待手动导入');}
    }
  },
  async read(key) { return new Promise((resolve,reject)=>{const r=this.db.transaction('snapshots').objectStore('snapshots').get(key);r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);}); },
  async load() {
    await this.drain();
    this.locked=true;
    const epoch=++this.epoch;
    if(typeof CloudSync!=='undefined') CloudSync.reset();
    const partition=()=>AppAPI.scope+'|'+(localStorage.getItem('yxz-active-account')||'guest');
    const key=partition();
    await this.flush();
    const record=await this.read(key)||this.fresh();
    if(epoch!==this.epoch) return false;
    if(key!==partition()) return this.load();
    // Publish the partition and its snapshot together, after invalidating old requests.
    this.key=key;this.record=record;
    MediaCache.reset();
    if(typeof Store!=='undefined') Store._cache=null;
    this.locked=false;return true;
  },
  async write(key,value) {
    const encoded=await MediaCache.encode(value);
    return new Promise((resolve,reject)=>{const tx=this.db.transaction(['snapshots','media'],'readwrite');for(const [id,b]of encoded.blobs)tx.objectStore('media').put(b,key+'|'+id);tx.objectStore('snapshots').put(encoded.value,key);tx.oncomplete=()=>resolve();tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error||new Error('存储事务中断'));});
  },
  persist() {
    const key=this.key,copy=structuredClone(this.record);
    this.queue=this.queue.catch(()=>{}).then(()=>this.write(key,copy)).then(()=>{this.error=null;},e=>{this.error=e;throw e;});
    this.queue.catch(()=>{}); return this.queue;
  },
  set(state) {
    if(this.locked) return false;
    this.record.state=state;this.record.dirty=true;this.record.seq++;this.persist();
    if(typeof CloudSync!=='undefined') CloudSync.schedule(); return true;
  },
  preparations:new Set(),
  prepare(fn) {const p=Promise.resolve().then(fn);this.preparations.add(p);p.finally(()=>this.preparations.delete(p)).catch(()=>{});return p;},
  async drain() {while(this.preparations.size)await Promise.all([...this.preparations]);},
  async flush() { await this.queue; if(this.error) throw this.error; },
  async backup(label='backup') { await this.write(this.key+'|'+label+'|'+Date.now(),structuredClone(this.record)); },
  async activate(email,token,generation) {
    await this.drain();await this.flush();localStorage.setItem('yxz-active-account',email);
    if(!await this.load()) throw new Error('会话已切换，请重新登录');
    if(generation&&this.record.generation&&generation!==this.record.generation){await this.backup('previous-account');this.record=this.fresh();}
    if(generation)this.record.generation=generation;
    this.record.state.account={...(this.record.state.account||{}),email,token};await this.persist();
    Store._cache=null;
  },
  async erase(){await this.drain();await this.flush();this.locked=true;this.epoch++;CloudSync.reset();const key=this.key;localStorage.removeItem('yxz-pay:'+key);localStorage.removeItem('yxz-checkout:'+key);
    await new Promise((ok,no)=>{const tx=this.db.transaction(['snapshots','media'],'readwrite');for(const name of ['snapshots','media']){const r=tx.objectStore(name).openCursor();r.onsuccess=()=>{const c=r.result;if(c){if(c.key===key||String(c.key).startsWith(key+'|'))c.delete();c.continue();}};}tx.oncomplete=ok;tx.onerror=()=>no(tx.error);});
    MediaCache.reset();localStorage.removeItem('yxz-active-account');try{sessionStorage.removeItem('yxz-nav-stack');}catch{}location.replace('login.html');
  },
  async logout() {
    await this.drain();await this.flush();
    if(this.record.state.account?.token){const r=await AppAPI.request('/api/auth/logout',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});if(!r.ok&&r.status!==401)throw Error('退出失败，请重试');}
    this.epoch++;CloudSync.reset();
    if(this.record.state.account) this.record.state.account.token='';await this.persist();
    localStorage.removeItem('yxz-active-account');await AppNav.go('login.html',true);
  }
};
const AppNav = {
  navigating:false,
  /* 顶层层级：底部 tab 主页面与登录/引导页，不保留返回栈 */
  TOP:new Set(['home.html','wardrobe.html','history.html','profile.html','login.html','onboarding.html']),
  /* 直接打开或栈为空时的返回落点 */
  FALLBACK:{'account.html':'settings.html','add-clothes.html':'home.html','create-model.html':'profile.html','outfit-detail.html':'home.html','settings.html':'profile.html','tryon.html':'home.html','membership.html':'profile.html','help.html':'home.html'},
  STACK_KEY:'yxz-nav-stack',
  _exitAt:0,
  _toastTimer:null,
  _rel(url){const u=new URL(url,location.href);return (u.pathname.split('/').pop()||'home.html')+u.search;},
  _file(url){return String(url).split(/[?#]/)[0];},
  _current(){return this._rel(location.href);},
  _read(){try{const v=JSON.parse(sessionStorage.getItem(this.STACK_KEY)||'[]');return Array.isArray(v)?v.filter(x=>typeof x==='string'):[];}catch{return[];}},
  _write(stack){try{sessionStorage.setItem(this.STACK_KEY,JSON.stringify(stack.slice(-50)));}catch{}},
  _init(){const cur=this._current(),stack=this._read();if(stack[stack.length-1]!==cur)this._write([cur]);},
  _notify(msg){
    if(typeof toast==='function'){toast(msg);return;}
    let el=document.querySelector('.toast');
    if(!el){el=document.createElement('div');el.className='toast';document.body.append(el);}
    el.textContent=msg;el.classList.add('show');
    clearTimeout(this._toastTimer);this._toastTimer=setTimeout(()=>el.classList.remove('show'),1800);
  },
  async leave(action) {
    if(LocalState.locked||this.navigating) return;
    this.navigating=true;
    try{await LocalState.drain();}catch(e){this.navigating=false;toast("照片处理失败，请重试");return;}
    LocalState.locked=true;LocalState.epoch++;if(typeof CloudSync!=='undefined') CloudSync.stop();
    try {await LocalState.flush();action();}
    catch(e) {this.navigating=false;LocalState.locked=false;toast('保存失败，已留在当前页。请重试保存或导出资料');showStorageRecovery();}
  },
  go(url,replace=false) {return this.leave(()=>{
    this._exitAt=0;
    const target=this._rel(url),stack=this._read();
    if(this.TOP.has(this._file(target))){this._write([target]);location.replace(url);return;}
    if(replace||stack[stack.length-1]===target){
      if(stack.length)stack[stack.length-1]=target;else stack.push(target);
      this._write(stack);location.replace(url);return;
    }
    stack.push(target);this._write(stack);location.assign(url);
  });},
  replace(url) {return this.go(url,true);},
  back(fallback) {return this.leave(()=>{
    this._exitAt=0;
    const cur=this._current(),stack=this._read();
    if(stack[stack.length-1]!==cur)this._write([cur]);
    const list=this._read();
    if(list.length>1){list.pop();this._write(list);history.back();return;}
    const target=this._rel(fallback||this.FALLBACK[this._file(cur)]||'home.html');
    this._write([target]);location.replace(target);
  });},
  reload() {return this.leave(()=>location.reload());},
  exit() {return this.leave(()=>window.Capacitor.registerPlugin('App').exitApp());},
  /* 系统返回键：按应用内页面栈返回；主界面/登录/引导页停留，双击退出 */
  androidBack(){
    if(this.navigating)return;
    if(history.state?.inPageBack){history.back();return;}
    const cur=this._current(),file=this._file(cur),stack=this._read();
    if(stack.length>1&&stack[stack.length-1]===cur){this.back();return;}
    if(!this.TOP.has(file)&&this.FALLBACK[file]){this.back(this.FALLBACK[file]);return;}
    const now=Date.now();
    if(this._exitAt&&now-this._exitAt<=2000){this._exitAt=0;this.exit();return;}
    this._exitAt=now;this._notify('再次点击将退出应用');
  }
};
AppNav._init();
document.addEventListener('click',e=>{
  const a=e.target.closest('a[href]'); if(!a||a.download||a.target==='_blank') return;
  const href=a.getAttribute('href'); if(!href||href.startsWith('#')||href.startsWith('javascript:')) return;
  const u=new URL(href,location.href);if(u.origin!==location.origin||!u.pathname.endsWith('.html')) return;
  e.preventDefault();AppNav.go(href);
});
function savedToast(msg) { const pending=LocalState.queue; pending.then(()=>toast(msg),()=>toast('保存失败，请重试保存或导出资料')); }
async function exportBackup(){return Backup.export();}
function showStorageRecovery() {
  if(document.getElementById('storageRecovery'))return;
  const box=document.createElement('div');box.id='storageRecovery';box.className='modal-mask show';
  box.innerHTML='<div class="modal"><h3>本机保存失败</h3><p>最新修改还没存好，请先留在这一页，重试保存或导出备份。</p><button class="btn btn-primary btn-block" data-retry>重试保存</button><button class="btn btn-ghost btn-block" style="margin-top:12px" data-export>导出当前资料</button><button class="btn btn-ghost btn-block" style="margin-top:12px" data-close>留在当前页</button></div>';
  box.querySelector('[data-retry]').onclick=async()=>{try{await LocalState.persist();box.remove();toast('已保存');}catch{toast('仍无法保存，请导出备份');}};
  box.querySelector('[data-export]').onclick=()=>exportBackup().then(()=>toast('已导出当前资料'),e=>toast(e.message));
  box.querySelector('[data-close]').onclick=()=>box.remove();document.body.append(box);
}
