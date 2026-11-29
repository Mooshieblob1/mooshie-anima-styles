import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";

const CDN_BASE = "https://cdn.mooshieblob.com";
const CACHE_PATH = path.resolve(".tmp/style-index-cache/vectors-v1.json");
const RESIZE_W = 64;
const RESIZE_H = 80;
const GRID_COLS = 4;
const GRID_ROWS = 5;
const FACETS = [
  "muted",
  "pastel",
  "vibrant",
  "dark",
  "warm",
  "cool",
  "high-contrast",
  "soft",
  "cel",
  "painterly",
];

function parseArgs(argv) {
  const opts = {
    minPosts: 500,
    limit: 0,
    concurrency: 16,
    neighbors: 10,
    out: path.resolve("public/style-index.json"),
    manifestUrl: `${CDN_BASE}/20260425_anima_all_artists/indices/manifest.json`,
  };
  for (const arg of argv) {
    if (arg === "--all") opts.minPosts = 0;
    else if (arg.startsWith("--min-posts=")) opts.minPosts = Math.max(0, Number(arg.slice(12)) || 0);
    else if (arg.startsWith("--limit=")) opts.limit = Math.max(0, Number(arg.slice(8)) || 0);
    else if (arg.startsWith("--concurrency=")) opts.concurrency = Math.max(1, Number(arg.slice(14)) || 16);
    else if (arg.startsWith("--neighbors=")) opts.neighbors = Math.max(1, Number(arg.slice(12)) || 10);
    else if (arg.startsWith("--out=")) opts.out = path.resolve(arg.slice(6));
    else if (arg.startsWith("--manifest=")) opts.manifestUrl = arg.slice(11);
  }
  return opts;
}

async function fetchJson(url) {
  const res = await fetch(url, { headers: { "user-agent": "mooshie-anima-style-indexer/1.0" } });
  if (!res.ok) throw new Error(`${url} returned ${res.status}`);
  return res.json();
}

async function fetchBufferWithRetry(url) {
  let lastErr = null;
  for (let attempt = 1; attempt <= 4; attempt += 1) {
    try {
      const res = await fetch(url, { headers: { "user-agent": "mooshie-anima-style-indexer/1.0" } });
      if (!res.ok) throw new Error(`${url} returned ${res.status}`);
      return Buffer.from(await res.arrayBuffer());
    } catch (err) {
      lastErr = err;
      await new Promise((resolve) => setTimeout(resolve, 250 * attempt));
    }
  }
  throw lastErr;
}

function percentileFromHist(hist, total, q) {
  const target = Math.max(0, Math.min(total - 1, Math.floor(total * q)));
  let acc = 0;
  for (let b = 0; b < hist.length; b += 1) {
    acc += hist[b];
    if (acc > target) return b / (hist.length - 1);
  }
  return 1;
}

function percentile(sortedAsc, q) {
  if (sortedAsc.length === 0) return 0;
  const idx = Math.max(0, Math.min(sortedAsc.length - 1, Math.floor((sortedAsc.length - 1) * q)));
  return sortedAsc[idx];
}

function round4(n) {
  return Math.round(n * 10000) / 10000;
}

