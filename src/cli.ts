import { loadConfig } from "./config.js";
import { runSrf } from "./index.js";

interface ParsedArgs {
  prompt?: string;
  files: string[];
  config?: string;
  help: boolean;
}

function parseArgs(argv: string[]): ParsedArgs {
  const parsed: ParsedArgs = { files: [], help: false };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    switch (arg) {
      case "--prompt":
      case "-p":
        parsed.prompt = argv[++i];
        break;
      case "--files":
      case "-f":
        // Accept comma-separated or space-separated (repeatable) file lists.
        parsed.files.push(
          ...(argv[++i] ?? "")
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean)
        );
        break;
      case "--config":
      case "-c":
        parsed.config = argv[++i];
        break;
      case "--help":
      case "-h":
        parsed.help = true;
        break;
      default:
        // Bare arguments after flags are treated as files.
        if (arg && !arg.startsWith("-")) parsed.files.push(arg);
    }
  }
  return parsed;
}

const USAGE = `
Semantic Relevance Filter (srf)
Prune code context for LLMs: keep signatures, expose only impacted bodies.

Usage:
  srf --prompt "<intent>" --files "<a.ts,b.ts>" [--config srf.config.json]

Options:
  -p, --prompt   The change request / intent (drives what stays expanded).
  -f, --files    Comma-separated source files to include as context.
  -c, --config   Path to srf.config.json (default: ./srf.config.json).
  -h, --help     Show this help.

Output:
  The optimized prompt is written to stdout (pipe it to your LLM).
  Diagnostics (matched nodes, token estimate, timing) go to stderr.

Example:
  srf --prompt "Change the Pix flow in PaymentGateway" --files "./src/payment.ts"
`;

export function runCli(argv: string[]): void {
  const args = parseArgs(argv);

  if (args.help || !args.prompt || args.files.length === 0) {
    process.stderr.write(USAGE + "\n");
    process.exit(args.help ? 0 : 1);
  }

  const config = loadConfig(args.config ?? "srf.config.json");
  const out = runSrf({ prompt: args.prompt!, files: args.files, config });

  // Optimized prompt -> stdout (clean, pipe-able).
  process.stdout.write(out.prompt + "\n");

  // Diagnostics -> stderr.
  const stats = [
    "",
    "[srf] " + "-".repeat(48),
    `[srf] matched nodes : ${out.matched.length ? out.matched.join(", ") : "(none)"}`,
    `[srf] est. tokens   : ${out.estimatedTokens} / ${config.maxContextTokens}` +
      (out.overBudget ? "  ** OVER BUDGET **" : ""),
    `[srf] elapsed       : ${out.elapsedMs}ms`,
    "",
  ];
  process.stderr.write(stats.join("\n"));
}
