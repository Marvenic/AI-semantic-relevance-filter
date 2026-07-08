import { resolve } from "node:path";
import { existsSync } from "node:fs";
import { Project } from "ts-morph";
import { DEFAULT_CONFIG, estimateTokens, isIgnored, SrfConfig } from "./config.js";
import { extractNodes, matchIntent } from "./matcher.js";
import { pruneSourceFile, PruneResult } from "./pruner.js";

export interface SrfInput {
  prompt: string;
  files: string[];
  config?: SrfConfig;
}

export interface SrfOutput {
  /** The final, ready-to-send optimized prompt. */
  prompt: string;
  files: PruneResult[];
  matched: string[];
  estimatedTokens: number;
  overBudget: boolean;
  elapsedMs: number;
}

const LANG_FENCE: Record<string, string> = {
  typescript: "ts",
  javascript: "js",
};

/**
 * Core pipeline: parse -> build dependency graph -> match intent -> prune.
 * Returns the assembled optimized prompt plus diagnostics. Purely local,
 * no network / LLM calls, designed to complete well under 1.5s per file.
 */
export function runSrf(input: SrfInput, now: number = Date.now()): SrfOutput {
  const config = input.config ?? DEFAULT_CONFIG;
  const project = new Project({
    skipAddingFilesFromTsConfig: true,
    compilerOptions: { allowJs: true },
  });

  const sources = [];
  for (const file of input.files) {
    const abs = resolve(file);
    if (!existsSync(abs)) {
      process.stderr.write(`[srf] skip (not found): ${file}\n`);
      continue;
    }
    if (isIgnored(abs, config.ignorePatterns)) {
      process.stderr.write(`[srf] skip (ignored): ${file}\n`);
      continue;
    }
    sources.push(project.addSourceFileAtPath(abs));
  }

  // 1. Dependency-graph nodes across every source file.
  const nodes = sources.flatMap((sf) => extractNodes(sf));

  // 2. Semantic intent match -> critical unit names.
  const seed = matchIntent(input.prompt, nodes);

  // 3. Prune each file down to signatures + impacted bodies.
  const results = sources.map((sf) => pruneSourceFile(sf, seed));

  const promptText = assemblePrompt(input.prompt, results, config);
  const estimatedTokens = estimateTokens(promptText);

  return {
    prompt: promptText,
    files: results,
    matched: [...seed],
    estimatedTokens,
    overBudget: estimatedTokens > config.maxContextTokens,
    elapsedMs: Date.now() - now,
  };
}

/** Assembles the final LLM-ready prompt from user instructions + pruned code. */
function assemblePrompt(userPrompt: string, results: PruneResult[], config: SrfConfig): string {
  const fence = LANG_FENCE[config.targetLanguage] ?? "";
  const lines: string[] = [];

  lines.push("### TASK");
  lines.push(userPrompt.trim());
  lines.push("");
  lines.push("### CONTEXT (pruned by Semantic Relevance Filter)");
  lines.push(
    "Only code relevant to the task is expanded. Bodies marked " +
      "`[SRF OMITTED FOR TOKEN ECONOMY]` were intentionally removed; " +
      "their signatures remain for type context."
  );
  lines.push("");

  for (const r of results) {
    lines.push(`// FILE: ${relativeish(r.filePath)}`);
    lines.push("```" + fence);
    lines.push(r.code.trimEnd());
    lines.push("```");
    lines.push("");
  }

  return lines.join("\n");
}

function relativeish(abs: string): string {
  const cwd = process.cwd().replace(/\\/g, "/");
  const norm = abs.replace(/\\/g, "/");
  return norm.startsWith(cwd) ? "." + norm.slice(cwd.length) : norm;
}
