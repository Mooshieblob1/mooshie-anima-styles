import type { ArtistSearchHit } from "./types.js";

export interface ExtractedImagePrompt {
  rawPrompt: string;
  negativePrompt?: string;
  sourceFormat: string;
}

export interface InspectedArtistMatch {
  hit: ArtistSearchHit;
  weight: number;
  rawToken: string;
  matchedViaAlias?: string;
  explicit: boolean;
}

export interface PromptInspectResult {
  matches: InspectedArtistMatch[];
  totalTokens: number;
}

const PNG_SIG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

const NON_ARTIST_TAGS = new Set<string>([
  "1girl",
  "2girls",
  "multiple girls",
  "1boy",
  "2boys",
  "1other",
  "solo",
  "highres",
  "absurdres",
  "masterpiece",
  "best quality",
  "good quality",
  "normal quality",
  "low quality",
  "worst quality",
  "newest",
  "recent",
  "mid",
  "early",
  "old",
  "safe",
  "sensitive",
  "nsfw",
  "explicit",
  "anime",
  "portrait",
  "smile",
  "blush",
  "open mouth",
  "looking at viewer",
  "long hair",
  "short hair",
  "blue eyes",
  "red eyes",
  "outdoors",
  "indoors",
  "blue sky",
  "simple background",
  "white background",
  "cowboy shot",
  "upper body",
  "full body",
  "standing",
  "sitting",
  "school",
  "serafuku",
  "dress",
  "shirt",
  "skirt",
  "hat",
  "gloves",
  "plant",
  "rain",
  "street",
  "umbrella",
  "year 2024",
  "year 2025",
  "score 9",
  "score 8",
  "score 7",
  "score 6",
  "score 5",
]);

function readUint32BE(bytes: Uint8Array, offset: number): number {
  return (
    ((bytes[offset] << 24) |
      (bytes[offset + 1] << 16) |
      (bytes[offset + 2] << 8) |
      bytes[offset + 3]) >>>
    0
  );
}

function readUint32LE(bytes: Uint8Array, offset: number): number {
  return (
    (bytes[offset] |
      (bytes[offset + 1] << 8) |
      (bytes[offset + 2] << 16) |
      (bytes[offset + 3] << 24)) >>>
    0
  );
}

function decodeUtf8(bytes: Uint8Array): string {
  return new TextDecoder("utf-8", { fatal: false }).decode(bytes);
}

function decodeLatin1(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i += 1) {
    out += String.fromCharCode(bytes[i]);
  }
  return out;
}

async function inflateBytes(data: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream === "undefined") {
    throw new Error("DecompressionStream unavailable");
  }
  const copy = new Uint8Array(data.byteLength);
  copy.set(data);
  for (const format of ["deflate", "deflate-raw"] as const) {
    try {
      const stream = new Blob([copy]).stream().pipeThrough(new DecompressionStream(format));
      const ab = await new Response(stream).arrayBuffer();
      return new Uint8Array(ab);
    } catch {
      // Try fallback format
    }
  }
  throw new Error("Failed to inflate compressed chunk");
}

function extractFromA1111Text(text: string, sourceFormat: string): ExtractedImagePrompt | null {
  const trimmed = text.trim();
  if (!trimmed) return null;

  const negMatch = trimmed.match(/\r?\nNegative prompt:\s*/i);
  const stepsMatch = trimmed.match(/\r?\nSteps:\s*\d+/i);

  if (negMatch && negMatch.index !== undefined) {
    const rawPrompt = trimmed.slice(0, negMatch.index).trim();
    const afterNeg = trimmed.slice(negMatch.index + negMatch[0].length);
    const negSteps = afterNeg.match(/\r?\nSteps:\s*\d+/i);
    const negativePrompt = (
      negSteps && negSteps.index !== undefined ? afterNeg.slice(0, negSteps.index) : afterNeg
    ).trim();
    if (rawPrompt) {
      return {
        rawPrompt,
        negativePrompt: negativePrompt || undefined,
        sourceFormat,
      };
    }
  }

  if (stepsMatch && stepsMatch.index !== undefined) {
    const rawPrompt = trimmed.slice(0, stepsMatch.index).trim();
    if (rawPrompt) return { rawPrompt, sourceFormat };
  }

  return null;
}

