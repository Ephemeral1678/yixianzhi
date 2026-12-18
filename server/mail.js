const crypto = require('node:crypto');
const net = require('node:net');
const tls = require('node:tls');

const DM_ENDPOINT = process.env.DM_ENDPOINT || 'https://dm.aliyuncs.com/';
const DM_ACCOUNT = process.env.DM_ACCOUNT || '';
const DM_FROM_ALIAS = '衣先知';
const DM_ACCESS_KEY_ID = process.env.DM_ACCESS_KEY_ID || '';
const DM_ACCESS_KEY_SECRET = process.env.DM_ACCESS_KEY_SECRET || '';

function clean(value) {
  const s = String(value || '').trim();
  if (/[\r\n]/.test(s)) throw new Error('邮件配置无效');
  return s;
}

function smtpConfig() {
  const host = clean(process.env.SMTP_HOST);
  const port = Number(process.env.SMTP_PORT || 465);
  const secure = clean(process.env.SMTP_SECURE || 'true').toLowerCase() !== 'false';
  const user = clean(process.env.SMTP_USER);
  const pass = String(process.env.SMTP_PASS || '');
  const from = clean(process.env.SMTP_FROM || user);
  const ready = !!(host && user && pass && from && Number.isInteger(port) && port > 0 && port < 65536 && !/[\r\n]/.test(pass));
  return { host, port, secure, user, pass, from, ready };
}

const smtpReady = smtpConfig().ready;
const dmReady = !!(DM_ACCOUNT && DM_ACCESS_KEY_ID && DM_ACCESS_KEY_SECRET);

function buildMessage(cfg, to, code, purpose) {
  const action = purpose === 'delete' ? '注销账号' : '登录';
  const b64 = (s) => Buffer.from(s, 'utf8').toString('base64');
  const domain = (cfg.from.split('@')[1] || 'localhost').replace(/[^\w.-]/g, '') || 'localhost';
  const html = `<div style="font-family:-apple-system,BlinkMacSystemFont,'PingFang SC','Microsoft YaHei',sans-serif;color:#111;line-height:1.7">`
    + `<p>您的衣先知${action}验证码是</p>`
    + `<p style="font-size:26px;font-weight:700;letter-spacing:4px;margin:12px 0">${code}</p>`
    + `<p>5 分钟内有效。如非本人操作，请忽略此邮件。</p></div>`;
  const body = b64(html).replace(/.{1,76}/g, '$&\r\n').trimEnd();
  return [
    `From: =?UTF-8?B?${b64(DM_FROM_ALIAS)}?= <${cfg.from}>`,
    `To: <${to}>`,
    `Subject: =?UTF-8?B?${b64('衣先知 · ' + action + '验证码')}?=`,
    `Date: ${new Date().toUTCString()}`,
    `Message-ID: <${crypto.randomUUID()}@${domain}>`,
    'MIME-Version: 1.0',
    'Content-Type: text/html; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
    '',
    body,
  ].join('\r\n');
}

