const {test}=require('node:test'),assert=require('node:assert/strict'),net=require('node:net'),path=require('node:path');
process.env.NODE_ENV='test';
test('SMTP mail uses AUTH LOGIN and sends UTF-8 verification HTML',async()=>{
 const commands=[];let authUser='',authPass='',authStep=0,step='cmd',data=[];
 const server=net.createServer((socket)=>{
  socket.setEncoding('utf8');let buffer='';
  socket.write('220 test ESMTP\r\n');
  const handle=(line)=>{
   commands.push(line);
   if(step==='data'){if(line==='.'){step='cmd';socket.write('250 queued\r\n');}else data.push(line.startsWith('..')?line.slice(1):line);return;}
   if(line.startsWith('EHLO'))socket.write('250-test\r\n250 AUTH LOGIN\r\n');
   else if(line==='AUTH LOGIN'){authStep=1;socket.write('334 VXNlcm5hbWU6\r\n');}
   else if(authStep===1){authUser=line;authStep=2;socket.write('334 UGFzc3dvcmQ6\r\n');}
   else if(authStep===2){authPass=line;authStep=0;socket.write('235 ok\r\n');}
   else if(line.startsWith('MAIL FROM'))socket.write('250 ok\r\n');
   else if(line.startsWith('RCPT TO'))socket.write('250 ok\r\n');
   else if(line==='DATA'){step='data';socket.write('354 go\r\n');}
   else if(line==='QUIT'){socket.write('221 bye\r\n');socket.end();}
   else socket.write('500 unknown\r\n');
  };
  socket.on('data',(chunk)=>{buffer+=chunk;let i;while((i=buffer.indexOf('\n'))>=0){const line=buffer.slice(0,i).replace(/\r$/,'');buffer=buffer.slice(i+1);handle(line);}});
 });
 await new Promise((r)=>server.listen(0,'127.0.0.1',r));
 const port=server.address().port;
 Object.assign(process.env,{DATA_DIR:path.resolve('.tooling/tests/mail-'+Date.now()),SMTP_HOST:'127.0.0.1',SMTP_PORT:String(port),SMTP_SECURE:'false',SMTP_USER:'sender@example.com',SMTP_PASS:'auth-code-secret',SMTP_FROM:'sender@example.com'});
 delete require.cache[require.resolve('../server/mail')];
 const mail=require('../server/mail');
 try{
  assert.equal(mail.enabled,true);
  await mail.sendMail('receiver@example.com','654321','login');
  await new Promise((r)=>setTimeout(r,50));
  assert.ok(commands.includes('AUTH LOGIN'));
  assert.equal(Buffer.from(authUser,'base64').toString(),'sender@example.com');
  assert.equal(Buffer.from(authPass,'base64').toString(),'auth-code-secret');
  assert.ok(commands.some((l)=>l==='MAIL FROM:<sender@example.com>'));
  assert.ok(commands.some((l)=>l==='RCPT TO:<receiver@example.com>'));
  const raw=data.join('\r\n');
  assert.ok(!raw.includes('auth-code-secret'));
  const body=raw.split('\r\n\r\n').slice(1).join('\r\n\r\n').replace(/\r\n/g,'');
  const html=Buffer.from(body,'base64').toString('utf8');
  assert.match(html,/654321/);assert.match(html,/衣先知登录验证码/);
  const headers=raw.split('\r\n\r\n')[0];
  assert.match(headers,/Subject: =\?UTF-8\?B\?/);assert.match(headers,/From: =\?UTF-8\?B\?/);
 }finally{await new Promise((r)=>server.close(r));}
});