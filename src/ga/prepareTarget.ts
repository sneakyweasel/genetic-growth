import type { TargetShape } from './ga';

export type MaskOptions = {
  invert?: boolean;
  threshold?: number | 'otsu';
  blur?: boolean;
  trimBorder?: number; // pixels to trim after resize
};

function otsuThreshold(gray: Uint8ClampedArray): number {
  // gray values are 0..255, one per pixel (already grayscale)
  const hist = new Uint32Array(256);
  for (let i = 0; i < gray.length; i++) hist[gray[i]]++;
  const total = gray.length;
  let sum = 0;
  for (let t = 0; t < 256; t++) sum += t * hist[t];
  let sumB = 0;
  let wB = 0;
  let maxVar = -1;
  let threshold = 127;
  for (let t = 0; t < 256; t++) {
    wB += hist[t];
    if (wB === 0) continue;
    const wF = total - wB;
    if (wF === 0) break;
    sumB += t * hist[t];
    const mB = sumB / wB;
    const mF = (sum - sumB) / wF;
    const betweenVar = wB * wF * (mB - mF) * (mB - mF);
    if (betweenVar > maxVar) {
      maxVar = betweenVar;
      threshold = t;
    }
  }
  return threshold;
}

function toGrayscale(imgData: ImageData, blur: boolean): Uint8ClampedArray {
  const { data, width, height } = imgData;
  const gray = new Uint8ClampedArray(width * height);
  for (let i = 0, j = 0; i < data.length; i += 4, j++) {
    const r = data[i], g = data[i + 1], b = data[i + 2];
    gray[j] = Math.round(0.2126 * r + 0.7152 * g + 0.0722 * b);
  }
  if (!blur) return gray;
  // simple 3x3 box blur
  const out = new Uint8ClampedArray(width * height);
  const idx = (x: number, y: number) => y * width + x;
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      let s = 0;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) s += gray[idx(x + dx, y + dy)];
      }
      out[idx(x, y)] = Math.round(s / 9);
    }
  }
  // copy borders
  for (let x = 0; x < width; x++) {
    out[idx(x, 0)] = gray[idx(x, 0)];
    out[idx(x, height - 1)] = gray[idx(x, height - 1)];
  }
  for (let y = 0; y < height; y++) {
    out[idx(0, y)] = gray[idx(0, y)];
    out[idx(width - 1, y)] = gray[idx(width - 1, y)];
  }
  return out;
}

function binarize(gray: Uint8ClampedArray, thr: number, invert: boolean): Uint8Array {
  const out = new Uint8Array(gray.length);
  if (invert) {
    for (let i = 0; i < gray.length; i++) out[i] = gray[i] < thr ? 1 : 0;
  } else {
    for (let i = 0; i < gray.length; i++) out[i] = gray[i] > thr ? 1 : 0;
  }
  return out;
}

export async function imageUrlToMask(
  url: string,
  width: number,
  height: number,
  worldRadius: number,
  opts: MaskOptions = {}
): Promise<TargetShape> {
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const i = new Image();
    i.crossOrigin = 'anonymous';
    i.onload = () => resolve(i);
    i.onerror = reject;
    i.src = url;
  });
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  ctx.drawImage(img, 0, 0, width, height);
  const imgData = ctx.getImageData(0, 0, width, height);
  const gray = toGrayscale(imgData, !!opts.blur);
  const thr = typeof opts.threshold === 'number' ? opts.threshold : otsuThreshold(gray);
  const mask = binarize(gray, thr, !!opts.invert);

  // Optional trim border (set border region to 0 to avoid scanning artifacts)
  if (opts.trimBorder && opts.trimBorder > 0) {
    const tb = Math.min(opts.trimBorder, Math.floor(Math.min(width, height) / 4));
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        if (x < tb || y < tb || x >= width - tb || y >= height - tb) {
          mask[y * width + x] = 0;
        }
      }
    }
  }

  return {
    type: 'mask',
    width,
    height,
    data: mask,
    worldRadius
  };
}

// Convenience: prepare a Vitruvian Man mask from Wikimedia (public domain rendition)
export async function fetchVitruvianMask(width = 256, height = 256, worldRadius = 25): Promise<TargetShape> {
  const url = 'https://upload.wikimedia.org/wikipedia/commons/thumb/3/3a/Vitruvian.jpg/800px-Vitruvian.jpg';
  return imageUrlToMask(url, width, height, worldRadius, {
    invert: true,
    threshold: 'otsu',
    blur: true,
    trimBorder: 2
  });
}

