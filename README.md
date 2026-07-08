# AI Semantic Relevance Filter (SRF)

**AST-based context pruner for AI / LLMs.** SRF sits between your prompt and the model. It reads your source files, builds a dependency graph, figures out which code your prompt actually touches, and rewrites everything else down to bare signatures — so you spend tokens on the code that matters, not on 50 lines of crypto you're not changing.

No embeddings. No vector DB. No blind chunk-splitting that cuts functions in half. Pure structural analysis with real parsers, running locally in milliseconds.

```
srf --prompt "Change the Pix flow in PaymentGateway" --files "./src/payment.ts"
```

Input:

```ts
export class PaymentGateway {
  public validateCredentials() {
    // 50 lines of complex cryptography...
  }
  public async processPix(amount: number) {
    const status = await bankAPI.trigger(amount);
    return status;
  }
}
```

Output (only `processPix` is impacted):

```ts
export class PaymentGateway {
  public validateCredentials(): boolean {
    // ... [SRF OMITTED FOR TOKEN ECONOMY]
  }
  public async processPix(amount: number): Promise<PaymentStatus> {
    const status = await bankAPI.trigger(amount);
    return status;
  }
}
```

Imports stay. Signatures stay (types survive for the model). Irrelevant bodies vanish. The tree is still valid TypeScript.

---

## Why not just RAG?

| Blind RAG (vector chunks) | SRF (structural) |
|---|---|
| Splits mid-function on token boundaries | Never breaks a syntactic unit |
| Returns "similar-looking" text | Returns code the prompt actually reaches |
| Loses type/signature context | Preserves imports + full signatures |
| Non-deterministic | Deterministic, same input → same output |

---

## How it works

Three modules, one pass:

1. **Dependency Graph Engine** (`src/matcher.ts` + `src/pruner.ts`) — parses each file with [`ts-morph`](https://ts-morph.com) (real AST, no regex) and maps classes, methods, functions, and their intra-file call edges.
2. **Semantic Intent Matcher** (`src/matcher.ts`) — a lightweight hybrid match (exact identifier mention + ≥50% camelCase word-part overlap) crosses your prompt against graph nodes to pick the *critical* seed set.
3. **AST Pruner** (`src/pruner.ts`) — the optimizer. Keeps the seed set, transitively keeps everything the seed *calls locally* (so the impacted code stays reachable), and empties every other body with `// ... [SRF OMITTED FOR TOKEN ECONOMY]`.

The assembled prompt (user instructions + pruned context) is printed to **stdout**; diagnostics (matched nodes, token estimate, timing) go to **stderr** so you can pipe the clean output straight to an LLM.

---

## Install

```bash
npm install          # or pnpm install
npm run build        # compiles to dist/, exposes the `srf` bin
```

Run without building (dev):

```bash
npx tsx bin/srf.ts --prompt "..." --files "src/a.ts,src/b.ts"
```

---

## CLI

```
srf --prompt "<intent>" --files "<a.ts,b.ts>" [--config srf.config.json]

  -p, --prompt   The change request / intent (drives what stays expanded)
  -f, --files    Comma-separated source files to include as context
  -c, --config   Path to srf.config.json (default: ./srf.config.json)
  -h, --help     Show help
```

Pipe to a model, e.g.:

```bash
srf -p "add idempotency to processPix" -f src/payment.ts > context.txt
```

---

## Configuration — `srf.config.json`

```json
{
  "targetLanguage": "typescript",
  "maxContextTokens": 4000,
  "ignorePatterns": ["**/node_modules/**", "**/dist/**", "**/*.test.ts"]
}
```

- **targetLanguage** — `typescript` or `javascript` (drives the output code-fence).
- **maxContextTokens** — soft ceiling; SRF warns on stderr if the assembled context exceeds it.
- **ignorePatterns** — files matching these are never pulled into context.

---

## Guarantees

- **Zero blind cuts.** The syntax tree stays valid after pruning — a body is either whole or a single omission comment, never a truncated fragment.
- **Local & fast.** No external/AI calls for the pruning itself. The sample runs in ~35ms; the design target is <1.5s per file.
- **Deterministic.** Same prompt + same files → identical output.

---

## Programmatic use

```ts
import { runSrf } from "ai-semantic-relevance-filter";

const out = runSrf({
  prompt: "Change the Pix flow in PaymentGateway",
  files: ["src/payment.ts"],
});

console.log(out.prompt);          // ready-to-send optimized prompt
console.log(out.matched);         // ["PaymentGateway", "processPix"]
console.log(out.estimatedTokens); // 260
```

---

## Status

MVP — TypeScript / JavaScript. Roadmap: Python (via tree-sitter), cross-file transitive graph expansion, and a `--stdin` streaming mode.

MIT.
