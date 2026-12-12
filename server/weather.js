// No GPS or account identifiers are sent upstream. One cache per deployment and city.
const places={北京:[39.90,116.41],上海:[31.23,121.47],广州:[23.13,113.26],深圳:[22.54,114.06],杭州:[30.27,120.15],南京:[32.06,118.80],成都:[30.57,104.07],武汉:[30.59,114.31],重庆:[29.56,106.55],西安:[34.34,108.94],长沙:[28.23,112.94],天津:[39.08,117.20],郑州:[34.75,113.63],合肥:[31.82,117.23],苏州:[31.30,120.59],福州:[26.07,119.30],厦门:[24.48,118.09],昆明:[25.04,102.71],济南:[36.65,117.12],青岛:[36.07,120.38],南宁:[22.82,108.37],南昌:[28.68,115.86],哈尔滨:[45.80,126.54],沈阳:[41.80,123.43],长春:[43.82,125.32],贵阳:[26.65,106.63],海口:[20.04,110.20],太原:[37.87,112.55],石家庄:[38.04,114.51],兰州:[36.06,103.83],西宁:[36.62,101.78],银川:[38.49,106.23],呼和浩特:[40.84,111.75],拉萨:[29.65,91.14],乌鲁木齐:[43.83,87.62],香港:[22.32,114.17],澳门:[22.20,113.55],台北:[25.03,121.56]};
const cache=new Map(),active=new Map(),pause=new Map();
const contact=()=>/^(https:\/\/[^\s]+|[\w.+-]+@[\w.-]+\.\w+)$/.test(process.env.WEATHER_CONTACT||'')?process.env.WEATHER_CONTACT:'';
const cities=()=>contact()?Object.keys(places):[];
const error=()=>Object.assign(Error('暂时取不到预报，请手动填写温度'),{status:503});
let scheduled=0;
async function download(city){
  const [lat,lon]=places[city];
  scheduled=Math.max(Date.now(),scheduled+150);
  await new Promise(resolve=>setTimeout(resolve,scheduled-Date.now()));
  const r=await fetch('https://api.met.no/weatherapi/locationforecast/2.0/compact?lat='+lat+'&lon='+lon,{headers:{'User-Agent':'Yixianzhi/1.7.0 '+contact()},redirect:'error',signal:AbortSignal.timeout(5000)});
  if(!r.ok)throw error();
  const {properties:p}=await r.json();
  const rows=p.timeseries.slice(0,60).map(x=>({time:Date.parse(x.time),temperature:Math.round(x.data.instant.details.air_temperature)})).filter(x=>Number.isFinite(x.time)&&x.temperature>=-50&&x.temperature<=60);
  if(!rows.length)throw error();
  const value={city,rows,updated:Date.parse(p.meta?.updated_at)||Date.now()};
  cache.set(city,{until:Math.max(Date.now()+3600000,Date.parse(r.headers.get('expires'))||0),value});
  return value;
}
async function forecast(city){
  if(typeof city!=='string'||!cities().includes(city))throw error();
  if(cache.get(city)?.until>Date.now())return cache.get(city).value;
  if(pause.get(city)>Date.now())throw error();
  if(!active.has(city))active.set(city,download(city).catch(()=>{pause.set(city,Date.now()+300000);throw error();}).finally(()=>active.delete(city)));
  return active.get(city);
}
module.exports={cities,forecast};
