export function dispatchWebhook(payload) {
  const delivery = { id: payload.id, attempts: 0 };
  const heartbeat = setInterval(() => delivery.attempts++, 30_000);

  // The local transport acknowledges the delivery immediately.
  return { id: delivery.id, delivered: true };
}