function collectNodeText(node: Record<string, unknown> | undefined): string[] {
  if (!node) return [];
  const inputs = node.inputs as Record<string, unknown> | undefined;
  if (!inputs || typeof inputs !== "object") return [];
  const out: string[] = [];
  for (const key of ["text", "text_g", "text_l", "positive", "prompt"]) {
    const val = inputs[key];
    if (typeof val === "string" && val.trim()) {
      out.push(val.trim());
    }
  }
  return out;
}

function resolveRefTexts(
  graph: Record<string, Record<string, unknown>>,
  ref: unknown,
  visited = new Set<string>(),
): string[] {
  if (!Array.isArray(ref) || ref.length < 1) return [];
  const nodeId = String(ref[0]);
  if (visited.has(nodeId)) return [];
  visited.add(nodeId);
  const node = graph[nodeId];
  if (!node || typeof node !== "object") return [];

  const direct = collectNodeText(node);
  if (direct.length > 0) return direct;

  const inputs = node.inputs as Record<string, unknown> | undefined;
  if (!inputs || typeof inputs !== "object") return [];
  const nested: string[] = [];
  for (const val of Object.values(inputs)) {
    if (Array.isArray(val) && val.length >= 2) {
      nested.push(...resolveRefTexts(graph, val, visited));
    }
  }
  return nested;
}

function extractFromComfyPromptJson(
  text: string,
  sourceFormat = "ComfyUI / MooshieUI PNG",
): ExtractedImagePrompt | null {
  try {
    const parsed = JSON.parse(text) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    const graph = parsed as Record<string, Record<string, unknown>>;
    const entries = Object.values(graph);
    if (entries.length === 0) return null;

    const positives: string[] = [];
    const negatives: string[] = [];

    // Prefer tracing sampler positive/negative references when present.
    for (const node of entries) {
      if (!node || typeof node !== "object") continue;
      const cls = String(node.class_type ?? "");
      const inputs = node.inputs as Record<string, unknown> | undefined;
      if (!inputs || typeof inputs !== "object") continue;
      if (/sampler|guider/i.test(cls) || ("positive" in inputs && "negative" in inputs)) {
        if ("positive" in inputs) positives.push(...resolveRefTexts(graph, inputs.positive));
        if ("negative" in inputs) negatives.push(...resolveRefTexts(graph, inputs.negative));
      }
    }

    if (positives.length === 0) {
      for (const node of entries) {
        if (!node || typeof node !== "object") continue;
        const cls = String(node.class_type ?? "");
        const meta = node._meta as Record<string, unknown> | undefined;
        const title = String(meta?.title ?? "");
        const isTextNode =
          /CLIPTextEncode|Anima|Prompt|Text/i.test(cls) ||
          /positive|negative|prompt/i.test(title);
        if (!isTextNode) continue;

        const texts = collectNodeText(node);
        if (texts.length === 0) continue;
        if (/neg/i.test(title)) negatives.push(...texts);
        else positives.push(...texts);
      }
    }

    const uniqPos = [...new Set(positives)].filter(Boolean);
    const uniqNeg = [...new Set(negatives)].filter(Boolean);
    if (uniqPos.length === 0) return null;

    return {
      rawPrompt: uniqPos.join(", "),
      negativePrompt: uniqNeg.length > 0 ? uniqNeg.join(", ") : undefined,
      sourceFormat,
    };
  } catch {
    return null;
  }
}

