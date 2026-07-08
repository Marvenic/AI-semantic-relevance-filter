import { existsSync, readFileSync } from "node:fs";

export interface SrfConfig {
  /** Target language. MVP focuses on typescript / javascript. */
  targetLanguage: "typescript" | "javascript";
  /** Soft ceiling for the assembled context. A warning is emitted if exceeded. */
  maxContextTokens: number;
  /** Glob-ish patterns whose files are never pruned into context. */
  ignorePatterns: string[];
}

export const DEFAULT_CONFIG: SrfConfig = {
  targetLanguage: "typescript",
  maxContextTokens: 4000,
  ignorePatterns: ["**/node_modules/**", "**/dist/**", "**/*.test.ts"],
};

/**
 * Loads srf.config.json if present, merging over defaults.
 * Never throws: a malformed file falls back to defaults.
 */
export function loadConfig(path = "srf.config.json"): SrfConfig {
  if (!existsSync(path)) return { ...DEFAULT_CONFIG };
  try {
    const parsed = JSON.parse(readFileSync(path, "utf-8"));
    return { ...DEFAULT_CONFIG, ...parsed };
  } catch {
    process.stderr.write(`[srf] warning: could not parse ${path}, using defaults\n`);
    return { ...DEFAULT_CONFIG };
  }
}

/** Cheap heuristic token estimate (~4 chars/token), good enough for budgeting. */
export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

/**
 * Splits an identifier into lowercase word parts:
 * processPix -> [process, pix]; validate_credentials -> [validate, credentials]
 */
export function splitIdentifier(id: string): string[] {
  return id
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[_\-]+/g, " ")
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);
}

/** Converts a naturalistic ignore pattern into a RegExp for quick path matching. */
export function isIgnored(filePath: string, patterns: string[]): boolean {
  const normalized = filePath.replace(/\\/g, "/");
  return patterns.some((p) => {
    const re = new RegExp(
      "^" +
        p
          .replace(/[.+^${}()|[\]\\]/g, "\\$&")
          .replace(/\*\*/g, "::GLOBSTAR::")
          .replace(/\*/g, "[^/]*")
          .replace(/::GLOBSTAR::/g, ".*") +
        "$"
    );
    return re.test(normalized);
  });
}