function sendSMTP(cfg, email, code, purpose) {
  const to = clean(email);
  const recipient = /^[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+$/.test(to) ? to : null;
  if (!recipient || /[<>]/.test(cfg.from)) return Promise.reject(new Error('邮件地址无效'));
  return new Promise((resolve, reject) => {
    const socket = cfg.secure
      ? tls.connect({ host: cfg.host, port: cfg.port, servername: cfg.host, rejectUnauthorized: true })
      : net.connect({ host: cfg.host, port: cfg.port });
    let buffer = '', partial = [], completed = [], waiting = [];
    let settled = false;
    const finish = (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (err) { socket.destroy(); reject(err); }
      else { socket.end(); resolve({ MessageId: 'smtp' }); }
    };
    const timer = setTimeout(() => finish(new Error('SMTP 超时')), 20000);
    const readReply = () => {
      if (completed.length) return Promise.resolve(completed.shift());
      return new Promise((res) => waiting.push(res));
    };
    const feed = (line) => {
      partial.push(line);
      if (/^\d{3} /.test(line)) {
        const reply = { code: Number(line.slice(0, 3)) };
        partial = [];
        if (waiting.length) waiting.shift()(reply);
        else completed.push(reply);
      }
    };
    socket.setEncoding('utf8');
    socket.on('data', (chunk) => {
      buffer += chunk;
      let idx;
      while ((idx = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, idx).replace(/\r$/, '');
        buffer = buffer.slice(idx + 1);
        feed(line);
      }
    });
    socket.on('error', () => finish(new Error('SMTP 连接失败')));
    socket.on('close', () => { if (!settled) finish(new Error('SMTP 连接已关闭')); });
    const write = (line) => new Promise((res, no) => {
      socket.write(line + '\r\n', (err) => err ? no(new Error('SMTP 写入失败')) : res());
    });
    const expect = async (line, code) => {
      await write(line);
      const reply = await readReply();
      if (reply.code !== code) throw new Error('SMTP 服务返回 ' + reply.code);
    };
    const onReady = async () => {
      try {
        const greeting = await readReply();
        if (greeting.code !== 220) throw new Error('SMTP 服务返回 ' + greeting.code);
        const helo = 'EHLO ' + (require('node:os').hostname().replace(/[^\w.-]/g, '') || 'localhost');
        await expect(helo, 250);
        await write('AUTH LOGIN');
        if ((await readReply()).code !== 334) throw new Error('SMTP 认证失败');
        await expect(Buffer.from(cfg.user, 'utf8').toString('base64'), 334);
        await expect(Buffer.from(cfg.pass, 'utf8').toString('base64'), 235);
        await expect('MAIL FROM:<' + cfg.from + '>', 250);
        await write('RCPT TO:<' + recipient + '>');
        const rcpt = await readReply();
        if (![250, 251].includes(rcpt.code)) throw new Error('SMTP 收件人不可用 ' + rcpt.code);
        await expect('DATA', 354);
        const message = buildMessage(cfg, recipient, code, purpose)
          .split(/\r?\n/).map((line) => line.startsWith('.') ? '.' + line : line).join('\r\n');
        await write(message + '\r\n.');
        const accepted = await readReply();
        if (accepted.code !== 250) throw new Error('SMTP 发送被拒绝 ' + accepted.code);
        socket.write('QUIT\r\n');
        finish();
      } catch (e) {
        finish(e instanceof Error ? e : new Error('SMTP 发送失败'));
      }
    };
    if (cfg.secure) socket.once('secureConnect', onReady);
    else socket.once('connect', onReady);
  });
}

function pctEncode(s) {
  return encodeURIComponent(s).replace(/\+/g, "%20").replace(/\*/g, "%2A").replace(/%7E/g, "~");
}

async function sendDirectMail(email, code, purpose = 'login') {
  const action = purpose === 'delete' ? '注销账号' : '登录';
  const params = {
    Action: "SingleSendMail",
    AccountName: DM_ACCOUNT,
    AddressType: "1",
    ReplyToAddress: "false",
    ToAddress: email,
    Subject: `衣先知 · ${action}验证码`,
    HtmlBody: `<p>您的衣先知${action}验证码是 <b style="font-size:18px;letter-spacing:2px">${code}</b>，5 分钟内有效。</p><p>如非本人操作，请忽略此邮件。</p>`,
    FromAlias: DM_FROM_ALIAS,
    Format: "JSON",
    Version: "2015-11-23",
    AccessKeyId: DM_ACCESS_KEY_ID,
    SignatureMethod: "HMAC-SHA1",
    Timestamp: new Date().toISOString().replace(/\.\d{3}Z$/, "Z"),
    SignatureVersion: "1.0",
    SignatureNonce: crypto.randomUUID(),
  };
  const canonical = Object.keys(params).sort()
    .map(k => `${pctEncode(k)}=${pctEncode(params[k])}`).join("&");
  const stringToSign = `POST&${pctEncode("/")}&${pctEncode(canonical)}`;
  const signature = crypto.createHmac("sha1", DM_ACCESS_KEY_SECRET + "&").update(stringToSign).digest("base64");
  const body = `${canonical}&Signature=${pctEncode(signature)}`;

  const resp = await fetch(DM_ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body, signal: AbortSignal.timeout(15000),
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) throw new Error(`DirectMail ${resp.status}: ${data.Code || ""} ${data.Message || "发送失败"}`);
  return data;
}

async function sendMail(email, code, purpose = 'login') {
  const cfg = smtpConfig();
  if (cfg.ready) return sendSMTP(cfg, email, code, purpose);
  return sendDirectMail(email, code, purpose);
}

module.exports = { sendMail, enabled: !!(smtpReady || dmReady) };
