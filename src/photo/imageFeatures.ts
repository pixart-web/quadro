/**
 * Análise local de uma fotografia (função pura sobre RGBA; corre num Web Worker e em testes).
 * Luminosidade, contraste, temperatura, distribuição cromática, textura e distribuição de bordas.
 */
import { clamp } from '../lib/rng';
import type { PhotoFeatures } from '../types';

export function analyzeImage(data: Uint8ClampedArray | Uint8Array, width: number, height: number): PhotoFeatures {
  const n = width * height;
  const lum = new Float32Array(n);
  let sumL = 0;
  let sumWarm = 0;
  let sumSat = 0;
  const hueHist = new Array(12).fill(0);
  let rgSum = 0;
  let ybSum = 0;
  let rgSq = 0;
  let ybSq = 0;
  let topL = 0;
  let botL = 0;
  for (let i = 0; i < n; i++) {
    const r = data[i * 4] / 255;
    const g = data[i * 4 + 1] / 255;
    const b = data[i * 4 + 2] / 255;
    const l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    lum[i] = l;
    sumL += l;
    if (i < n / 2) topL += l;
    else botL += l;
    sumWarm += r - b;
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const sat = max > 0 ? (max - min) / max : 0;
    sumSat += sat;
    if (max - min > 0.04) {
      let h: number;
      if (max === r) h = ((g - b) / (max - min)) % 6;
      else if (max === g) h = (b - r) / (max - min) + 2;
      else h = (r - g) / (max - min) + 4;
      const deg = (h * 60 + 360) % 360;
      hueHist[Math.floor(deg / 30) % 12] += sat * max;
    }
    const rg = r - g;
    const yb = 0.5 * (r + g) - b;
    rgSum += rg;
    ybSum += yb;
    rgSq += rg * rg;
    ybSq += yb * yb;
  }
  const luminance = sumL / n;
  let varL = 0;
  for (let i = 0; i < n; i++) varL += (lum[i] - luminance) ** 2;
  const contrast = clamp(Math.sqrt(varL / n) / 0.3);
  const rgMean = rgSum / n;
  const ybMean = ybSum / n;
  const colorfulness = clamp(
    (Math.sqrt(Math.max(0, rgSq / n - rgMean ** 2) + Math.max(0, ybSq / n - ybMean ** 2)) + 0.3 * Math.hypot(rgMean, ybMean)) / 0.5,
  );
  const hueTotal = hueHist.reduce((s, v) => s + v, 0);
  const hueHistogram = hueHist.map((v) => (hueTotal > 0 ? v / hueTotal : 0));
  let entropy = 0;
  for (const p of hueHistogram) if (p > 0) entropy -= p * Math.log(p);
  const hueSpread = hueTotal > 0 ? clamp(entropy / Math.log(12)) : 0;
  const dominantBin = hueHistogram.indexOf(Math.max(...hueHistogram));

  // gradientes (Sobel) e laplaciano
  let edgeCount = 0;
  let texAcc = 0;
  let gxAcc = 0;
  let gyAcc = 0;
  let ex = 0;
  let ey = 0;
  const grid = new Array(9).fill(0);
  const threshold = 0.18;
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const i = y * width + x;
      const gx = lum[i - width + 1] + 2 * lum[i + 1] + lum[i + width + 1] - lum[i - width - 1] - 2 * lum[i - 1] - lum[i + width - 1];
      const gy = lum[i + width - 1] + 2 * lum[i + width] + lum[i + width + 1] - lum[i - width - 1] - 2 * lum[i - width] - lum[i - width + 1];
      const mag = Math.hypot(gx, gy);
      texAcc += Math.abs(4 * lum[i] - lum[i - 1] - lum[i + 1] - lum[i - width] - lum[i + width]);
      if (mag > threshold) {
        edgeCount++;
        gxAcc += Math.abs(gx);
        gyAcc += Math.abs(gy);
        ex += x;
        ey += y;
        grid[Math.min(2, Math.floor((y / height) * 3)) * 3 + Math.min(2, Math.floor((x / width) * 3))]++;
      }
    }
  }
  const inner = Math.max(1, (width - 2) * (height - 2));
  const edgeDensity = clamp((edgeCount / inner) / 0.25);
  const texture = clamp(texAcc / inner / 0.12);
  const gridSum = grid.reduce((s, v) => s + v, 0);
  const edgeGrid = grid.map((v) => (gridSum > 0 ? v / gridSum : 1 / 9));
  let gridEntropy = 0;
  for (const p of edgeGrid) if (p > 0) gridEntropy -= p * Math.log(p);
  return {
    width,
    height,
    luminance,
    contrast,
    warmth: clamp((sumWarm / n) * 2.5, -1, 1),
    saturation: sumSat / n,
    colorfulness,
    hueHistogram,
    dominantHue: dominantBin * 30 + 15,
    hueSpread,
    texture,
    edgeDensity,
    edgeCenter: edgeCount ? { x: ex / edgeCount / width, y: ey / edgeCount / height } : { x: 0.5, y: 0.5 },
    edgeGrid,
    edgeSpread: gridSum > 0 ? clamp(gridEntropy / Math.log(9)) : 0,
    // gy grande = transições verticais de luminância = linhas horizontais
    orientation: gxAcc + gyAcc > 0 ? clamp((gyAcc - gxAcc) / (gxAcc + gyAcc), -1, 1) : 0,
    verticalBalance: (topL - botL) / (n / 2),
  };
}
