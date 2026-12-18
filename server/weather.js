// Coordinates are rounded to two decimals before caching and before being sent upstream.
// No account identifiers or precise device coordinates are stored or logged.
const places = {北京:[39.90,116.41],上海:[31.23,121.47],广州:[23.13,113.26],深圳:[22.54,114.06],杭州:[30.27,120.15],南京:[32.06,118.80],成都:[30.57,104.07],武汉:[30.59,114.31],重庆:[29.56,106.55],西安:[34.34,108.94],长沙:[28.23,112.94],天津:[39.08,117.20],郑州:[34.75,113.63],合肥:[31.82,117.23],苏州:[31.30,120.59],福州:[26.07,119.30],厦门:[24.48,118.09],昆明:[25.04,102.71],济南:[36.65,117.12],青岛:[36.07,120.38],南宁:[22.82,108.37],南昌:[28.68,115.86],哈尔滨:[45.80,126.54],沈阳:[41.80,123.43],长春:[43.82,125.32],贵阳:[26.65,106.63],海口:[20.04,110.20],太原:[37.87,112.55],石家庄:[38.04,114.51],兰州:[36.06,103.83],西宁:[36.62,101.78],银川:[38.49,106.23],呼和浩特:[40.84,111.75],拉萨:[29.65,91.14],乌鲁木齐:[43.83,87.62],香港:[22.32,114.17],澳门:[22.20,113.55],台北:[25.03,121.56]};
const cache = new Map(), active = new Map(), pause = new Map();
const contact = () => /^(https:\/\/[^\s]+|[\w.+-]+@[\w.-]+\.\w+)$/.test(process.env.WEATHER_CONTACT || '') ? process.env.WEATHER_CONTACT : '';
const cities = () => contact() ? Object.keys(places) : [];
const error = () => Object.assign(Error('暂时无法获取天气，请稍后重试'), { status: 503 });
const invalid = () => Object.assign(Error('位置信息无效，无法获取天气'), { status: 400 });
let scheduled = 0;

function parseCoords(lat, lon) {
  if (lat === undefined || lat === null || lon === undefined || lon === null || lat === '' || lon === '') throw invalid();
  const la = Number(lat), lo = Number(lon);
  if (!Number.isFinite(la) || !Number.isFinite(lo) || la < -90 || la > 90 || lo < -180 || lo > 180) throw invalid();
  return [Math.round(la * 100) / 100, Math.round(lo * 100) / 100];
}

function prune() {
  if (cache.size <= 300) return;
  const now = Date.now();
  for (const [key, entry] of cache) if (entry.until <= now) cache.delete(key);
  while (cache.size > 300) cache.delete(cache.keys().next().value);
}

async function download(key, lat, lon, extra = {}) {
  scheduled = Math.max(Date.now(), scheduled + 150);
  await new Promise((resolve) => setTimeout(resolve, scheduled - Date.now()));
  const r = await fetch('https://api.met.no/weatherapi/locationforecast/2.0/compact?lat=' + lat + '&lon=' + lon, {
    headers: { 'User-Agent': 'Yixianzhi/1.7.0 ' + contact() },
    redirect: 'error',
    signal: AbortSignal.timeout(5000),
  });
  if (!r.ok) throw error();
  const { properties: p } = await r.json();
  const rows = p.timeseries.slice(0, 60)
    .map((x) => ({ time: Date.parse(x.time), temperature: Math.round(x.data.instant.details.air_temperature) }))
    .filter((x) => Number.isFinite(x.time) && x.temperature >= -50 && x.temperature <= 60);
  if (!rows.length) throw error();
  const value = { ...extra, rows, updated: Date.parse(p.meta?.updated_at) || Date.now() };
  cache.set(key, { until: Math.max(Date.now() + 3600000, Date.parse(r.headers.get('expires')) || 0), value });
  prune();
  return value;
}

async function serve(key, lat, lon, extra) {
  if (!contact()) throw error();
  if (cache.get(key)?.until > Date.now()) return cache.get(key).value;
  if (pause.get(key) > Date.now()) throw error();
  if (!active.has(key)) {
    active.set(key, download(key, lat, lon, extra)
      .catch(() => { pause.set(key, Date.now() + 300000); throw error(); })
      .finally(() => active.delete(key)));
  }
  return active.get(key);
}

async function forecast(city) {
  if (!cities().includes(city)) throw error();
  const [lat, lon] = places[city];
  return serve(city, lat, lon, { city });
}

async function forecastLocation(lat, lon) {
  if (!contact()) throw error();
  const [la, lo] = parseCoords(lat, lon);
  const key = 'loc:' + la.toFixed(2) + ',' + lo.toFixed(2);
  return serve(key, la, lo);
}

module.exports = { cities, forecast, forecastLocation, parseCoords };
