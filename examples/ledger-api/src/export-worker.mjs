// Architectural escalation: these external buffers belong to a reporting pipeline.
// Retention requires an acknowledgement contract and backpressure across workers.
const awaitingDelivery = [];
export function queueExport() {
  awaitingDelivery.push(Buffer.alloc(192 * 1024, 42));
  return { queued: true };
}
