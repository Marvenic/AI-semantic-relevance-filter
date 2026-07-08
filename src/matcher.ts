import { SourceFile } from "ts-morph";
import { splitIdentifier } from "./config.js";

export interface GraphNode {
  name: string;
  kind: "class" | "method" | "function";
  filePath: string;
  className?: string;
}

/** Extracts the addressable nodes (classes, methods, functions) from a file. */
export function extractNodes(sf: SourceFile): GraphNode[] {
  const nodes: GraphNode[] = [];
  const filePath = sf.getFilePath();

  for (const cls of sf.getClasses()) {
    const className = cls.getName();
    if (className) nodes.push({ name: className, kind: "class", filePath });
    for (const m of cls.getMethods()) {
      nodes.push({ name: m.getName(), kind: "method", filePath, className });
    }
    for (const a of cls.getGetAccessors()) {
      nodes.push({ name: a.getName(), kind: "method", filePath, className });
    }
    for (const a of cls.getSetAccessors()) {
      nodes.push({ name: a.getName(), kind: "method", filePath, className });
    }
    for (const p of cls.getProperties()) {
      const init = p.getInitializer();
      if (init && /=>|function/.test(init.getText().slice(0, 40))) {
        nodes.push({ name: p.getName(), kind: "method", filePath, className });
      }
    }
  }

  for (const fn of sf.getFunctions()) {
    const n = fn.getName();
    if (n) nodes.push({ name: n, kind: "function", filePath });
  }

  return nodes;
}

/** Tokenizes the prompt into a bag of lowercase words, including camelCase splits. */
function tokenizePrompt(prompt: string): Set<string> {
  const raw = prompt.split(/[^A-Za-z0-9]+/).filter(Boolean);
  const tokens = new Set<string>();
  for (const word of raw) {
    tokens.add(word.toLowerCase());
    for (const part of splitIdentifier(word)) tokens.add(part);
  }
  return tokens;
}

/**
 * Lightweight semantic intent matcher (hybrid: exact-name + token overlap).
 *
 * Returns the set of unit NAMES to keep. A node is kept when:
 *  - the prompt mentions its identifier verbatim, OR
 *  - at least half of its identifier's word parts appear in the prompt.
 *
 * No embeddings, no external calls: fully deterministic and local.
 */
export function matchIntent(prompt: string, nodes: GraphNode[]): Set<string> {
  const promptLower = prompt.toLowerCase();
  const tokens = tokenizePrompt(prompt);
  const keep = new Set<string>();

  for (const node of nodes) {
    const nameLower = node.name.toLowerCase();

    // 1. Exact identifier mention.
    if (nameLower.length > 2 && promptLower.includes(nameLower)) {
      keep.add(node.name);
      continue;
    }

    // 2. Word-part overlap (>= 50% of the identifier's parts appear).
    const parts = splitIdentifier(node.name);
    if (parts.length === 0) continue;
    const hits = parts.filter((p) => p.length > 2 && tokens.has(p)).length;
    if (hits > 0 && hits / parts.length >= 0.5) {
      keep.add(node.name);
    }
  }

  return keep;
}