function extractFromNovelAiComment(
  commentText: string,
  descriptionText?: string,
  sourceFormat = "NovelAI PNG",
): ExtractedImagePrompt | null {
  try {
    const parsed = JSON.parse(commentText) as Record<string, unknown> | null;
    if (parsed && typeof parsed === "object") {
      const v4 = parsed.v4_prompt as { caption?: { base_caption?: unknown } } | undefined;
      const v4Neg = parsed.v4_negative_prompt as { caption?: { base_caption?: unknown } } | undefined;
      const pos =
        typeof v4?.caption?.base_caption === "string"
          ? v4.caption.base_caption.trim()
          : typeof parsed.prompt === "string"
            ? parsed.prompt.trim()
            : "";
      const neg =
        typeof v4Neg?.caption?.base_caption === "string"
          ? v4Neg.caption.base_caption.trim()
          : typeof parsed.uc === "string"
            ? parsed.uc.trim()
            : "";
      if (pos) {
        return {
          rawPrompt: pos,
          negativePrompt: neg || undefined,
          sourceFormat,
        };
      }
    }
  } catch {
    // Comment was not JSON
  }

  if (descriptionText && descriptionText.trim()) {
    return {
      rawPrompt: descriptionText.trim(),
      sourceFormat,
    };
  }
  return null;
}

function extractFromComfyWorkflowJson(
  text: string,
  sourceFormat = "ComfyUI Workflow PNG",
): ExtractedImagePrompt | null {
  try {
    const parsed = JSON.parse(text) as { nodes?: Array<Record<string, unknown>> } | null;
    if (!parsed || !Array.isArray(parsed.nodes)) return null;
    const positives: string[] = [];
    const negatives: string[] = [];
    for (const node of parsed.nodes) {
      const type = String(node.type ?? "");
      const title = String(node.title ?? "");
      if (!/CLIPTextEncode|Prompt|Text/i.test(type) && !/prompt/i.test(title)) continue;
      const widgets = Array.isArray(node.widgets_values) ? node.widgets_values : [];
      const firstStr = widgets.find((w): w is string => typeof w === "string" && w.trim().length > 0);
      if (!firstStr) continue;
      if (/neg/i.test(title)) negatives.push(firstStr.trim());
      else positives.push(firstStr.trim());
    }
    if (positives.length === 0) return null;
    return {
      rawPrompt: [...new Set(positives)].join(", "),
      negativePrompt: negatives.length > 0 ? [...new Set(negatives)].join(", ") : undefined,
      sourceFormat,
    };
  } catch {
    return null;
  }
}

function extractFromTextBlob(text: string, sourceFormat: string): ExtractedImagePrompt | null {
  const cleaned = text.replace(/\u0000+/g, "\n").trim();
  if (!cleaned) return null;

  const a1111 = extractFromA1111Text(cleaned, sourceFormat);
  if (a1111) return a1111;

  // Scan for embedded JSON blocks (ComfyUI prompt or NovelAI Comment)
  for (let i = 0; i < cleaned.length; i += 1) {
    if (cleaned[i] !== "{") continue;
    const slice = cleaned.slice(i);
    if (slice.includes('"class_type"')) {
      const end = slice.lastIndexOf("}");
      if (end > 0) {
        const comfy = extractFromComfyPromptJson(slice.slice(0, end + 1), sourceFormat);
        if (comfy) return comfy;
      }
    }
    if (slice.includes('"v4_prompt"') || slice.includes('"prompt"')) {
      const end = slice.lastIndexOf("}");
      if (end > 0) {
        const nai = extractFromNovelAiComment(slice.slice(0, end + 1), undefined, sourceFormat);
        if (nai) return nai;
      }
    }
    break;
  }

  const xmpDesc = cleaned.match(/<dc:description>[\s\S]*?<rdf:li[^>]*>([\s\S]*?)<\/rdf:li>/i);
  if (xmpDesc?.[1]?.trim()) {
    const inner = xmpDesc[1].trim();
    return extractFromA1111Text(inner, sourceFormat) ?? { rawPrompt: inner, sourceFormat };
  }

  return null;
}

