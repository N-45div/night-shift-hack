import { readFileSync, writeFileSync } from "node:fs";

// Executed as a child in the repair worktree, exclusively for offline exercises.
const edits = new Map([
  ["invoices", ['  idempotency.set(key, { payload, result });',
    '  if (idempotency.size >= 20) idempotency.delete(idempotency.keys().next().value);\n  idempotency.set(key, { result });']],
  ["streams", ['  events.on("invoice", send);',
    '  events.on("invoice", send);\n  res.on("close", () => events.off("invoice", send));']],
  ["webhooks", ["  return { id: delivery.id, delivered: true };",
    "  clearInterval(heartbeat);\n  return { id: delivery.id, delivered: true };"]]
]);
const id = process.argv[2];
const edit = edits.get(id);
if (!edit) throw new Error("Unsupported fixture repair");
const path = `src/${id}.mjs`;
const source = readFileSync(path, "utf8");
if (!source.includes(edit[0])) throw new Error("Fixture source has changed");
const replacement = source.includes("\r\n") ? edit[1].replaceAll("\n", "\r\n") : edit[1];
writeFileSync(path, source.replace(edit[0], replacement));
