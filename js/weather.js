/* Device-location weather context shared by home recommendations and try-on.
   Only rounded coordinates (2 decimals) are sent to the Yixianzhi backend; nothing is persisted locally. */
window.WeatherContext = (() => {
  const TTL = 30 * 60 * 1000;
  let memo = null, inflight = null;
  const pad = (n) => String(n).padStart(2, '0');
  const dayKey = (d = new Date()) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  const today = () => dayKey();
  const tomorrow = () => { const d = new Date(); d.setDate(d.getDate() + 1); return dayKey(d); };

  function locate() {
    return new Promise((resolve, reject) => {
      if (!navigator.geolocation) {
        reject(Object.assign(Error('此设备不支持定位，无法获取当地天气'), { code: 'UNSUPPORTED' }));
        return;
      }
      navigator.geolocation.getCurrentPosition(
        (pos) => resolve({
          lat: Number(pos.coords.latitude.toFixed(2)),
          lon: Number(pos.coords.longitude.toFixed(2)),
        }),
        (err) => {
          const denied = err && err.code === 1;
          reject(Object.assign(Error(denied ? '需要允许定位权限才能获取当地天气' : '暂时无法获取当前位置'), { code: denied ? 'DENIED' : 'UNAVAILABLE' }));
        },
        { enableHighAccuracy: false, timeout: 10000, maximumAge: 10 * 60 * 1000 }
      );
    });
  }

  function pick(rows, date) {
    if (!Array.isArray(rows) || !rows.length) return null;
    const targetDate = date || today();
    let targetMs;
    if (targetDate === today()) targetMs = Date.now();
    else {
      const [y, m, d] = targetDate.split('-').map(Number);
      targetMs = new Date(y, m - 1, d, 12, 0, 0, 0).getTime();
    }
    const sameDay = rows.filter((r) => dayKey(new Date(r.time)) === targetDate);
    const pool = sameDay.length ? sameDay : rows;
    const row = pool.slice().sort((a, b) => Math.abs(a.time - targetMs) - Math.abs(b.time - targetMs))[0];
    if (!row || Math.abs(row.time - targetMs) > 4 * 3600000) return null;
    return { temperature: row.temperature, at: row.time };
  }

  async function load({ force = false } = {}) {
    if (typeof Store !== 'undefined' && !Store.get().account?.token) {
      throw Object.assign(Error('登录后可获取当地天气'), { code: 'LOGIN' });
    }
    if (!force && memo && Date.now() - memo.at < TTL) return memo;
    if (inflight) return inflight;
    inflight = (async () => {
      try {
        const coords = await locate();
        const data = await Membership.api('/api/weather?lat=' + encodeURIComponent(coords.lat) + '&lon=' + encodeURIComponent(coords.lon));
        memo = { coords, rows: data.rows || [], updated: data.updated, at: Date.now() };
        return memo;
      } finally { inflight = null; }
    })();
    return inflight;
  }

  return { load, pick, peek: () => memo, reset: () => { memo = null; }, today, tomorrow };
})();
