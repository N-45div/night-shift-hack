import { readFileSync, writeFileSync } from "node:fs";

// Executed as a child in the repair worktree, exclusively for offline exercises.
const edits = new Map([
  ["invoices", {
    file: "src/invoices.mjs",
    before: "  idempotency.set(key, { payload, result });",
    after: "  if (idempotency.size >= 20) idempotency.delete(idempotency.keys().next().value);\n  idempotency.set(key, { result });"
  }],
  ["streams", {
    file: "src/streams.mjs",
    before: '  events.on("invoice", send);',
    after: '  events.on("invoice", send);\n  res.on("close", () => events.off("invoice", send));'
  }],
  ["webhooks", {
    file: "src/webhooks.mjs",
    before: "  return { id: delivery.id, delivered: true };",
    after: "  clearInterval(heartbeat);\n  return { id: delivery.id, delivered: true };"
  }]
]);
const id = process.argv[2];
const edit = edits.get(id);
if (!edit) throw new Error("Unsupported fixture repair");
const source = readFileSync(edit.file, "utf8");
if (!source.includes(edit.before)) throw new Error("Fixture source has changed");
const replacement = source.includes("\r\n") ? edit.after.replaceAll("\n", "\r\n") : edit.after;
writeFileSync(edit.file, source.replace(edit.before, replacement));
