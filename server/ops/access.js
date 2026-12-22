'use strict';
const {timingSafeEqual}=require('node:crypto');
const {db}=require('../database');
const roles=['viewer','operator','admin'];

function accounts(){
  const users=[{name:'admin',role:'admin',token:process.env.ADMIN_TOKEN}];
  if(process.env.OPS_ACCOUNTS_JSON){
    try{
      const staff=JSON.parse(process.env.OPS_ACCOUNTS_JSON);
      if(!Array.isArray(staff)||staff.length>50)return [];
      for(const u of staff){
        if(!u||typeof u.name!=='string'||!/^[\p{L}\p{N}_-]{1,32}$/u.test(u.name)
          ||!roles.includes(u.role)||users.some(v=>v.name===u.name))return [];
        users.push(u);
      }
    }catch{return [];}
  }
  return users.filter(u=>typeof u.token==='string'&&/^[\x21-\x7e]{24,512}$/.test(u.token));
}

function identify(req,res,next){
  res.set('Cache-Control','no-store');
  const key=Buffer.from((req.get('Authorization')||'').match(/^Bearer (\S{24,512})$/)?.[1]||'');
  const found=key.length?accounts().filter(u=>{
    const expected=Buffer.from(u.token);
    return key.length===expected.length&&timingSafeEqual(key,expected);
  }):[];
  if(found.length!==1)return res.status(403).json({error:'管理凭证无效或已停用',code:'OPS_AUTH'});
  const {name,role}=found[0];
  req.staff={name,role};next();
}
function requireRole(minimum){
  return (req,res,next)=>{
    if(!req.staff||roles.indexOf(req.staff.role)<roles.indexOf(minimum))return res.status(403).json({error:'当前角色没有操作权限',code:'OPS_ROLE'});
    next();
  };
}
const operator=requireRole('operator'),admin=requireRole('admin');
function log(staff,action,subject,reason='',before=null,after=null){
  db.prepare('INSERT INTO ops_audit(actor,role,action,subject,before_value,after_value,reason,created_at) VALUES(?,?,?,?,?,?,?,?)')
    .run(staff.name,staff.role,action,subject,before,after,reason,Date.now());
}
module.exports={identify,operator,admin,log};