async function parsePngMetadata(bytes: Uint8Array): Promise<ExtractedImagePrompt | null> {
  const chunks = new Map<string, string>();
  let pos = 8;

  while (pos + 12 <= bytes.length) {
    const len = readUint32BE(bytes, pos);
    const type = decodeLatin1(bytes.subarray(pos + 4, pos + 8));
    const dataStart = pos + 8;
    const dataEnd = dataStart + len;
    if (dataEnd + 4 > bytes.length) break;
    const data = bytes.subarray(dataStart, dataEnd);

    if (type === "tEXt") {
      const nul = data.indexOf(0);
      if (nul > 0) {
        const key = decodeLatin1(data.subarray(0, nul));
        const val = decodeUtf8(data.subarray(nul + 1));
        chunks.set(key, val);
      }
    } else if (type === "zTXt") {
      const nul = data.indexOf(0);
      if (nul > 0 && nul + 2 <= data.length) {
        const key = decodeLatin1(data.subarray(0, nul));
        try {
          const inflated = await inflateBytes(data.subarray(nul + 2));
          chunks.set(key, decodeUtf8(inflated));
        } catch {
          // Ignore malformed compressed text
        }
      }
    } else if (type === "iTXt") {
      const nul1 = data.indexOf(0);
      if (nul1 > 0 && nul1 + 3 <= data.length) {
        const key = decodeLatin1(data.subarray(0, nul1));
        const compFlag = data[nul1 + 1];
        let cursor = nul1 + 3; // skip compFlag + compMethod
        const nulLang = data.indexOf(0, cursor);
        if (nulLang >= 0) {
          cursor = nulLang + 1;
          const nulTrans = data.indexOf(0, cursor);
          if (nulTrans >= 0) {
            cursor = nulTrans + 1;
            const textBytes = data.subarray(cursor);
            try {
              const raw = compFlag === 1 ? await inflateBytes(textBytes) : textBytes;
              chunks.set(key, decodeUtf8(raw));
            } catch {
              // Ignore malformed compressed iTXt
            }
          }
        }
      }
    } else if (type === "IEND") {
      break;
    }

    pos = dataEnd + 4;
  }

  const promptChunk = chunks.get("prompt");
  if (promptChunk) {
    const comfy = extractFromComfyPromptJson(promptChunk, "ComfyUI / MooshieUI PNG");
    if (comfy) return comfy;
  }

  const parametersChunk = chunks.get("parameters");
  if (parametersChunk) {
    const a1111 = extractFromA1111Text(parametersChunk, "A1111 / Forge PNG");
    if (a1111) return a1111;
    if (parametersChunk.trim()) {
      return { rawPrompt: parametersChunk.trim(), sourceFormat: "A1111 / Forge PNG" };
    }
  }

  const commentChunk = chunks.get("Comment");
  const descChunk = chunks.get("Description");
  if (commentChunk || descChunk) {
    const nai = extractFromNovelAiComment(commentChunk ?? "", descChunk, "NovelAI PNG");
    if (nai) return nai;
  }

  const workflowChunk = chunks.get("workflow");
  if (workflowChunk) {
    const wf = extractFromComfyWorkflowJson(workflowChunk, "ComfyUI Workflow PNG");
    if (wf) return wf;
  }

  for (const val of chunks.values()) {
    const detected = extractFromTextBlob(val, "PNG Metadata");
    if (detected) return detected;
  }

  return null;
}

function decodeUtf16ExifChunks(data: Uint8Array): string[] {
  const texts: string[] = [];
  const marker = [0x55, 0x4e, 0x49, 0x43, 0x4f, 0x44, 0x45, 0x00]; // "UNICODE\0"
  for (let i = 0; i <= data.length - marker.length; i += 1) {
    let matched = true;
    for (let k = 0; k < marker.length; k += 1) {
      if (data[i + k] !== marker[k]) {
        matched = false;
        break;
      }
    }
    if (!matched) continue;
    const payload = data.subarray(i + marker.length);
    // Check endianness heuristic: UTF-16BE has leading 0x00 on ASCII chars, UTF-16LE has trailing 0x00
    const isBe = payload.length >= 2 && payload[0] === 0 && payload[1] !== 0;
    try {
      const dec = new TextDecoder(isBe ? "utf-16be" : "utf-16le", { fatal: false });
      const str = dec.decode(payload).replace(/\u0000.*$/s, "").trim();
      if (str) texts.push(str);
    } catch {
      // Ignore invalid UTF-16 block
    }
  }
  return texts;
}

