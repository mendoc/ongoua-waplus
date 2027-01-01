import { cancelTransaction, respond } from "../../lib/transactions.mjs";

export default async (request, context) => {
  try {
    const { device } = context.params;
    const params = new URL(request.url).searchParams;

    const kept = await cancelTransaction(device, {
      id: params.get("id"),
      force: params.get("force") === "1",
    });
    if (kept) {
      return respond(
        { message: "Transaction non annulable.", transaction: { id: kept.id, status: kept.status } },
        409
      );
    }
    return respond({ message: `Transaction de ${device} annulée.` });
  } catch (error) {
    return respond({ message: error.toString() }, 500);
  }
};

export const config = {
  path: "/cancel/:device",
};
