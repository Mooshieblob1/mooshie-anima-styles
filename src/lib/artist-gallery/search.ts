import type { ArtistSearchHit } from "./types.js";

export interface ParsedSearchQuery {
  raw: string;
  includeClauses: string[][];
  excludes: string[];
  isMultiClause: boolean;
}

export interface SearchMatchResult {
  matched: boolean;
  matchedAlias?: string;
  exactRank: number;
}

const OUTER_PAIRS: Array<[string, string]> = [
  ["(", ")"],
  ["[", "]"],
  ["{", "}"],
];

function stripMatchingOuterPair(text: string): string {
  let out = text.trim();
  let changed = true;
  while (changed) {
    changed = false;
    for (const [open, close] of OUTER_PAIRS) {
      if (out.startsWith(open) && out.endsWith(close) && out.length >= 2) {
        // Only strip when the opening bracket at index 0 closes at the end.
        let depth = 0;
        let matchesEnd = true;
        for (let i = 0; i < out.length - 1; i += 1) {
          if (out[i] === open) depth += 1;
          else if (out[i] === close) {
            depth -= 1;
            if (depth === 0) {
              matchesEnd = false;
              break;
            }
          }
        }
        if (matchesEnd) {
          out = out.slice(1, -1).trim();
          changed = true;
          break;
        }
      }
    }
  }
  return out;
}

/**
 * Normalize a user search token or pasted prompt tag by removing prompt weight
 * wrappers, escapes, `@` / `artist:` prefixes, and normalizing underscores.
 */
export function normalizeSearchTerm(raw: string): string {
  let text = raw.trim();
  if (!text) return "";

  text = text.replace(/\\/g, "");

  // Strip NovelAI weight wrappers such as "1.3::artist:dairi::".
  text = text.replace(/^-?\d+(?:\.\d+)?::/, "").replace(/::$/, "").trim();

  // Strip outer wrappers and trailing ":weight" iteratively for nested forms
  // like "((@ask \\(askzy\\):1.2))".
  for (let i = 0; i < 3; i += 1) {
    const prev = text;
    text = stripMatchingOuterPair(text);
    text = text.replace(/:\s*-?\d+(?:\.\d+)?$/, "").trim();
    text = stripMatchingOuterPair(text);
    if (text === prev) break;
  }

  text = text.toLowerCase();
  while (/^(?:artist:\s*|@+)/.test(text)) {
    text = text.replace(/^(?:artist:\s*|@+)/, "").trim();
  }
  return text.replace(/_/g, " ").replace(/\s+/g, " ").trim();
}

export function parseSearchQuery(raw: string): ParsedSearchQuery {
  const includeClauses: string[][] = [];
  const excludes: string[] = [];

  for (const segment of raw.split(/[,\n]+/)) {
    const trimmed = segment.trim();
    if (!trimmed) continue;

    const keptParts: string[] = [];
    for (const word of trimmed.split(/\s+/)) {
      if (word.startsWith("-") && word.length > 1) {
        const excluded = normalizeSearchTerm(word.slice(1));
        if (excluded) excludes.push(excluded);
      } else {
        keptParts.push(word);
      }
    }

    const joined = keptParts.join(" ").trim();
    if (!joined) continue;
    const normalized = normalizeSearchTerm(joined);
    if (!normalized) continue;
    const tokens = normalized.split(" ").filter(Boolean);
    if (tokens.length > 0) includeClauses.push(tokens);
  }

  return {
    raw,
    includeClauses,
    excludes,
    isMultiClause: includeClauses.length > 1,
  };
}

function candidateExactRank(candidates: string[], phrase: string, tokens: string[]): number {
  let best = -1;
  for (const cand of candidates) {
    if (!cand) continue;
    if (cand === phrase) return 2;
    if (cand.startsWith(phrase)) best = Math.max(best, 1);
    else if (cand.includes(phrase)) best = Math.max(best, 0);
  }
  if (best >= 0) return best;
  const combined = candidates.join(" ");
  return tokens.every((token) => combined.includes(token)) ? 0 : -1;
}

export function matchesSearchQuery(
  hit: ArtistSearchHit,
  parsed: ParsedSearchQuery,
  note?: string,
): SearchMatchResult {
  const tagClean = hit.tag.replace(/^@+/, "");
  const tagLower = tagClean.toLowerCase();
  const tagSpace = tagLower.replace(/_/g, " ");
  const slugLower = hit.slug.toLowerCase();
  const slugSpace = slugLower.replace(/_/g, " ");

  const primaryCandidates = [slugSpace, slugLower, tagSpace, tagLower];
  const aliasEntries = (hit.aliases ?? []).map((rawAlias) => {
    const clean = rawAlias.replace(/^@+/, "");
    const lower = clean.toLowerCase();
    return {
      display: clean.replace(/_/g, " "),
      candidates: [lower.replace(/_/g, " "), lower],
    };
  });
  const noteLower = note ? note.toLowerCase().replace(/_/g, " ") : "";

  if (parsed.excludes.length > 0) {
    const haystack = [
      ...primaryCandidates,
      ...aliasEntries.flatMap((a) => a.candidates),
      noteLower,
    ];
    for (const ex of parsed.excludes) {
      if (haystack.some((c) => c.includes(ex))) {
        return { matched: false, exactRank: 0 };
      }
    }
  }

  if (parsed.includeClauses.length === 0) {
    return { matched: true, exactRank: 0 };
  }

  let matched = false;
  let bestRank = 0;
  let matchedViaPrimary = false;
  let matchedAlias: string | undefined;

  for (const tokens of parsed.includeClauses) {
    const phrase = tokens.join(" ");
    const primaryRank = candidateExactRank(primaryCandidates, phrase, tokens);
    if (primaryRank >= 0) {
      matched = true;
      matchedViaPrimary = true;
      bestRank = Math.max(bestRank, primaryRank);
      continue;
    }

    let aliasMatched = false;
    for (const alias of aliasEntries) {
      const aliasRank = candidateExactRank(alias.candidates, phrase, tokens);
      if (aliasRank >= 0) {
        matched = true;
        aliasMatched = true;
        bestRank = Math.max(bestRank, aliasRank);
        if (!matchedAlias) matchedAlias = alias.display;
        break;
      }
    }
    if (aliasMatched) continue;

    if (
      noteLower &&
      (noteLower.includes(phrase) || tokens.every((token) => noteLower.includes(token)))
    ) {
      matched = true;
    }
  }

  if (!matched) return { matched: false, exactRank: 0 };
  return {
    matched: true,
    matchedAlias: matchedViaPrimary ? undefined : matchedAlias,
    exactRank: bestRank,
  };
}
