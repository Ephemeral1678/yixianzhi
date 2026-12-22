// Generate one portable, non-networked HTML. No app runtime or payment SDK is loaded.
const fs=require('node:fs'),path=require('node:path');
const read=p=>fs.readFileSync(path.resolve(__dirname,'..',p),'utf8');
const dest=path.resolve(__dirname,'../artifacts/checkout');
const markup=read('membership.html');
function extract(re){
  const part=markup.match(re);
  if(!part)throw Error('Checkout template not found: '+re);
  return part[0];
}
const plans=JSON.stringify(JSON.parse(read('server/plans.json')).filter(p=>p.enabled!==false)).replace(/</g,'\\u003c');
function buildPage(connected=false){
const content=[
'<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">',
'<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'unsafe-inline\'; style-src \'unsafe-inline\'; form-action \'none\'; base-uri \'none\'">',
'<title>衣先知 · 次数包</title><style>',
'body{margin:0;background:#fff}*{box-sizing:border-box} :root{--font-body:"PingFang SC","Microsoft YaHei","Noto Sans SC",sans-serif}',
read('css/membership.css'),
'.member .wordmark{display:flex;align-items:center;gap:9px;font-size:20px;letter-spacing:.4px;font-weight:750}.member .store-label{font-size:13px;color:#646565}.member .account-card{min-height:142px}.member .plans-head{margin-top:28px}.member .wordmark svg{background:#fff958;padding:4px;border-radius:10px}',
'@media(min-width:840px){body[data-page=membership]{min-height:100dvh;display:grid;place-items:center;padding:40px 20px}.member{display:grid;grid-template-columns:.84fr 1.16fr;width:min(960px,100%);max-width:none;border-radius:28px;overflow:hidden;box-shadow:0 25px 90px #1212120e;min-height:0;padding:0;position:relative}.member .account-card{grid-column:1;grid-row:1;border-radius:0;align-items:end;padding:40px 36px;min-height:560px}.member #accountCard{max-width:none}.member .card-art{width:82%;max-width:none;right:9%;bottom:26%}.member .account-card h2{font-size:26px}.member .account-card p{font-size:14px}.member header{position:absolute;top:28px;left:32px;z-index:1;color:white}.member .store-label{display:none}.member #plans{padding:34px clamp(26px,3vw,42px);align-self:center}.member .plans-head{margin:0 0 24px}.member .plans-head h2{font-size:22px}.member .paybar{position:static;width:100%;padding:22px 0 0;margin-top:22px;transform:none}.member #timing{margin:18px 0;text-align:left}}',
'</style></head><body data-page="membership"><main class="member">',
'<header><div class="wordmark"><svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="#191919" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M9 7a3 3 0 1 1 4.4 2.7L12 10.5 2.5 16a1.6 1.6 0 0 0 .9 3h17.2a1.6 1.6 0 0 0 .9-3L12 10.5"/></svg>衣先知</div><span class="store-label">会员中心</span></header>',
'<section class="account-card"><div id="accountCard"><h2>AI 试穿与搭配</h2><p>试穿和推荐共用次数，成功一次扣 1 次。</p></div>',
extract(/<svg class="card-art"[\s\S]*?<\/svg>/),'</section>',
extract(/<section id="plans" hidden>[\s\S]*?<\/section>/).replace('id="plans" hidden','id="plans"').replace(/<button id="buy"[^>]*>.*?<\/button>/,''),
extract(/<template id="paymentMethods"[\s\S]*?<\/template>/),
extract(/<dialog aria-labelledby="checkoutTitle"[\s\S]*?<\/dialog>/),'</main><script>',
read('js/checkout.js'),
connected?[read('js/checkout-client.js'),read('scripts/checkout-local-ui.js')].join('\n'):[
'const list='+plans+';let selected;const sheet=CheckoutUI.preview(()=>!!selected);',
'CheckoutUI.plans(list,null,p=>{selected=p;});',
'document.querySelector(".paybar").hidden=!selected;',
'document.getElementById("timing").textContent=selected?"本次不扣款，不增加次数。":"暂无在售次数包。";',
'const viewButton=document.getElementById("viewCheckout");viewButton.hidden=false;viewButton.onclick=()=>sheet.open(selected);',
].join('\n'),
'</script></body></html>'
].join('\n');
return connected?content.replace("default-src 'none';", "default-src 'none'; connect-src 'self';"):content;
}
module.exports=buildPage;
if(require.main===module){
const content=buildPage();
fs.mkdirSync(dest,{recursive:true});
fs.writeFileSync(path.join(dest,'yixianzhi-checkout.html'),content);
console.log('Built artifacts/checkout/yixianzhi-checkout.html');
}
