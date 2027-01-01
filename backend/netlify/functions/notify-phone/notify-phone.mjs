import { randomUUID } from "node:crypto";
import { createTransaction, respond } from "../../lib/transactions.mjs";

export default async (request, context) => {
  try {
    const { device, receipt, amount } = context.params;
    const id = new URL(request.url).searchParams.get("id") ?? randomUUID();

    const blocking = await createTransaction(device, {
      id,
      receipt,
      amount: parseInt(amount),
    });
    if (blocking) {
      return respond(
        {
          message: "Un transfert est déjà en cours.",
          transaction: { id: blocking.id, status: blocking.status },
        },
        409
      );
    }
    return respond({ message: `${device} envoie ${amount} F CFA au ${receipt}!`, id });
  } catch (error) {
    return respond({ message: error.toString() }, 500);
  }
};

export const config = {
  path: "/:device/:receipt/:amount",
};
