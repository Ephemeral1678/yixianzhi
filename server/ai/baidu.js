/* Built-in Baidu AI Open Platform smart cutout provider (image-process v1 segment).
   API key and secret key stay in server/.env. The exchange token is cached in memory only. */
const sharp = require('sharp');
const control = require('../ai-control');
const { decodeImage } = require('../state');

const fail = (...args) => control.fail(...args);
const TOKEN_URL = 'https://aip.baidubce.com/oauth/2.0/token';
const SEGMENT_URL = 'https://aip.baidubce.com/rest/2.0/image-process/v1/segment';

function credentials() {
  const key = String(process.env.BAIDU_API_KEY || '').trim();
  const secret = String(process.env.BAIDU_SECRET_KEY || '').trim();
  if (!key || !secret) throw fail('去背景服务尚未配置', 503, 'AI_UNAVAILABLE');
  if (/\s/.test(key) || /\s/.test(secret)) throw fail('去背景服务配置无效', 503, 'AI_UNAVAILABLE');
  return { key, secret };
}

function ready() {
  const key = String(process.env.BAIDU_API_KEY || '').trim();
  const secret = String(process.env.BAIDU_SECRET_KEY || '').trim();
  return !!(key && secret && !/\s/.test(key + secret));
}

function modelLabel() {
  return String(process.env.BAIDU_CUTOUT_MODEL || 'baidu-image-process-segment').trim() || 'baidu-image-process-segment';
}

let cachedToken = null;

async function token(force = false) {
  const { key, secret } = credentials();
  if (!force && cachedToken && cachedToken.expires > Date.now() + 60000) return cachedToken.token;
  const url = TOKEN_URL + '?grant_type=client_credentials&client_id=' + encodeURIComponent(key) + '&client_secret=' + encodeURIComponent(secret);
  let resp;
  try {
    resp = await fetch(url, { method: 'POST', redirect: 'error', headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(20000) });
  } catch {
    throw fail('去背景服务暂不可用', 502, 'AI_UNAVAILABLE');
  }
  const data = await resp.json().catch(() => null);
  if (!resp.ok || !data || typeof data.access_token !== 'string' || !data.access_token) {
    throw fail('去背景服务暂不可用', 502, 'AI_UNAVAILABLE');
  }
  const seconds = Number.isFinite(Number(data.expires_in)) && Number(data.expires_in) > 60 ? Number(data.expires_in) : 2592000;
  cachedToken = { token: data.access_token, expires: Date.now() + seconds * 1000 };
  return cachedToken.token;
}

function providerSize(width, height) {
  let scale = Math.min(1, 3000 / Math.max(width, height));
  if (Math.min(width, height) * scale < 128) scale = 128 / Math.min(width, height);
  if (Math.max(width, height) * scale > 3000 || Math.min(width, height) * scale < 128) {
    throw fail('图片比例不适合去背景，请换一张照片', 422, 'INVALID_IMAGE');
  }
  return [Math.max(128, Math.round(width * scale)), Math.max(128, Math.round(height * scale))];
}

async function segment(payload, accessToken) {
  const url = SEGMENT_URL + '?access_token=' + encodeURIComponent(accessToken);
  const resp = await control.providerFetch('baidu', url, {
    method: 'POST', redirect: 'error',
    headers: { 'Content-Type': 'application/json; charset=UTF-8' },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(130000),
  }, modelLabel());
  const data = await resp.json().catch(() => null);
  if (!resp.ok) throw fail('去背景服务暂不可用', 502, 'AI_UNAVAILABLE');
  return data;
}

async function cutout(input) {
  credentials();
  const { b } = decodeImage(input.image);
  let meta;
  try {
    meta = await sharp(b, { limitInputPixels: 16777216, failOn: 'warning' }).metadata();
  } catch { throw fail('图片损坏或尺寸不支持（64～4096 像素）', 422, 'INVALID_IMAGE'); }
  if (!meta.width || !meta.height) throw fail('图片损坏或尺寸不支持（64～4096 像素）', 422, 'INVALID_IMAGE');
  const originalWidth = meta.width, originalHeight = meta.height;
  const [width, height] = providerSize(originalWidth, originalHeight);
  let prepared = b;
  if (width !== originalWidth || height !== originalHeight) {
    prepared = await sharp(b, { limitInputPixels: 16777216, failOn: 'warning' }).resize(width, height, { fit: 'fill' }).png().toBuffer();
  }
  const base64 = prepared.toString('base64');
  if (base64.length > 10 * 1024 * 1024) throw fail('图片过大，无法去背景', 422, 'INVALID_IMAGE');
  const payload = { image: base64, method: 'auto', refine_mask: 'true', return_form: 'rgba' };
  let accessToken = await token();
  let data = await segment(payload, accessToken);
  if (data && [110, 111].map(String).includes(String(data.error_code))) {
    cachedToken = null;
    accessToken = await token(true);
    data = await segment(payload, accessToken);
  }
  if (!data || data.error_code || typeof data.image !== 'string' || !data.image) {
    if (data && String(data.error_code) === '6') throw fail('去背景服务未开通或暂无权限，请联系服务部署者', 503, 'AI_UNAVAILABLE');
    throw fail('去背景服务未能完成处理', 502, 'AI_UNAVAILABLE');
  }
  let raw;
  try { raw = Buffer.from(data.image, 'base64'); } catch { throw fail('去背景结果无法解析', 502, 'INVALID_ADAPTER_RESPONSE'); }
  if (!raw.length) throw fail('去背景结果无法解析', 502, 'INVALID_ADAPTER_RESPONSE');
  let png;
  try {
    png = await sharp(raw, { limitInputPixels: 16777216, failOn: 'warning' })
      .ensureAlpha().resize(originalWidth, originalHeight, { fit: 'fill' }).png({ compressionLevel: 9 }).toBuffer();
    if (png.length > 3 * 1024 * 1024) {
      png = await sharp(raw, { limitInputPixels: 16777216, failOn: 'warning' })
        .ensureAlpha().resize(originalWidth, originalHeight, { fit: 'fill' })
        .png({ compressionLevel: 9, palette: true, quality: 90, effort: 10 }).toBuffer();
    }
  } catch { throw fail('去背景结果无法解析', 502, 'INVALID_ADAPTER_RESPONSE'); }
  if (png.length > 3 * 1024 * 1024) throw fail('去背景结果过大，请换一张照片后重试', 422, 'INVALID_IMAGE');
  return { image: 'data:image/png;base64,' + png.toString('base64') };
}

function resetTokenCache() { cachedToken = null; }

module.exports = { ready, credentials, modelLabel, token, cutout, providerSize, resetTokenCache };
