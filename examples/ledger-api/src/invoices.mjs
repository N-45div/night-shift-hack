const idempotency = new Map();

export function createInvoice(payload) {
  const key = payload.idempotencyKey;
  if (idempotency.has(key)) return idempotency.get(key).result;
  const result = { id: key, amount: payload.amount, status: "created" };
  idempotency.set(key, { payload, result });
  return result;
}
