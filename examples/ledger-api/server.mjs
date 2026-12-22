import { createServer } from "node:http";
import { pathToFileURL } from "node:url";
import { createInvoice } from "./src/invoices.mjs";
import { streamEvents, listenerCount } from "./src/streams.mjs";
import { dispatchWebhook } from "./src/webhooks.mjs";
import { queueExport } from "./src/export-worker.mjs";

const counters = Object.create(null);
function metrics() {
  globalThis.gc?.();
  const resources = process.getActiveResourcesInfo();
  return { pid: process.pid, memory: process.memoryUsage(), activeHandles: resources.length,
    listeners: listenerCount(), resources, counters };
}
async function readBody(req) {
  let body = "";
  for await (const chunk of req) {
    body += chunk;
    if (body.length > 512 * 1024) throw new Error("Payload too large");
  }
  return JSON.parse(body);
}
function json(res, data, status = 200) {
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(JSON.stringify(data));
}
export function ledgerServer() {
  return createServer(async (req, res) => {
    const route = req.method + " " + req.url;
    counters[route] = (counters[route] ?? 0) + 1;
    try {
      switch (route) {
        case "GET /health": return json(res, { ok: true });
        case "GET /metrics": return json(res, metrics());
        case "POST /invoices/create": return json(res, createInvoice(await readBody(req)));
        case "GET /streams/events": return streamEvents(res);
        case "POST /webhooks/dispatch": return json(res, dispatchWebhook(await readBody(req)));
        case "GET /reports/export": return json(res, queueExport());
        default: return json(res, { error: "Unknown route" }, 404);
      }
    } catch (error) {
      json(res, { error: error.message }, 400);
    }
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const server = ledgerServer();
  process.on("disconnect", () => process.exit(0));
  server.listen(Number(process.env.PORT ?? 0), "127.0.0.1", () => {
    const port = server.address().port;
    if (process.send) process.send({ port });
    else console.log("LedgerFlow Invoice & Webhook API listening on " + port);
  });
}
