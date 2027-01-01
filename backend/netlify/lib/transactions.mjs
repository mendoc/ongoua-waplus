import { doc, runTransaction } from "firebase/firestore";
import { db } from "./db.mjs";

// Au-delà, une demande que le téléphone n'a pas prise en charge est périmée
const PENDING_TTL = 60 * 1000;

export function respond(body, status = 200) {
  return Response.json(body, {
    status,
    headers: { "Access-Control-Allow-Origin": "*" },
  });
}

function isBusy(tx) {
  if (tx?.status === "progress") return true;
  if (tx?.status !== "pending") return false;
  return Date.now() - (tx.createdAt?.toMillis?.() ?? 0) < PENDING_TTL;
}

// Crée la demande, sauf si une autre est en cours. Rejouer le même id est sans
// effet. Retourne la transaction qui bloque, ou null.
export function createTransaction(device, { id, receipt, amount }) {
  const ref = doc(db, "transactions", device);
  return runTransaction(db, async (t) => {
    const current = (await t.get(ref)).data();
    if (current?.id === id) return null;
    if (isBusy(current)) return current;
    t.set(ref, { id, receipt, amount, createdAt: new Date(), status: "pending" });
    return null;
  });
}

// Vide la demande si le téléphone ne l'a pas encore prise en charge. `force`
// débloque un transfert resté en "progress". Retourne la transaction
// conservée, ou null si l'annulation est faite.
export function cancelTransaction(device, { id, force }) {
  const ref = doc(db, "transactions", device);
  return runTransaction(db, async (t) => {
    const current = (await t.get(ref)).data();
    if (!current?.status) return null;
    if (id && current.id !== id) return current;
    if (current.status === "ok") return current;
    if (current.status === "progress" && !force) return current;
    t.set(ref, {});
    return null;
  });
}