function parseWebpMetadata(bytes: Uint8Array): ExtractedImagePrompt | null {
  let pos = 12;
  const blobs: string[] = [];
  while (pos + 8 <= bytes.length) {
    const tag = decodeLatin1(bytes.subarray(pos, pos + 4));
    const size = readUint32LE(bytes, pos + 4);
    const dataStart = pos + 8;
    const dataEnd = Math.min(bytes.length, dataStart + size);
    const data = bytes.subarray(dataStart, dataEnd);
    if (tag === "EXIF" || tag === "XMP ") {
      blobs.push(...decodeUtf16ExifChunks(data));
      blobs.push(decodeUtf8(data));
    }
    pos = dataStart + size + (size & 1);
  }
  for (const blob of blobs) {
    const found = extractFromTextBlob(blob, "WebP Metadata");
    if (found) return found;
  }
  return null;
}

function parseJpegMetadata(bytes: Uint8Array): ExtractedImagePrompt | null {
  let pos = 2;
  const blobs: string[] = [];
  while (pos + 4 <= bytes.length) {
    if (bytes[pos] !== 0xff) break;
    const marker = bytes[pos + 1];
    if (marker === 0xd9 || marker === 0xda) break; // EOI or SOS
    if (marker === 0x00 || (marker >= 0xd0 && marker <= 0xd8)) {
      pos += 2;
      continue;
    }
    const len = (bytes[pos + 2] << 8) | bytes[pos + 3];
    if (len < 2 || pos + 2 + len > bytes.length) break;
    const data = bytes.subarray(pos + 4, pos + 2 + len);
    if (marker === 0xe1 || marker === 0xfe) {
      blobs.push(...decodeUtf16ExifChunks(data));
      blobs.push(decodeUtf8(data));
    }
    pos += 2 + len;
  }
  for (const blob of blobs) {
    const found = extractFromTextBlob(blob, "JPEG Metadata");
    if (found) return found;
  }
  return null;
}

export async function extractPromptFromImageBytes(
  bytes: Uint8Array,
  mimeOrName = "",
): Promise<ExtractedImagePrompt | null> {
  if (bytes.length >= 8 && PNG_SIG.every((b, i) => bytes[i] === b)) {
    return parsePngMetadata(bytes);
  }

  if (
    bytes.length >= 12 &&
    decodeLatin1(bytes.subarray(0, 4)) === "RIFF" &&
    decodeLatin1(bytes.subarray(8, 12)) === "WEBP"
  ) {
    return parseWebpMetadata(bytes);
  }

  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xd8) {
    return parseJpegMetadata(bytes);
  }

  const lower = mimeOrName.toLowerCase();
  if (lower.endsWith(".png")) return parsePngMetadata(bytes);
  if (lower.endsWith(".webp")) return parseWebpMetadata(bytes);
  if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return parseJpegMetadata(bytes);

  return null;
}

function stripOuterWrapper(
  text: string,
  open: string,
  close: string,
): { stripped: boolean; inner: string } {
  if (!text.startsWith(open) || !text.endsWith(close) || text.length < 2) {
    return { stripped: false, inner: text };
  }
  let depth = 0;
  for (let i = 0; i < text.length - 1; i += 1) {
    if (text[i] === open) depth += 1;
    else if (text[i] === close) {
      depth -= 1;
      if (depth === 0) return { stripped: false, inner: text };
    }
  }
  return { stripped: true, inner: text.slice(1, -1).trim() };
}

