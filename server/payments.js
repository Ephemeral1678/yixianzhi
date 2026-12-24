// WeChat Pay v3 (pinned public key) and Alipay RSA2 in public-key mode.
const crypto = require('node:crypto');
const {fail} = require('./billing');
const env = process.env;
const bad = () => { throw fail('支付信息无法核验',400,'PAYMENT_INVALID'); };
// A PEM may be given inline in .env or by a file path (e.g. ALI_PRIVATE_KEY_FILE).
function pem(name,file){
  const inline=env[name]||'';
  if(inline)return inline.replace(/\\n/g,'\n');
  if(!file)return '';
  try{return require('node:fs').readFileSync(file,'utf8');}catch{return '';}
}
const pemKey=(prefix,which)=>pem(prefix+'_'+which+'_KEY',env[prefix+'_'+which+'_KEY_FILE']);
const sign = (data,key) => crypto.sign('RSA-SHA256',Buffer.from(data),key).toString('base64');
function verify(data,signature,key){
  if(typeof signature!=='string'||!crypto.verify('RSA-SHA256',Buffer.from(data),key,Buffer.from(signature,'base64')))bad();
}
function ready(channel){
  try{
    if(!['wechat','alipay'].includes(channel)||!/^https:\/\/[\w.-]+(:\d+)?$/.test(env.PAY_PUBLIC_ORIGIN||''))return false;
    const wx=channel==='wechat',prefix=wx?'WX':'ALI';
    if(!env[prefix+'_APP_ID']||!env[wx?'WX_MCH_ID':'ALI_SELLER_ID'])return false;
    if(wx&&(!env.WX_SERIAL||!env.WX_PUBLIC_KEY_ID||Buffer.byteLength(env.WX_API_V3_KEY||'')!==32))return false;
    return crypto.createPrivateKey(pemKey(prefix,'PRIVATE')).asymmetricKeyType==='rsa'&&
      crypto.createPublicKey(pemKey(prefix,'PUBLIC')).asymmetricKeyType==='rsa';
  }catch{return false;}
}
function requireReady(channel){
  if(!ready(channel))throw fail('此支付渠道尚未配置',503,'PAYMENT_DISABLED');
}
const nonce=()=>crypto.randomBytes(16).toString('hex');
const seconds=()=>String(Math.floor(Date.now()/1000));
function wxVerify(headers,raw){
  const ts=headers['wechatpay-timestamp'],n=headers['wechatpay-nonce'];
  if(!/^\d+$/.test(ts)||Math.abs(+ts-Date.now()/1000)>300||!n||headers['wechatpay-serial']!==env.WX_PUBLIC_KEY_ID)bad();
  verify([ts,n,raw,''].join('\n'),headers['wechatpay-signature'],pemKey('WX','PUBLIC'));
}
async function request(url,options){
  let r;
  try{r=await fetch(url,{...options,signal:AbortSignal.timeout(12000),redirect:'error'});}
  catch{throw fail('暂时无法连接支付服务，请到我的订单查看',502);}
  if(!r.ok)throw fail('支付渠道暂未确认，请稍后查询',502);
  return r;
}
async function wxRequest(path,body){
  const method=body?'POST':'GET',raw=body?JSON.stringify(body):'',ts=seconds(),n=nonce();
  const signature=sign([method,path,ts,n,raw,''].join('\n'),pemKey('WX','PRIVATE'));
  const auth='WECHATPAY2-SHA256-RSA2048 mchid="'+env.WX_MCH_ID+'",nonce_str="'+n+'",timestamp="'+ts+'",serial_no="'+env.WX_SERIAL+'",signature="'+signature+'"';
  const r=await request('https://api.mch.weixin.qq.com'+path,{method,body:raw||undefined,headers:{
    Authorization:auth,'Content-Type':'application/json',Accept:'application/json','Wechatpay-Serial':env.WX_PUBLIC_KEY_ID
  }});
  const text=await r.text();
  wxVerify(Object.fromEntries(r.headers),text);
  return JSON.parse(text);
}
function wxProof(p){
  if(p.appid!==env.WX_APP_ID||p.mchid!==env.WX_MCH_ID||p.trade_type!=='APP')bad();
  return {id:p.out_trade_no,tradeId:p.transaction_id,channel:'wechat',success:p.trade_state==='SUCCESS',
    closed:['CLOSED','REVOKED','PAYERROR'].includes(p.trade_state),priceFen:p.amount?.total,currency:p.amount?.currency,paidAt:Date.parse(p.success_time)};
}
function wechatNotice(headers,raw){
  requireReady('wechat');
  wxVerify(headers,raw);
  const {resource:r,event_type}=JSON.parse(raw);
  if(event_type!=='TRANSACTION.SUCCESS'||r.algorithm!=='AEAD_AES_256_GCM')bad();
  const b=Buffer.from(r.ciphertext,'base64');
  const decipher=crypto.createDecipheriv('aes-256-gcm',Buffer.from(env.WX_API_V3_KEY),Buffer.from(r.nonce));
  decipher.setAuthTag(b.subarray(-16));
  decipher.setAAD(Buffer.from(r.associated_data||''));
  const payload=Buffer.concat([decipher.update(b.subarray(0,-16)),decipher.final()]);
  return wxProof(JSON.parse(payload.toString()));
}
function pairs(p){
  return Object.keys(p).sort().filter(k=>k!=='sign'&&p[k]!==''&&p[k]!=null).map(k=>k+'='+p[k]).join('&');
}
function aliParams(method,biz,notify){
  const p={app_id:env.ALI_APP_ID,method,charset:'utf-8',sign_type:'RSA2',version:'1.0',format:'JSON',
    timestamp:new Date(Date.now()+28800000).toISOString().slice(0,19).replace('T',' '),biz_content:JSON.stringify(biz)};
  if(notify)p.notify_url=notify;
  p.sign=sign(pairs(p),pemKey('ALI','PRIVATE'));
  return Object.keys(p).sort().map(k=>k+'='+encodeURIComponent(p[k])).join('&');
}
function fen(amount){
  if(!/^\d{1,9}(\.\d{1,2})?$/.test(String(amount)))bad();
  const [units,dec='']=String(amount).split('.');
  return Number(units)*100+Number(dec.padEnd(2,'0'));
}
function aliProof(p){
  if(p.seller_id&&p.seller_id!==env.ALI_SELLER_ID)bad();
  return {id:p.out_trade_no,tradeId:p.trade_no,channel:'alipay',success:['TRADE_SUCCESS','TRADE_FINISHED'].includes(p.trade_status),
    closed:p.trade_status==='TRADE_CLOSED',priceFen:fen(p.total_amount),currency:p.trans_currency||'CNY',
    paidAt:p.gmt_payment?Date.parse(p.gmt_payment.replace(' ','T')+'+08:00'):null};
}
function alipayNotice(raw){
  requireReady('alipay');
  const fields=new URLSearchParams(raw),p=Object.fromEntries(fields);
  if(fields.size!==Object.keys(p).length||p.sign_type!=='RSA2'||p.app_id!==env.ALI_APP_ID||p.seller_id!==env.ALI_SELLER_ID)bad();
  delete p.sign_type;
  verify(pairs(p),p.sign,pemKey('ALI','PUBLIC'));
  return aliProof(p);
}
async function checkout(o){
  requireReady(o.channel);
  if(o.status!=='pending')throw fail('订单状态已变化，请刷新',409);
  const notify=env.PAY_PUBLIC_ORIGIN+'/api/payments/'+o.channel;
  const title='衣先知 '+JSON.parse(o.plan).name+'会员';
  if(o.channel==='alipay')return {channel:o.channel,orderInfo:aliParams('alipay.trade.app.pay',{
    out_trade_no:o.id,total_amount:(o.price_fen/100).toFixed(2),subject:title,product_code:'QUICK_MSECURITY_PAY',
    seller_id:env.ALI_SELLER_ID
  },notify)};
  const {prepay_id}=await wxRequest('/v3/pay/transactions/app',{
    appid:env.WX_APP_ID,mchid:env.WX_MCH_ID,out_trade_no:o.id,description:title,notify_url:notify,
    amount:{total:o.price_fen,currency:'CNY'}
  });
  if(!prepay_id)bad();
  const timeStamp=seconds(),nonceStr=nonce();
  return {channel:o.channel,appId:env.WX_APP_ID,partnerId:env.WX_MCH_ID,prepayId:prepay_id,
    packageValue:'Sign=WXPay',nonceStr,timeStamp,sign:sign([env.WX_APP_ID,timeStamp,nonceStr,prepay_id,''].join('\n'),pemKey('WX','PRIVATE'))};
}
async function query(o){
  requireReady(o.channel);
  if(o.channel==='wechat'){
    const p=await wxRequest('/v3/pay/transactions/out-trade-no/'+o.id+'?mchid='+env.WX_MCH_ID);
    if(p.out_trade_no!==o.id)bad();
    return wxProof(p);
  }
  const res=await request((env.ALI_GATEWAY||'https://openapi.alipay.com/gateway.do'),{method:'POST',
    headers:{'Content-Type':'application/x-www-form-urlencoded;charset=utf-8'},
    body:aliParams('alipay.trade.query',{out_trade_no:o.id})});
  // Verify the original JSON object bytes. Re-serialization can change escaping and numeric values.
  const raw=await res.text(),match=/^\s*\{\s*"alipay_trade_query_response"\s*:\s*(\{[\s\S]*\})\s*,\s*"sign"\s*:\s*"([^"]+)"\s*\}\s*$/.exec(raw);
  if(!match)bad();
  verify(match[1],match[2],pemKey('ALI','PUBLIC'));
  const p=JSON.parse(match[1]);
  if(p.code!=='10000')throw fail('支付宝暂未确认支付，请稍后再查',502);
  if(p.out_trade_no!==o.id)bad();
  return aliProof(p);
}
module.exports={wechatNotice,alipayNotice,checkout,query,ready,requireReady,pairs,fen};
