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
    nativeApp.addListener('backButton', ({ canGoBack }) => {
      const dialog = document.querySelector('dialog[open]');
      if (dialog) { if (dialog.dataset.busy === '1') return; dialog.close(); return; }
      const modal = document.querySelector('.modal-mask.show');
      if (modal) { modal.classList.remove('show'); return; }
      const sheet = document.querySelector('.sheet.show');
      if (sheet && typeof closeSheet === 'function') { closeSheet(sheet.id); return; }
      if (canGoBack) AppNav.back(); else AppNav.exit();
    });
  }
});
