'use strict';
const path=require('node:path');
const {db}=require('../database');
const {operator}=require('./access');
const svc=require('./services'),reports=require('./reports');
const pageHeaders={
 'Cache-Control':'no-store',
 'Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'",
 'Referrer-Policy':'no-referrer','X-Frame-Options':'DENY'
};
function install(app,api){
  app.get('/ops',(req,res)=>res.set(pageHeaders).sendFile(path.join(__dirname,'../ops.html')));
  for(const name of ['console.js','console.css','marks.svg']){
    app.get('/ops/'+name,(req,res)=>res.set(pageHeaders).sendFile(path.join(__dirname,name)));
  }
  app.get('/api/ops/session',(req,res)=>res.json(req.staff));
  app.get('/api/ops/overview',api((req,res)=>res.json(reports.overview(req.query))));
  app.get('/api/ops/services',api((req,res)=>res.json(svc.catalog())));
  app.post('/api/ops/services/:key',operator,api((req,res)=>{
    const updated=svc.change(req.staff,req.params.key,req.body);
    res.json({updated,...svc.catalog()});
  }));
  app.get('/api/ops/audit',operator,api((req,res)=>{
    const before=Number(req.query.before||Number.MAX_SAFE_INTEGER);
    if(!Number.isSafeInteger(before)||before<=0)return res.status(400).json({error:'无效页码'});
    const rows=db.prepare('SELECT * FROM ops_audit WHERE id<? ORDER BY id DESC LIMIT 41').all(before);
    const next=rows.length>40?rows[39].id:null;
    res.json({entries:rows.slice(0,40),next});
  }));
  app.post('/api/ops/checkout-records/search',operator,api((req,res)=>res.json(require('../checkout-records').search(req.body||{},req.staff))));
  app.get('/api/ops/orders',operator,api((req,res)=>res.json(reports.orders(req.query,req.staff))));
  app.post('/api/ops/orders/search',operator,api((req,res)=>res.json(reports.orders(req.body||{},req.staff))));
}
module.exports={install};