async function extractImageFeatures(buf) {
  const { data, info } = await sharp(buf)
    .resize(RESIZE_W, RESIZE_H, { fit: "fill" })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const w = info.width;
  const h = info.height;
  const n = w * h;

  const luma = new Float32Array(n);
  const rg = new Float32Array(n);
  const yb = new Float32Array(n);
  const histL = new Uint32Array(256);
  const histS = new Uint32Array(256);
  const colorBins = new Uint32Array(216);

  let sumL = 0;
  let sumL2 = 0;
  let darkCount = 0;
  let brightCount = 0;
  let sumS = 0;
  let lowSatCount = 0;
  let sumWarmth = 0;
  let sumTint = 0;

  for (let i = 0; i < n; i += 1) {
    const p = i * 3;
    const r = data[p] / 255;
    const g = data[p + 1] / 255;
    const b = data[p + 2] / 255;

    const l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    const mx = Math.max(r, g, b);
    const mn = Math.min(r, g, b);
    const s = mx === 0 ? 0 : (mx - mn) / mx;

    luma[i] = l;
    rg[i] = r - g;
    yb[i] = (r + g) * 0.5 - b;

    sumL += l;
    sumL2 += l * l;
    if (l < 0.25) darkCount += 1;
    if (l > 0.8) brightCount += 1;
    sumS += s;
    if (s < 0.12) lowSatCount += 1;
    sumWarmth += r - b;
    sumTint += g - (r + b) * 0.5;

    histL[Math.min(255, Math.floor(l * 255))] += 1;
    histS[Math.min(255, Math.floor(s * 255))] += 1;

    const ri = Math.min(5, Math.floor(r * 6));
    const gi = Math.min(5, Math.floor(g * 6));
    const bi = Math.min(5, Math.floor(b * 6));
    colorBins[ri * 36 + gi * 6 + bi] += 1;
  }

  const meanL = sumL / n;
  const stdL = Math.sqrt(Math.max(0, sumL2 / n - meanL * meanL));
  const p10L = percentileFromHist(histL, n, 0.1);
  const p90L = percentileFromHist(histL, n, 0.9);
  const contrast = p90L - p10L;
  const darkRatio = darkCount / n;
  const brightRatio = brightCount / n;
  const meanS = sumS / n;
  const p90S = percentileFromHist(histS, n, 0.9);
  const lowSatRatio = lowSatCount / n;
  const warmth = sumWarmth / n;
  const tint = sumTint / n;

  let colorEntropy = 0;
  for (let b = 0; b < 216; b += 1) {
    const count = colorBins[b];
    if (count > 0) {
      const prob = count / n;
      colorEntropy -= prob * Math.log2(prob);
    }
  }

  const cellW = w / GRID_COLS;
  const cellH = h / GRID_ROWS;
  const cellCount = GRID_COLS * GRID_ROWS;
  const cellL = new Float64Array(cellCount);
  const cellRG = new Float64Array(cellCount);
  const cellYB = new Float64Array(cellCount);
  const cellEdge = new Float64Array(cellCount);
  const cellN = new Uint32Array(cellCount);

  let sumEdge = 0;
  let strongEdgeCount = 0;
  let midTextureCount = 0;
  let flatCount = 0;

  for (let y = 0; y < h; y += 1) {
    const ym1 = Math.max(0, y - 1);
    const yp1 = Math.min(h - 1, y + 1);
    const row = Math.min(GRID_ROWS - 1, Math.floor(y / cellH));
    for (let x = 0; x < w; x += 1) {
      const xm1 = Math.max(0, x - 1);
      const xp1 = Math.min(w - 1, x + 1);
      const col = Math.min(GRID_COLS - 1, Math.floor(x / cellW));

      const tl = luma[ym1 * w + xm1];
      const tc = luma[ym1 * w + x];
      const tr = luma[ym1 * w + xp1];
      const ml = luma[y * w + xm1];
      const mr = luma[y * w + xp1];
      const bl = luma[yp1 * w + xm1];
      const bc = luma[yp1 * w + x];
      const br = luma[yp1 * w + xp1];

      const gx = -tl + tr - 2 * ml + 2 * mr - bl + br;
      const gy = -tl - 2 * tc - tr + bl + 2 * bc + br;
      const mag = Math.hypot(gx, gy) * 0.25;

      sumEdge += mag;
      if (mag > 0.28) strongEdgeCount += 1;
      if (mag >= 0.04 && mag <= 0.22) midTextureCount += 1;
      if (mag < 0.03) flatCount += 1;

      const idx = y * w + x;
      const cIdx = row * GRID_COLS + col;
      cellL[cIdx] += luma[idx];
      cellRG[cIdx] += rg[idx];
      cellYB[cIdx] += yb[idx];
      cellEdge[cIdx] += mag;
      cellN[cIdx] += 1;
    }
  }

  const spatial = [];
  for (let c = 0; c < cellCount; c += 1) {
    const cnt = cellN[c] || 1;
    spatial.push(
      round4(cellL[c] / cnt),
      round4(cellRG[c] / cnt),
      round4(cellYB[c] / cnt),
      round4(cellEdge[c] / cnt),
    );
  }

  return {
    meanL: round4(meanL),
    stdL: round4(stdL),
    p10L: round4(p10L),
    p90L: round4(p90L),
    contrast: round4(contrast),
    darkRatio: round4(darkRatio),
    brightRatio: round4(brightRatio),
    meanS: round4(meanS),
    p90S: round4(p90S),
    lowSatRatio: round4(lowSatRatio),
    warmth: round4(warmth),
    tint: round4(tint),
    edgeMean: round4(sumEdge / n),
    strongEdgeRatio: round4(strongEdgeCount / n),
    midTextureRatio: round4(midTextureCount / n),
    flatRatio: round4(flatCount / n),
    colorEntropy: round4(colorEntropy),
    spatial,
  };
}