function parseTokenAndWeight(rawToken: string): {
  norm: string;
  weight: number;
  explicit: boolean;
} {
  let text = rawToken.trim().replace(/\\/g, "");
  let weight = 1;
  let explicit = false;

  const checkExplicitPrefix = (s: string) => {
    const t = s.trim();
    if (t.startsWith("@") || /^artist:\s*/i.test(t)) explicit = true;
  };
  checkExplicitPrefix(text);

  // NovelAI weight syntax: 1.4::artist:dairi::
  const naiMatch = text.match(/^(-?\d+(?:\.\d+)?)::(.*?)::$/);
  if (naiMatch) {
    const w = Number(naiMatch[1]);
    if (Number.isFinite(w)) weight = w;
    text = naiMatch[2].trim();
    checkExplicitPrefix(text);
  }

  // Standard SD/Comfy weight syntax with nesting: ((tag)), [tag], (tag:1.3)
  let parenDepth = 0;
  let bracketDepth = 0;
  for (let i = 0; i < 6; i += 1) {
    const prev = text;
    const p = stripOuterWrapper(text, "(", ")");
    if (p.stripped) {
      text = p.inner;
      checkExplicitPrefix(text);
      const colonWeight = text.match(/^(.*?):\s*(-?\d+(?:\.\d+)?)$/);
      if (colonWeight) {
        const w = Number(colonWeight[2]);
        if (Number.isFinite(w) && weight === 1) weight = w;
        text = colonWeight[1].trim();
        checkExplicitPrefix(text);
      } else {
        parenDepth += 1;
      }
      continue;
    }

    const b = stripOuterWrapper(text, "[", "]");
    if (b.stripped) {
      text = b.inner;
      checkExplicitPrefix(text);
      bracketDepth += 1;
      continue;
    }

    const c = stripOuterWrapper(text, "{", "}");
    if (c.stripped) {
      text = c.inner;
      checkExplicitPrefix(text);
      continue;
    }

    const bareWeight = text.match(/^(.*?):\s*(-?\d+(?:\.\d+)?)$/);
    if (bareWeight && weight === 1) {
      const w = Number(bareWeight[2]);
      if (Number.isFinite(w)) {
        weight = w;
        text = bareWeight[1].trim();
        checkExplicitPrefix(text);
      }
    }

    if (text === prev) break;
  }

  if (weight === 1 && (parenDepth > 0 || bracketDepth > 0)) {
    weight = Math.pow(1.1, parenDepth) * Math.pow(0.9, bracketDepth);
  }

  weight = Math.max(0.2, Math.min(2.5, Math.round(weight * 10) / 10));

  let body = text.toLowerCase().trim();
  while (/^(?:artist:\s*|@+)/.test(body)) {
    explicit = true;
    body = body.replace(/^(?:artist:\s*|@+)/, "").trim();
  }

  const norm = body.replace(/_/g, " ").replace(/\s+/g, " ").trim();
  return { norm, weight, explicit };
}

