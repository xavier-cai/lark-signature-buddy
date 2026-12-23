export const DEFAULT_COLOR_MAPPING_GAMMA = 1;
export const LARK_SIGNATURE_BLUE = [51, 112, 255];

function assertRgbaBuffer(source, output) {
  if (!ArrayBuffer.isView(source) || source.length % 4 !== 0) {
    throw new Error('RGBA 像素数据无效');
  }
  if (!ArrayBuffer.isView(output) || output.length !== source.length) {
    throw new Error('色彩映射输出缓冲区尺寸无效');
  }
}

function assertGamma(gamma) {
  if (!Number.isFinite(gamma) || gamma < 0 || gamma > 3) {
    throw new Error('色彩映射 gamma 必须在 0–3 之间');
  }
}

/**
 * G(P): preprocessing we control before uploading a tile to Lark.
 *
 * Alpha always follows the official luminance-to-alpha transform. Gamma only
 * brightens or darkens the grayscale RGB channel used by the PC renderer, so
 * mobile output (which discards RGB) remains unchanged.
 */
export function preprocessLarkSignature(
  source,
  output = new Uint8ClampedArray(source.length),
  gamma = DEFAULT_COLOR_MAPPING_GAMMA,
) {
  assertRgbaBuffer(source, output);
  assertGamma(gamma);

  for (let index = 0; index < source.length; index += 4) {
    const luminance = Math.floor(
      0.2126 * source[index] +
      0.7152 * source[index + 1] +
      0.0722 * source[index + 2],
    );
    const adjustedLuminance = Math.round(
      255 * ((luminance / 255) ** gamma),
    );
    output[index] = adjustedLuminance;
    output[index + 1] = adjustedLuminance;
    output[index + 2] = adjustedLuminance;
    output[index + 3] = Math.floor(
      ((255 - luminance) * source[index + 3]) / 255,
    );
  }
  return output;
}

export function mapToLuminanceAlpha(
  source,
  output = new Uint8ClampedArray(source.length),
  gamma = 1,
) {
  return preprocessLarkSignature(source, output, gamma);
}

function channelError(target, background, tint) {
  const upper = background + ((255 - background) * tint) / 255;
  return Math.max(background - target, target - upper, 0) ** 2;
}

/**
 * Invert the PC tint on white. With a white contribution of k, a channel can
 * display [k, k + (255 - k) * tint / 255]. Project out-of-gamut targets onto
 * these intervals and minimize squared RGB error over k.
 */
export function restoreLarkSignature(
  source,
  output = new Uint8ClampedArray(source.length),
) {
  assertRgbaBuffer(source, output);
  const [tintR, tintG] = LARK_SIGNATURE_BLUE;
  const error = (r, g, b, k) =>
    channelError(r, k, tintR) + channelError(g, k, tintG) +
    channelError(b, k, 255);
  for (let i = 0; i < source.length; i += 4) {
    const alpha = source[i + 3] / 255;
    const r = 255 - (255 - source[i]) * alpha;
    const g = 255 - (255 - source[i + 1]) * alpha;
    const b = 255 - (255 - source[i + 2]) * alpha;
    // Use the most opaque exact solution, keeping saturated tint colors opaque.
    let k = Math.ceil(Math.max(
      0, ((r - tintR) * 255) / (255 - tintR),
      ((g - tintG) * 255) / (255 - tintG),
    ));
    if (k > Math.min(r, g, b)) {
      // The sum of squared distances to these intervals is convex in k.
      let low = 0;
      let high = k;
      while (low < high) {
        const mid = (low + high) >> 1;
        if (error(r, g, b, mid) <= error(r, g, b, mid + 1)) high = mid;
        else low = mid + 1;
      }
      k = low;
    }
    const coverage = 255 - k;
    const scale = coverage > 0 ? (255 * 255) / coverage : 0;
    output[i] = Math.min(255, Math.max(0, Math.round((r - k) * scale / tintR)));
    output[i + 1] = Math.min(255, Math.max(0, Math.round((g - k) * scale / tintG)));
    output[i + 2] = Math.min(255, Math.max(0, Math.round((b - k) * scale / 255)));
    output[i + 3] = coverage;
  }
  return output;
}

function assertColor(color) {
  if (
    !Array.isArray(color) ||
    color.length !== 3 ||
    color.some((value) => !Number.isInteger(value) || value < 0 || value > 255)
  ) {
    throw new Error('遮罩颜色必须是 3 个 0–255 整数');
  }
}

/**
 * F_PC(G(P)): PC multiplies the preprocessed RGB by the Lark tint.
 * Alpha is preserved. The browser background performs the final compositing.
 */
export function renderLarkPc(
  source,
  color = LARK_SIGNATURE_BLUE,
  output = new Uint8ClampedArray(source.length),
) {
  assertRgbaBuffer(source, output);
  assertColor(color);
  for (let index = 0; index < output.length; index += 4) {
    output[index] = Math.round((source[index] * color[0]) / 255);
    output[index + 1] = Math.round((source[index + 1] * color[1]) / 255);
    output[index + 2] = Math.round((source[index + 2] * color[2]) / 255);
    output[index + 3] = source[index + 3];
  }
  return output;
}

/**
 * F_mobile(G(P)): mobile discards G's RGB channel and applies a flat Lark
 * tint, preserving only alpha. Mobile link previews are also first-frame only.
 */
export function renderLarkMobile(
  source,
  color = LARK_SIGNATURE_BLUE,
  output = new Uint8ClampedArray(source.length),
) {
  assertRgbaBuffer(source, output);
  assertColor(color);
  for (let index = 0; index < output.length; index += 4) {
    output[index] = color[0];
    output[index + 1] = color[1];
    output[index + 2] = color[2];
    output[index + 3] = source[index + 3];
  }
  return output;
}

// Backward-compatible helper: preprocess with the official gamma=1 curve and
// then apply the mobile-style flat tint.
