import type { MixerItem } from "./types.js";

export type CopyPreset = "anima" | "artist_prefix" | "novelai" | "danbooru" | "bare";

export interface CopyFormatOptions {
  preset: CopyPreset;
  prefix: "@" | "artist:" | "";
  underscores: boolean;
  escapeParens: boolean;
  trailingComma: boolean;
  weightSyntax: "paren" | "novelai";
}

export const COPY_PRESETS: Record<
  CopyPreset,
  { label: string; hint: string; options: CopyFormatOptions }
> = {
  anima: {
    label: "Anima (@artist,)",
    hint: "@artist name,",
    options: {
      preset: "anima",
      prefix: "@",
      underscores: false,
      escapeParens: true,
      trailingComma: true,
      weightSyntax: "paren",
    },
  },
  artist_prefix: {
    label: "Artist prefix",
    hint: "artist:artist name,",
    options: {
      preset: "artist_prefix",
      prefix: "artist:",
      underscores: false,
      escapeParens: true,
      trailingComma: true,
      weightSyntax: "paren",
    },
  },
  novelai: {
    label: "NovelAI",
    hint: "1.3::artist:artist name::",
    options: {
      preset: "novelai",
      prefix: "artist:",
      underscores: false,
      escapeParens: false,
      trailingComma: true,
      weightSyntax: "novelai",
    },
  },
  danbooru: {
    label: "Danbooru raw",
    hint: "artist_name",
    options: {
      preset: "danbooru",
      prefix: "",
      underscores: true,
      escapeParens: false,
      trailingComma: false,
      weightSyntax: "paren",
    },
  },
  bare: {
    label: "Plain name",
    hint: "artist name,",
    options: {
      preset: "bare",
      prefix: "",
      underscores: false,
      escapeParens: true,
      trailingComma: true,
      weightSyntax: "paren",
    },
  },
};

export const DEFAULT_COPY_FORMAT: CopyFormatOptions = { ...COPY_PRESETS.anima.options };

const STORAGE_KEY = "copyFormat";

function resolveCopyFormat(opts?: Partial<CopyFormatOptions>): CopyFormatOptions {
  return {
    ...DEFAULT_COPY_FORMAT,
    ...opts,
  };
}

function formatWeightNumber(weight: number): string {
  const rounded = Math.round(weight * 10) / 10;
  return rounded.toFixed(1).replace(/\.0$/, "");
}

export function formatBaseTag(tag: string, opts?: Partial<CopyFormatOptions>): string {
  const resolved = resolveCopyFormat(opts);
  let body = tag.trim().replace(/^@+/, "");
  body = resolved.underscores ? body.replace(/\s+/g, "_") : body.replace(/_/g, " ");
  if (resolved.escapeParens) {
    body = body.replace(/[()]/g, "\\$&");
  }
  return `${resolved.prefix}${body}`;
}

export function formatCopiedTag(tag: string, opts?: Partial<CopyFormatOptions>): string {
  const resolved = resolveCopyFormat(opts);
  const base = formatBaseTag(tag, resolved);
  return resolved.trailingComma ? `${base},` : base;
}

export function formatWeightedTag(
  tag: string,
  weight: number,
  opts?: Partial<CopyFormatOptions>,
): string {
  const resolved = resolveCopyFormat(opts);
  const base = formatBaseTag(tag, resolved);
  const rounded = Math.round(weight * 10) / 10;
  if (!Number.isFinite(rounded) || Math.abs(rounded - 1) < 0.05) {
    return base;
  }
  const wStr = formatWeightNumber(rounded);
  return resolved.weightSyntax === "novelai" ? `${wStr}::${base}::` : `(${base}:${wStr})`;
}

export function formatStyleMix(
  items: Pick<MixerItem, "tag" | "weight">[],
  opts?: Partial<CopyFormatOptions>,
): string {
  if (items.length === 0) return "";
  const resolved = resolveCopyFormat(opts);
  const formatted = items.map((item) => formatWeightedTag(item.tag, item.weight, resolved)).join(", ");
  return resolved.trailingComma ? `${formatted},` : formatted;
}

export function loadCopyFormat(): CopyFormatOptions {
  if (typeof localStorage === "undefined") return { ...DEFAULT_COPY_FORMAT };
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_COPY_FORMAT };
    const parsed = JSON.parse(raw) as Partial<CopyFormatOptions> | null;
    if (!parsed || typeof parsed !== "object") return { ...DEFAULT_COPY_FORMAT };
    const preset: CopyPreset =
      parsed.preset && parsed.preset in COPY_PRESETS ? parsed.preset : DEFAULT_COPY_FORMAT.preset;
    const base = COPY_PRESETS[preset].options;
    return {
      preset,
      prefix: parsed.prefix === "@" || parsed.prefix === "artist:" || parsed.prefix === "" ? parsed.prefix : base.prefix,
      underscores: typeof parsed.underscores === "boolean" ? parsed.underscores : base.underscores,
      escapeParens: typeof parsed.escapeParens === "boolean" ? parsed.escapeParens : base.escapeParens,
      trailingComma: typeof parsed.trailingComma === "boolean" ? parsed.trailingComma : base.trailingComma,
      weightSyntax: parsed.weightSyntax === "novelai" || parsed.weightSyntax === "paren" ? parsed.weightSyntax : base.weightSyntax,
    };
  } catch {
    return { ...DEFAULT_COPY_FORMAT };
  }
}

export function saveCopyFormat(opts: CopyFormatOptions): void {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(opts));
  } catch {
    // Ignore storage quota or privacy-mode errors.
  }
}
