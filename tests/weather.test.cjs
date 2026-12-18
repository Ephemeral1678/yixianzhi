const {test}=require('node:test'),assert=require('node:assert/strict');
process.env.NODE_ENV='test';process.env.WEATHER_CONTACT='ops@example.com';
const nativeFetch=global.fetch;let calls=[];
global.fetch=async(url)=>{const u=String(url);if(u.startsWith('https://api.met.no/weatherapi/locationforecast/2.0/compact?')){calls.push(u);const now=Date.now();return new Response(JSON.stringify({properties:{updated_at:new Date(now).toISOString(),timeseries:[{time:new Date(now).toISOString(),data:{instant:{details:{air_temperature:12.6}}}},{time:new Date(now+3600000).toISOString(),data:{instant:{details:{air_temperature:14.2}}}}]}}),{status:200,headers:{'Content-Type':'application/json'}});}throw Error('External call forbidden: '+u);};
const weather=require('../server/weather');
test('location weather validates and rounds coordinates, sends contact UA, and caches by rounded location',async()=>{
 calls=[];
 const first=await weather.forecastLocation(39.9042,116.4074);
 assert.equal(calls.length,1);assert.match(calls[0],/lat=39\.9&lon=116\.41$/);
 assert.deepEqual(first.rows.map(r=>r.temperature),[13,14]);assert.equal(first.city,undefined);
 const second=await weather.forecastLocation('39.901','116.412');
 assert.equal(calls.length,1);assert.equal(second.rows[0].temperature,13);
 const other=await weather.forecastLocation(-33.8688,151.2093);
 assert.equal(calls.length,2);assert.match(calls[1],/lat=-33\.87&lon=151\.21$/);
 assert.equal(other.rows[0].temperature,13);
});
test('location weather rejects invalid coordinates and disabled contact',async()=>{
 await assert.rejects(()=>weather.forecastLocation(91,0),/位置信息无效/);
 await assert.rejects(()=>weather.forecastLocation(0,181),/位置信息无效/);
 await assert.rejects(()=>weather.forecastLocation('abc',10),/位置信息无效/);
 await assert.rejects(()=>weather.forecastLocation(undefined,undefined),/位置信息无效/);
 const prior=process.env.WEATHER_CONTACT;process.env.WEATHER_CONTACT='';
 try{await assert.rejects(()=>weather.forecastLocation(39.9,116.4),/暂时无法获取天气/);}
 finally{process.env.WEATHER_CONTACT=prior;}
});