function normalizeTagKey(raw: string): string {
  return raw
    .replace(/^@+/, "")
    .toLowerCase()
    .replace(/_/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function extractArtistsFromPrompt(
  promptText: string,
  allEntries: ReadonlyArray<ArtistSearchHit>,
): PromptInspectResult {
  const byTag = new Map<string, ArtistSearchHit>();
  const bySlug = new Map<string, ArtistSearchHit>();
  const byAlias = new Map<string, { hit: ArtistSearchHit; aliasDisplay: string }>();
  const byExplicitBaseAlias = new Map<string, { hit: ArtistSearchHit; aliasDisplay: string }>();

  const scoreOf = (h: ArtistSearchHit) => (h.belowThreshold ? 0 : h.postCount);

  for (const hit of allEntries) {
    const tagKey = normalizeTagKey(hit.tag);
    const existingTag = byTag.get(tagKey);
    if (!existingTag || scoreOf(hit) > scoreOf(existingTag)) {
      byTag.set(tagKey, hit);
    }

    const slugKey = hit.slug.toLowerCase();
    const slugSpace = slugKey.replace(/_/g, " ");
    for (const sk of [slugKey, slugSpace]) {
      const existingSlug = bySlug.get(sk);
      if (!existingSlug || scoreOf(hit) > scoreOf(existingSlug)) {
        bySlug.set(sk, hit);
      }
    }

    for (const alias of hit.aliases ?? []) {
      const aKey = normalizeTagKey(alias);
      if (!aKey) continue;
      const aliasDisplay = alias.replace(/^@+/, "").replace(/_/g, " ");
      const existingAlias = byAlias.get(aKey);
      if (!existingAlias || scoreOf(hit) > scoreOf(existingAlias.hit)) {
        byAlias.set(aKey, { hit, aliasDisplay });
      }
      const baseKey = aKey.replace(/\s*\([^)]+\)$/, "").trim();
      if (baseKey && baseKey !== aKey) {
        const existingBase = byExplicitBaseAlias.get(baseKey);
        if (!existingBase || scoreOf(hit) > scoreOf(existingBase.hit)) {
          byExplicitBaseAlias.set(baseKey, { hit, aliasDisplay });
        }
      }
    }
  }

  const matchMap = new Map<string, InspectedArtistMatch>();

  const recordCandidate = (rawToken: string, norm: string, weight: number, explicit: boolean) => {
    if (!norm) return;
    if (!explicit && (norm.length < 3 || NON_ARTIST_TAGS.has(norm))) return;

    let hit: ArtistSearchHit | undefined = byTag.get(norm) ?? bySlug.get(norm);
    let matchedViaAlias: string | undefined;

    if (!hit) {
      const aliasHit = byAlias.get(norm) ?? (explicit ? byExplicitBaseAlias.get(norm) : undefined);
      if (aliasHit) {
        hit = aliasHit.hit;
        matchedViaAlias = aliasHit.aliasDisplay;
      }
    }

    if (!hit) return;

    const existing = matchMap.get(hit.slug);
    if (!existing) {
      matchMap.set(hit.slug, { hit, weight, rawToken, matchedViaAlias, explicit });
    } else {
      if (explicit && !existing.explicit) existing.explicit = true;
      if (Math.abs(existing.weight - 1) < 0.05 && Math.abs(weight - 1) >= 0.05) {
        existing.weight = weight;
      }
    }
  };

  const segments = promptText
    .split(/[,\n;]+/)
    .map((s) => s.trim())
    .filter(Boolean);

  for (const seg of segments) {
    const parsed = parseTokenAndWeight(seg);
    const beforeCount = matchMap.size;
    recordCandidate(seg, parsed.norm, parsed.weight, parsed.explicit);

    // Check sentence-delimited fragments (e.g. "@nel-zel formula. A girl...")
    if (matchMap.size === beforeCount && /[.!?]\s+/.test(seg)) {
      for (const frag of seg.split(/[.!?]+(?:\s+|$)/)) {
        const fTrim = frag.trim();
        if (!fTrim) continue;
        const sub = parseTokenAndWeight(fTrim);
        recordCandidate(fTrim, sub.norm, sub.weight, sub.explicit);
      }
    }

    // Also extract explicit @artist / artist:tag spans inside prose segments.
    if (matchMap.size === beforeCount || seg.includes(" ")) {
      const explicitRegex = /(?:^|[\s([{"'])((?:\(-?\d*\.?\d*::)?(?:@|artist:)[^\s,.;!?"']+?(?::\s*-?\d+(?:\.\d+)?|::)?[)\]}]*)/gi;
      for (const m of seg.matchAll(explicitRegex)) {
        let span = m[1].replace(/[.!?]+$/, "");
        while (span.endsWith(")") && countChar(span, ")") > countChar(span, "(")) {
          span = span.slice(0, -1);
        }
        const sub = parseTokenAndWeight(span);
        recordCandidate(span, sub.norm, sub.weight, true);
      }
    }
  }

  return {
    matches: [...matchMap.values()],
    totalTokens: segments.length,
  };
}

function countChar(text: string, ch: string): number {
  let count = 0;
  for (let i = 0; i < text.length; i += 1) {
    if (text[i] === ch) count += 1;
  }
  return count;
}
