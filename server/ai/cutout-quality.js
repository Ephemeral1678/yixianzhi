const sharp = require('sharp');

/* A real background-removal PNG must have a transparent background around the subject,
   not an opaque/semi-opaque checkerboard drawn into the RGB pixels. */
async function analyze(buffer) {
  const { data, info } = await sharp(buffer, { limitInputPixels: 16777216, failOn: 'warning' })
    .ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width: w, height: h, channels: ch } = info;
  let transparent = 0, borderTotal = 0, borderTransparent = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const a = data[(y * w + x) * ch + 3];
      if (a < 32) transparent++;
      if (x === 0 || y === 0 || x === w - 1 || y === h - 1) {
        borderTotal++;
        if (a < 32) borderTransparent++;
      }
    }
  }
  return { transparentRatio: transparent / (w * h), borderRatio: borderTransparent / borderTotal };
}

function good(stats) {
  return stats.transparentRatio >= 0.05 && stats.borderRatio >= 0.7;
}

module.exports = { analyze, good };
