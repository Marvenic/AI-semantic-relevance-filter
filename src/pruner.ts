import { Node, SourceFile, SyntaxKind } from "ts-morph";

export const OMIT_COMMENT = "// ... [SRF OMITTED FOR TOKEN ECONOMY]";

export interface PruneResult {
  filePath: string;
  code: string;
  kept: string[];
  omitted: string[];
}

/**
 * A prunable code unit: any function-like node whose body we can empty.
 * `node` is intentionally loose-typed because ts-morph exposes getBody /
 * setBodyText across several unrelated declaration classes.
 */
interface Unit {
  name: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  node: any;
}

/** Collects every function-like unit whose body can be stubbed. */
function collectUnits(sf: SourceFile): Unit[] {
  const units: Unit[] = [];

  for (const cls of sf.getClasses()) {
    for (const ctor of cls.getConstructors()) units.push({ name: "constructor", node: ctor });
    for (const m of cls.getMethods()) units.push({ name: m.getName(), node: m });
    for (const a of cls.getGetAccessors()) units.push({ name: a.getName(), node: a });
    for (const a of cls.getSetAccessors()) units.push({ name: a.getName(), node: a });
    // Arrow / function-expression class properties: `processPix = () => {...}`
    for (const p of cls.getProperties()) {
      const init = p.getInitializer();
      if (init && (Node.isArrowFunction(init) || Node.isFunctionExpression(init))) {
        units.push({ name: p.getName(), node: init });
      }
    }
  }

  for (const fn of sf.getFunctions()) {
    const n = fn.getName();
    if (n) units.push({ name: n, node: fn });
  }

  for (const vd of sf.getVariableDeclarations()) {
    const init = vd.getInitializer();
    if (init && (Node.isArrowFunction(init) || Node.isFunctionExpression(init))) {
      units.push({ name: vd.getName(), node: init });
    }
  }

  return units;
}

/**
 * Dependency-graph expansion (intra-file, transitive closure of calls).
 *
 * Starting from the intent-matched seed, walk each kept unit's body and pull in
 * every other local unit it references. This keeps the code that is *directly
 * impacted* by the target reachable, without dragging in unrelated units.
 */
function expandKeep(units: Unit[], seed: Set<string>): Set<string> {
  const localNames = new Set(units.map((u) => u.name));
  const keep = new Set(seed);
  const queue = [...seed];

  while (queue.length) {
    const current = queue.pop()!;
    const unit = units.find((u) => u.name === current);
    if (!unit) continue;
    const scope = unit.node.getBody?.() ?? unit.node;
    if (!scope?.getDescendantsOfKind) continue;
    for (const id of scope.getDescendantsOfKind(SyntaxKind.Identifier)) {
      const name = id.getText();
      if (localNames.has(name) && !keep.has(name)) {
        keep.add(name);
        queue.push(name);
      }
    }
  }

  return keep;
}

/**
 * Rewrites a source file into an optimized stub:
 *  - imports and all signatures are preserved verbatim,
 *  - bodies of units NOT in the keep set are replaced by OMIT_COMMENT,
 *  - the syntax tree stays valid (never a mid-function cut).
 *
 * `seedKeep` is the set of unit names the intent matcher flagged as critical.
 */
export function pruneSourceFile(sf: SourceFile, seedKeep: Set<string>): PruneResult {
  const units = collectUnits(sf);
  // Compute the keep set from reads BEFORE mutating any node.
  const keep = expandKeep(units, seedKeep);

  const kept: string[] = [];
  const omitted: string[] = [];

  for (const unit of units) {
    const body = unit.node.getBody?.();
    if (!body) continue; // overload / abstract / declaration-only: nothing to prune
    if (keep.has(unit.name)) {
      kept.push(unit.name);
      continue;
    }
    try {
      unit.node.setBodyText(OMIT_COMMENT);
      omitted.push(unit.name);
    } catch {
      // If a body cannot be rewritten safely, leave it intact rather than
      // risk producing invalid syntax.
    }
  }

  return { filePath: sf.getFilePath(), code: sf.getFullText(), kept, omitted };
}
