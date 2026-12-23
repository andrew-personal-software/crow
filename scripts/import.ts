// One-time copy of a mini PC data folder (/var/lib/crow) to Neon and R2. Every board arrives private.
// Safe to run again: boards already copied are skipped.
// Usage: pnpm tsx --env-file=.env scripts/import.ts <data folder>
import fs from "node:fs/promises";
import path from "node:path";
import { TYPES } from "../src/lib/canvas";
import { putObject } from "../src/lib/r2";
import { insertCanvas } from "../src/lib/store";

async function main() {
  const root = process.argv[2];
  if (!root) throw new Error("usage: import.ts <data folder>");
  const owners = (await fs.readdir(root, { withFileTypes: true })).filter((e) => e.isDirectory());
  for (const { name: owner } of owners) {
    const dir = path.join(root, owner);
    for (const f of await fs.readdir(path.join(dir, "assets")).catch(() => [])) {
      const type = TYPES[path.extname(f).toLowerCase()] ?? "application/octet-stream";
      await putObject(`assets/${f}`, new Uint8Array(await fs.readFile(path.join(dir, "assets", f))), type);
      console.log(`file   ${owner}/${f}`);
    }
    for (const f of (await fs.readdir(dir)).filter((f) => f.endsWith(".canvas"))) {
      const id = f.slice(0, -".canvas".length);
      const doc = JSON.parse(await fs.readFile(path.join(dir, f), "utf8"));
      const added = await insertCanvas(id, { ...doc, nodes: doc.nodes ?? [], edges: doc.edges ?? [] });
      console.log(`${added ? "board " : "SKIPPED (id already there)"} ${owner}/${id}`);
    }
  }
}

main();
