const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const out = path.join(root, 'www');
const release=process.argv.includes('--release'),debug=!release&&!process.argv.includes('--production-web');
let apiOrigin='';
if(release){
  const u=new URL(process.env.APP_API_ORIGIN||'invalid');
  if(u.protocol!=='https:'||u.username||u.password||u.pathname!=='/'||u.search||u.hash||['localhost','127.0.0.1','[::1]'].includes(u.hostname))throw Error('APP_API_ORIGIN 需要 HTTPS 服务根地址');
  apiOrigin=u.origin;
}
// This directory is generated exclusively by this script.
if (path.dirname(out) !== root || path.basename(out) !== 'www') throw new Error('Invalid output');
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out);
for (const file of require('./web-files.cjs')) fs.copyFileSync(path.join(root, file), path.join(out, file));
for (const dir of ['css','js','assets']) fs.cpSync(path.join(root, dir), path.join(out, dir), { recursive: true, filter: p => !p.endsWith('.md') });
fs.writeFileSync(path.join(out, 'index.html'), '<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="refresh" content="0;url=login.html"><title>衣先知</title></head><body><a href="login.html">打开衣先知</a></body></html>');
fs.writeFileSync(path.join(out, 'js/build-config.js'), `window.APP_BUILD=${JSON.stringify({ debug, apiOrigin, version:require('../package.json').version })};\n`);
if(!debug){
  function render(name, change){
    const file=path.join(out,name);
    fs.writeFileSync(file,change(fs.readFileSync(file,'utf8')));
  }
  render('connection.html',s=>s.replace(/<!--debug-->[\s\S]*?<!--enddebug-->/g,'').replaceAll('服务连接','同步与备份').replace('href="login.html"','href="settings.html"'));
  render('login.html',s=>s.replace(/<a class="connection-link"[^>]*>[^<]*<\/a>/,''));
  render('settings.html',s=>s.replace(/<!-- 重置演示数据 -->[\s\S]*?<\/div>/,'').replace(/<!-- 重置演示数据确认 -->[\s\S]*?<\/div>\s*<\/div>\s*<\/div>/,'').replaceAll('服务连接与同步','同步与备份').replace(' · Android 测试版','').replace('当前版本为演示版，功能与条款以正式上线版本为准。','').replace('请联系提供服务地址的人','请联系衣先知服务方'));
  const page=fs.readFileSync(path.join(out,'connection.html'),'utf8');
  if(/id="(endpoint|demo|save)"/.test(page)||!page.includes('id="syncNow"'))throw Error('Production sync page check failed');
}
console.log('衣先知产品资源已生成：' + out);