async function loadVectorCache() {
  if (!existsSync(CACHE_PATH)) return {};
  try {
    return JSON.parse(await readFile(CACHE_PATH, "utf8"));
  } catch {
    return {};
  }
}

async function saveVectorCache(cache) {
  await mkdir(path.dirname(CACHE_PATH), { recursive: true });
  await writeFile(CACHE_PATH, JSON.stringify(cache));
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const manifest = await fetchJson(opts.manifestUrl);
  const baseDir = opts.manifestUrl.slice(0, opts.manifestUrl.lastIndexOf("/") + 1);
  const search = await fetchJson(baseDir + manifest.searchIndex.path);

  const seenSlugs = new Set();
  const candidates = [];
  const sortedSearch = [...search].sort(
    (a, b) => (b.belowThreshold ? 0 : b.postCount) - (a.belowThreshold ? 0 : a.postCount) || a.slug.localeCompare(b.slug),
  );
  for (const hit of sortedSearch) {
    if (!hit.hasImage || !hit.imageId || seenSlugs.has(hit.slug)) continue;
    const count = hit.belowThreshold ? 0 : hit.postCount;
    if (opts.minPosts > 0 && (hit.belowThreshold || count < opts.minPosts)) continue;
    seenSlugs.add(hit.slug);
    candidates.push(hit);
    if (opts.limit > 0 && candidates.length >= opts.limit) break;
  }

  console.log(`Target artists: ${candidates.length} (minPosts=${opts.minPosts}, limit=${opts.limit || "none"})`);
  const vectorCache = await loadVectorCache();
  let cacheHits = 0;
  let downloaded = 0;
  let failures = 0;
  let unsaved = 0;
  let saveChain = Promise.resolve();

  const records = new Array(candidates.length);
  let cursor = 0;
  let done = 0;

  async function worker() {
    while (cursor < candidates.length) {
      const idx = cursor;
      cursor += 1;
      const hit = candidates[idx];
      const cached = vectorCache[hit.imageId];
      if (cached && Array.isArray(cached.spatial) && cached.spatial.length === 80) {
        records[idx] = { hit, feat: cached };
        cacheHits += 1;
      } else {
        const url = `${manifest.imageBaseUrl}/${manifest.releasePrefix}/images/${hit.imageId}.avif`;
        try {
          const buf = await fetchBufferWithRetry(url);
          const feat = await extractImageFeatures(buf);
          vectorCache[hit.imageId] = feat;
          records[idx] = { hit, feat };
          downloaded += 1;
          unsaved += 1;
          if (unsaved >= 250) {
            unsaved = 0;
            const snapshot = { ...vectorCache };
            saveChain = saveChain.then(() => saveVectorCache(snapshot));
          }
        } catch (err) {
          failures += 1;
          console.warn(`Failed ${hit.slug} (${hit.imageId}): ${err instanceof Error ? err.message : err}`);
        }
      }
      done += 1;
      if (done % 200 === 0 || done === candidates.length) {
        console.log(`Processed ${done}/${candidates.length} (cached=${cacheHits}, downloaded=${downloaded}, failures=${failures})`);
      }
    }
  }

  await Promise.all(Array.from({ length: Math.min(opts.concurrency, candidates.length) }, worker));
  await saveChain;
  if (downloaded > 0) await saveVectorCache(vectorCache);

  const valid = records.filter(Boolean);
  if (valid.length === 0) {
    throw new Error("No valid artist feature vectors extracted.");
  }

  const statValues = (key) => valid.map((r) => r.feat[key]).sort((a, b) => a - b);
  const sMeanL = statValues("meanL");
  const sMeanS = statValues("meanS");
  const sP90S = statValues("p90S");
  const sLowSatRatio = statValues("lowSatRatio");
  const sContrast = statValues("contrast");
  const sDarkRatio = statValues("darkRatio");
  const sWarmth = statValues("warmth");
  const sStrongEdge = statValues("strongEdgeRatio");
  const sFlatRatio = statValues("flatRatio");
  const sMidTexture = statValues("midTextureRatio");
  const sColorEntropy = statValues("colorEntropy");

  const thresholds = {
    meanL_p20: percentile(sMeanL, 0.2),
    meanL_p70: percentile(sMeanL, 0.7),
    meanS_p14: percentile(sMeanS, 0.14),
    meanS_p40: percentile(sMeanS, 0.4),
    meanS_p78: percentile(sMeanS, 0.78),
    p90S_p70: percentile(sP90S, 0.7),
    lowSat_p92: percentile(sLowSatRatio, 0.92),
    contrast_p22: percentile(sContrast, 0.22),
    contrast_p60: percentile(sContrast, 0.6),
    contrast_p80: percentile(sContrast, 0.8),
    darkRatio_p75: percentile(sDarkRatio, 0.75),
    warmth_p20: percentile(sWarmth, 0.2),
    warmth_p80: percentile(sWarmth, 0.8),
    strongEdge_p40: percentile(sStrongEdge, 0.4),
    strongEdge_p60: percentile(sStrongEdge, 0.6),
    flat_p45: percentile(sFlatRatio, 0.45),
    flat_p75: percentile(sFlatRatio, 0.75),
    midTex_p72: percentile(sMidTexture, 0.72),
    entropy_p40: percentile(sColorEntropy, 0.4),
    entropy_p72: percentile(sColorEntropy, 0.72),
  };

  const facetCounts = Object.fromEntries(FACETS.map((f) => [f, 0]));
  const facetIdx = Object.fromEntries(FACETS.map((f, i) => [f, i]));

  const globalDims = (f) => [
    f.meanL,
    f.stdL,
    f.contrast,
    f.darkRatio,
    f.meanS,
    f.p90S,
    f.warmth,
    f.tint,
    f.strongEdgeRatio,
    f.colorEntropy,
  ];
  const DIM_COUNT = 90;
  const rawVectors = valid.map(({ feat }) => [...globalDims(feat), ...feat.spatial]);

  const means = new Float64Array(DIM_COUNT);
  const stds = new Float64Array(DIM_COUNT);
  for (const vec of rawVectors) {
    for (let d = 0; d < DIM_COUNT; d += 1) means[d] += vec[d];
  }
  for (let d = 0; d < DIM_COUNT; d += 1) means[d] /= rawVectors.length;
  for (const vec of rawVectors) {
    for (let d = 0; d < DIM_COUNT; d += 1) {
      const diff = vec[d] - means[d];
      stds[d] += diff * diff;
    }
  }
  for (let d = 0; d < DIM_COUNT; d += 1) {
    stds[d] = Math.sqrt(stds[d] / rawVectors.length) || 1;
  }

  const embeddings = rawVectors.map((vec) => {
    const emb = new Float32Array(DIM_COUNT);
    let norm2 = 0;
    for (let d = 0; d < DIM_COUNT; d += 1) {
      const weight = d < 10 ? 2.5 : 1.0;
      const val = ((vec[d] - means[d]) / stds[d]) * weight;
      emb[d] = val;
      norm2 += val * val;
    }
    const invNorm = norm2 > 0 ? 1 / Math.sqrt(norm2) : 0;
    for (let d = 0; d < DIM_COUNT; d += 1) emb[d] *= invNorm;
    return emb;
  });

  const items = {};
  for (let i = 0; i < valid.length; i += 1) {
    const { hit, feat } = valid[i];
    const isMuted = feat.meanS < thresholds.meanS_p14 || feat.lowSatRatio > thresholds.lowSat_p92;
    const assigned = [];
    if (isMuted) assigned.push("muted");
    if (feat.meanL > thresholds.meanL_p70 && feat.meanS < thresholds.meanS_p40 && feat.contrast < thresholds.contrast_p60) {
      assigned.push("pastel");
    }
    if (!isMuted && feat.meanS > thresholds.meanS_p78 && feat.p90S > thresholds.p90S_p70) {
      assigned.push("vibrant");
    }
    if (feat.meanL < thresholds.meanL_p20 && feat.darkRatio > thresholds.darkRatio_p75) {
      assigned.push("dark");
    }
    if (feat.warmth > thresholds.warmth_p80) {
      assigned.push("warm");
    }
    if (feat.warmth < thresholds.warmth_p20) {
      assigned.push("cool");
    }
    if (feat.contrast > thresholds.contrast_p80 && feat.strongEdgeRatio > thresholds.strongEdge_p60) {
      assigned.push("high-contrast");
    }
    if (feat.contrast < thresholds.contrast_p22 && feat.strongEdgeRatio < thresholds.strongEdge_p40) {
      assigned.push("soft");
    }
    if (feat.flatRatio > thresholds.flat_p75 && feat.colorEntropy < thresholds.entropy_p40) {
      assigned.push("cel");
    }
    if (feat.midTextureRatio > thresholds.midTex_p72 && feat.colorEntropy > thresholds.entropy_p72 && feat.flatRatio < thresholds.flat_p45) {
      assigned.push("painterly");
    }

    for (const f of assigned) facetCounts[f] += 1;

    const embA = embeddings[i];
    const top = [];
    let minTopScore = -Infinity;
    for (let j = 0; j < valid.length; j += 1) {
      if (i === j) continue;
      const embB = embeddings[j];
      let dot = 0;
      for (let d = 0; d < DIM_COUNT; d += 1) dot += embA[d] * embB[d];
      if (top.length < opts.neighbors) {
        top.push({ slug: valid[j].hit.slug, score: dot });
        if (top.length === opts.neighbors) {
          top.sort((a, b) => b.score - a.score);
          minTopScore = top[top.length - 1].score;
        }
      } else if (dot > minTopScore) {
        top[top.length - 1] = { slug: valid[j].hit.slug, score: dot };
        top.sort((a, b) => b.score - a.score);
        minTopScore = top[top.length - 1].score;
      }
    }
    if (top.length < opts.neighbors) top.sort((a, b) => b.score - a.score);

    items[hit.slug] = {
      f: assigned.map((f) => facetIdx[f]),
      n: top.map((item) => item.slug),
    };
  }

  const output = {
    version: 1,
    releasePrefix: manifest.releasePrefix,
    minPosts: opts.minPosts,
    indexedCount: valid.length,
    facets: FACETS,
    items,
  };

  await mkdir(path.dirname(opts.out), { recursive: true });
  const serialized = JSON.stringify(output);
  await writeFile(opts.out, serialized, "utf8");

  const samples = ["dairi", "ebifurya", "qp_flapper"].map((slug) => ({
    slug,
    facets: items[slug]?.f.map((idx) => FACETS[idx]) ?? null,
    neighbors5: items[slug]?.n.slice(0, 5) ?? null,
  }));

  console.log(
    JSON.stringify(
      {
        out: opts.out,
        bytes: Buffer.byteLength(serialized, "utf8"),
        indexedCount: valid.length,
        facetCounts,
        samples,
      },
      null,
      2,
    ),
  );
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
