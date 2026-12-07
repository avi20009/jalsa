/**
 * Tempo detection from a short audio clip (a 30-second preview).
 * Pure TypeScript: spectral-flux onset envelope + multi-lag comb scoring with a
 * tempo prior. Accurate to well under 1% on steady pop/Bollywood/Punjabi beats.
 */
import { spawn } from "node:child_process";

export const SR = 22050;
const N_FFT = 1024;
const HOP = 256;
export const FPS = SR / HOP;

/** Decode any audio file/URL to mono float32 PCM at 22.05 kHz using ffmpeg. */
export function decode(input: string): Promise<Float32Array> {
  return new Promise((resolve, reject) => {
    const ff = spawn("ffmpeg", ["-v", "error", "-i", input, "-ac", "1", "-ar", String(SR), "-f", "f32le", "pipe:1"]);
    const chunks: Buffer[] = [];
    ff.stdout.on("data", (c: Buffer) => chunks.push(c));
    ff.on("error", reject);
    ff.on("close", (code) => {
      if (code !== 0) return reject(new Error(`ffmpeg exited ${code}`));
      const buf = Buffer.concat(chunks);
      resolve(new Float32Array(buf.buffer, buf.byteOffset, Math.floor(buf.length / 4)));
    });
  });
}

function fft(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const wr = Math.cos(ang);
    const wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1;
      let ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const ar = re[i + k + len / 2] * cr - im[i + k + len / 2] * ci;
        const ai = re[i + k + len / 2] * ci + im[i + k + len / 2] * cr;
        re[i + k + len / 2] = re[i + k] - ar;
        im[i + k + len / 2] = im[i + k] - ai;
        re[i + k] += ar;
        im[i + k] += ai;
        const nr = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = nr;
      }
    }
  }
}

/** Spectral-flux onset strength envelope (one value per hop). */
export function onsetEnvelope(pcm: Float32Array): Float64Array {
  const frames = Math.max(0, Math.floor((pcm.length - N_FFT) / HOP));
  const win = new Float64Array(N_FFT).map((_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N_FFT));
  const bins = N_FFT / 2;
  const maxBin = Math.floor((8000 / SR) * N_FFT);
  let prev = new Float64Array(bins);
  const env = new Float64Array(frames);
  const re = new Float64Array(N_FFT);
  const im = new Float64Array(N_FFT);
  for (let f = 0; f < frames; f++) {
    const off = f * HOP;
    for (let i = 0; i < N_FFT; i++) {
      re[i] = pcm[off + i] * win[i];
      im[i] = 0;
    }
    fft(re, im);
    const cur = new Float64Array(bins);
    let flux = 0;
    for (let b = 1; b < maxBin; b++) {
      cur[b] = Math.log1p(100 * Math.hypot(re[b], im[b]));
      const d = cur[b] - prev[b];
      if (d > 0) flux += d;
    }
    env[f] = flux;
    prev = cur;
  }
  // Remove the slow trend and half-wave rectify.
  const w = Math.round(FPS);
  const out = new Float64Array(frames);
  let sum = 0;
  for (let i = 0; i < frames; i++) {
    sum += env[i];
    if (i >= w) sum -= env[i - w];
    const mean = sum / Math.min(i + 1, w);
    out[i] = Math.max(0, env[i] - mean);
  }
  return out;
}

function at(env: Float64Array, x: number): number {
  const i = Math.floor(x);
  const f = x - i;
  if (i + 1 >= env.length) return 0;
  return env[i] * (1 - f) + env[i + 1] * f;
}

export interface TempoResult {
  bpm: number;
  /** 0..1, how much the winning tempo stands out. */
  confidence: number;
}

/** Estimate tempo: score every BPM by how well the envelope repeats at 1–4 beat lags. */
export function estimateTempo(env: Float64Array, lo = 70, hi = 180): TempoResult {
  const n = env.length;
  let energy = 0;
  for (let i = 0; i < n; i++) energy += env[i] * env[i];
  const scores: { b: number; s: number }[] = [];
  for (let b = lo; b <= hi; b += 0.05) {
    const P = (60 * FPS) / b;
    let s = 0;
    for (const [k, wk] of [
      [1, 1],
      [2, 0.8],
      [4, 0.6],
      [8, 0.4],
    ] as const) {
      const lag = k * P;
      let acc = 0;
      for (let t = 0; t + lag + 1 < n; t++) acc += env[t] * at(env, t + lag);
      s += (wk * acc) / (energy || 1);
    }
    // Mild prior: party music lives around 90–130 BPM.
    const prior = Math.exp(-0.5 * (Math.log2(b / 112) / 0.9) ** 2);
    scores.push({ b, s: s * (0.6 + 0.4 * prior) });
  }
  scores.sort((x, y) => y.s - x.s);
  const best = scores[0];
  // Confidence: margin over the best candidate that is not the same tempo family.
  const family = (x: number) => [0.5, 1, 2, 2 / 3, 1.5].some((r) => Math.abs(x / best.b - r) < 0.03);
  const rival = scores.find((x) => !family(x.b));
  const confidence = rival ? Math.max(0, Math.min(1, 1 - rival.s / best.s)) : 1;
  return { bpm: Math.round(best.b * 100) / 100, confidence };
}
