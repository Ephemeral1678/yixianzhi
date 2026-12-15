/* Try-on result frame: keep the model photo's aspect ratio for both the returned
   preview and the saved history image, regardless of which provider generated it. */
const sharp = require('sharp');
const control = require('../ai-control');
const fail = (...args) => control.fail(...args);

/* Provider size limits: each side 512–2048, area ≤ 2048², aspect ratio up to 4:1
   once sides are capped. Keep the area at or below the "1k" pricing tier (2.25M px). */
function sizeFor(meta) {
  const w = meta && meta.width, h = meta && meta.height;
  if (!w || !h) throw fail('试穿照片无效', 422, 'INVALID_IMAGE');
  const ratio = Math.min(4, Math.max(1 / 4, w / h));
  const span = Math.max(ratio, 1 / ratio);
  const desired = Math.min(2_200_000, Math.max(1_000_000, w * h));
  const area = Math.min(2048 * 2048 / span, Math.max(512 * 512 * span, desired));
  return { width: Math.round(Math.sqrt(area * ratio)), height: Math.round(Math.sqrt(area / ratio)) };
}

function parseDataUrl(value) {
  const m = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(String(value || ''));
  if (!m) throw fail('试穿结果无法解析', 502, 'INVALID_ADAPTER_RESPONSE');
  return { buffer: Buffer.from(m[2], 'base64'), mime: 'image/' + m[1] };
}

async function metadata(buffer) {
  try {
    const meta = await sharp(buffer, { limitInputPixels: 16777216, failOn: 'warning' }).metadata();
    if (!meta.width || !meta.height || meta.pages > 1) throw Error();
    return meta;
  } catch { throw fail('试穿结果无法解析', 502, 'INVALID_ADAPTER_RESPONSE'); }
}

/* Fit a provider result to the model photo's frame (center crop when the aspect differs). */
async function frameImage(image, modelImage) {
  if (typeof image !== 'string' || typeof modelImage !== 'string') throw fail('试穿结果无法解析', 502, 'INVALID_ADAPTER_RESPONSE');
  let model;
  try { model = parseDataUrl(modelImage); } catch { throw fail('试穿照片无效', 422, 'INVALID_IMAGE'); }
  let modelMeta;
  try { modelMeta = await metadata(model.buffer); } catch { throw fail('试穿照片无效', 422, 'INVALID_IMAGE'); }
  const target = sizeFor(modelMeta);
  const { buffer } = parseDataUrl(image);
  const meta = await metadata(buffer);
  if (meta.width === target.width && meta.height === target.height) return image;
  const resize = { width: target.width, height: target.height, fit: 'cover', position: 'centre' };
  for (const quality of [90, 80, 70, 60, 50, 40]) {
    const out = await sharp(buffer, { limitInputPixels: 16777216, failOn: 'warning' })
      .rotate().resize(resize)
      .flatten({ background: '#ffffff' }).jpeg({ quality }).toBuffer();
    if (out.length <= 3 * 1024 * 1024) return 'data:image/jpeg;base64,' + out.toString('base64');
  }
  throw fail('试穿结果过大', 502, 'INVALID_ADAPTER_RESPONSE');
}

module.exports = { sizeFor, frameImage };
