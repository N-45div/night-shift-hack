import { EventEmitter } from "node:events";

const events = new EventEmitter();
export const listenerCount = () => events.listenerCount("invoice");
export function streamEvents(res) {
  res.writeHead(200, { "Content-Type": "text/event-stream" });
  const send = invoice => res.write("data: " + JSON.stringify(invoice) + "\n\n");
  events.on("invoice", send);
  res.write("event: ready\ndata: connected\n\n");
}
