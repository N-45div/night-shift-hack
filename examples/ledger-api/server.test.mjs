import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { fork } from "node:child_process";

let server, url;
before(async () => {
  server = fork(new URL("./server.mjs", import.meta.url), [], { env: { ...process.env, PORT: "0" } });
  const [address] = await once(server, "message", { signal: AbortSignal.timeout(5000) });
  url = "http://127.0.0.1:" + address.port;
});
after(() => server.kill());
async function post(path, data) {
  const response = await fetch(url + path, { method: "POST", body: JSON.stringify(data) });
  assert.equal(response.status, 200);
  return response.json();
}
test("health and resource counters", async () => {
  assert.deepEqual(await (await fetch(url + "/health")).json(), { ok: true });
  const metrics = await (await fetch(url + "/metrics")).json();
  assert.ok(metrics.memory.heapUsed > 0 && metrics.activeHandles > 0);
  assert.equal(metrics.counters["GET /health"], 1);
});
test("retry returns original invoice while new keys create distinct invoices", async () => {
  const create = (idempotencyKey, amount) => post("/invoices/create", { idempotencyKey, amount });
  const invoice = await create("inv-A", 120);
  assert.deepEqual(invoice, { id: "inv-A", amount: 120, status: "created" });
  assert.equal((await create("inv-B", 305)).amount, 305);
  assert.deepEqual(await create("inv-A", 1), invoice);
});
test("webhook acknowledgement and export", async () => {
  assert.deepEqual(await post("/webhooks/dispatch", { id: "wh-1" }), { id: "wh-1", delivered: true });
  assert.deepEqual(await (await fetch(url + "/reports/export")).json(), { queued: true });
});
test("SSE handshake and registration", async () => {
  const stream = await fetch(url + "/streams/events");
  const reader = stream.body.getReader();
  assert.match(new TextDecoder().decode((await reader.read()).value), /event: ready/);
  assert.equal((await (await fetch(url + "/metrics")).json()).listeners, 1);
  await reader.cancel();
});
