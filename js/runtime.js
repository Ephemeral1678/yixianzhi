/* Capacitor Android 注入的 native-bridge 只提供 Capacitor.Plugins 等原生入口，
   不包含 @capacitor/core 的 registerPlugin；页面为无打包器原生 JS，在此补齐兼容入口。
   已有 registerPlugin 时（例如测试替身或后续加载的 core 包）不覆盖。 */
if (window.Capacitor && typeof window.Capacitor.registerPlugin !== 'function') {
  window.Capacitor.registerPlugin = (name) => {
    const cap = window.Capacitor, plugins = cap.Plugins || {};
    if (plugins[name]) return plugins[name];
    return new Proxy({}, {
      get(_, prop) {
        if (prop === 'then') return undefined;
        if (prop === 'addListener') return (eventName, callback) => cap.addListener(name, eventName, callback);
        return (options = {}) => cap.nativePromise(name, String(prop), options);
      }
    });
  };
}

/* Shared transport. Never send credentials to an arbitrary resource URL. */
const AppAPI = {
  native: !!(window.Capacitor && window.Capacitor.isNativePlatform()),
  get base() { return window.APP_BUILD?.apiOrigin || (window.APP_BUILD?.debug ? '' : location.origin); },
  get scope() { return this.base || location.origin; },
  url(path) {
    if (!path.startsWith('/api/')) throw new Error('接口路径不合法');
    return this.base + path;
  },
  request(path, options = {}) {
    const headers = new Headers(options.headers || {});
    const account = typeof Store !== 'undefined' ? Store.get().account : null;
    if (account?.token && !headers.has('Authorization')) headers.set('Authorization', 'Bearer ' + account.token);
    const epoch=window.LocalState ? LocalState.epoch : 0;
    return fetch(this.url(path), { ...options, headers, credentials:'omit', signal: options.signal || AbortSignal.timeout(30000) }).then(r=>{if(window.LocalState && epoch!==LocalState.epoch) throw new Error('会话已切换');return r;});
  }
};

window.addEventListener('DOMContentLoaded', () => {
  if (AppAPI.native) {
    const nativeApp = window.Capacitor.registerPlugin('App');
    nativeApp.addListener('backButton', () => {
      const dialog = document.querySelector('dialog[open]');
      if (dialog) { if (dialog.dataset.busy === '1') return; dialog.close(); return; }
      const modal = document.querySelector('.modal-mask.show');
      if (modal) { modal.classList.remove('show'); return; }
      const sheet = document.querySelector('.sheet.show');
      if (sheet && typeof closeSheet === 'function') { closeSheet(sheet.id); return; }
      AppNav.androidBack();
    });
  }
});
