// Suivi d'un transfert, de la demande au message de confirmation. La demande est
// enregistrée avant l'envoi et effacée à la fin, pour pouvoir reprendre après la
// fermeture de l'onglet. Un seul transfert à la fois par compte WhatsApp.
function createTransfers({ baseUrl, config, storage, watch, sendMessage, onStatus }) {
  let active; // transfert suivi par cet onglet
  let blockingId; // demande d'un autre navigateur qui bloque la nôtre

  const key = (user) => `transfer:${user}`;
  const read = async (user) => (await storage.get(key(user)))[key(user)];

  function setStatus(status) {
    active.status = status;
    onStatus(status, active.transfer);
  }

  function stop() {
    clearTimeout(active?.timer);
    active?.unsubscribe?.();
    active = undefined;
  }

  // Fin du suivi : plus rien à reprendre
  async function finish(status) {
    const { transfer } = active;
    stop();
    await storage.remove(key(transfer.user));
    onStatus(status, transfer);
  }

  function cancel(user, id, force = false) {
    const params = new URLSearchParams();
    if (id) params.set("id", id);
    if (force) params.set("force", "1");
    return fetch(`${baseUrl}/cancel/${user}?${params}`);
  }

  async function start({ user, chatId, receipt, amount }) {
    if (active) return;
    const transfer = {
      id: crypto.randomUUID(),
      user,
      chatId,
      receipt,
      amount,
      createdAt: Date.now(),
    };
    if (!user) {
      console.warn("Numéro du compte introuvable");
      return onStatus("error", transfer);
    }
    active = { transfer };
    setStatus("pending");
    await storage.set({ [key(user)]: transfer });

    let accepted = false;
    try {
      const url = `${baseUrl}/${user}/${receipt}/${amount}?id=${transfer.id}`;
      const response = await fetch(url, { method: "POST" });
      if (response.status === 409) {
        blockingId = (await response.json()).transaction.id;
        return finish("busy");
      }
      if (!response.ok) throw new Error(`Réponse ${response.status} du backend`);
      accepted = true;
    } catch (error) {
      // La demande a pu être enregistrée malgré l'erreur : Firestore le dira
      console.warn(error);
    }
    follow(accepted ? "lost" : "error");
  }

  // missingStatus : ce qu'il faut afficher si la demande n'est pas dans Firestore
  function follow(missingStatus) {
    const current = active;
    const { transfer } = current;
    const stillActive = () => active === current;

    function schedule(delay, callback) {
      clearTimeout(current.timer);
      current.timer = setTimeout(() => stillActive() && callback(), Math.max(0, delay));
    }
    const remaining = (timeout) => transfer.createdAt + timeout - Date.now();

    async function expire() {
      current.cancelling = true;
      try {
        const response = await cancel(transfer.user, transfer.id);
        // 409 : le téléphone vient de la prendre en charge, le suivi continue
        if (response.status === 409) return;
        if (!response.ok) throw new Error(`Réponse ${response.status} du backend`);
        if (stillActive()) await finish("timeout");
      } catch (error) {
        console.warn("Annulation impossible, nouvel essai dans 10 s", error);
        if (stillActive()) schedule(10 * 1000, expire);
      } finally {
        current.cancelling = false;
      }
    }

    current.unsubscribe = watch(
      transfer.user,
      (tx, fromCache) => {
        if (!stillActive()) return;
        if (tx?.id !== transfer.id) {
          // Hors ligne, l'absence de la demande ne prouve rien. Pendant une
          // annulation, c'est la réponse du backend qui décide de la suite.
          if (fromCache || current.cancelling) return;
          return finish(missingStatus);
        }
        if (tx.status === current.seen) return;
        current.seen = tx.status;
        missingStatus = "lost";
        console.log("Statut de la transaction :", tx.status);

        switch (tx.status) {
          case "pending":
            setStatus("pending");
            schedule(remaining(config.pendingTimeout), expire);
            break;
          case "progress":
            setStatus("progress");
            schedule(remaining(config.stuckTimeout), () => setStatus("stuck"));
            break;
          case "ok":
            clearTimeout(current.timer);
            confirm(transfer, tx);
            break;
          case "cancel":
          case "error":
          case "timeout":
            finish(tx.status);
            break;
        }
      },
      (error) => {
        // L'enregistrement est conservé : reprise à la prochaine ouverture
        console.warn("Suivi de la transaction impossible", error);
        if (!stillActive()) return;
        stop();
        onStatus("lost", transfer);
      }
    );
  }

  // Le verrou évite que deux onglets envoient chacun le message
  function confirm(transfer, tx) {
    setStatus("ok");
    const content = tx.sms || `Vous avez envoyé ${transfer.amount}F au ${transfer.receipt}`;
    return navigator.locks.request(`waplus-${transfer.id}`, async () => {
      const stored = await read(transfer.user);
      if (stored?.id === transfer.id) {
        if (await sendMessage(transfer.id, content, transfer.chatId)) {
          await storage.remove(key(transfer.user));
        } else {
          onStatus("unsent", transfer);
        }
      }
      stop();
    });
  }

  // Reprend le transfert laissé en cours par un onglet fermé
  async function resume(user) {
    const transfer = await read(user);
    if (!transfer || active) return;
    console.log("Reprise du transfert en cours");
    active = { transfer };
    follow("lost");
  }

  // Débloque le transfert suivi, ou celui d'un autre navigateur
  async function unblock(user) {
    const current = active;
    if (current) current.cancelling = true;
    try {
      const response = await cancel(user, current?.transfer.id ?? blockingId, true);
      // 409 : terminé entre-temps. Le nôtre, le suivi s'en charge ; celui d'un
      // autre navigateur, il ne bloque plus.
      if (response.status === 409 ? current : !response.ok) return false;
    } catch (error) {
      console.warn("Déblocage impossible", error);
      return false;
    } finally {
      if (current) current.cancelling = false;
    }
    stop();
    blockingId = undefined;
    await storage.remove(key(user));
    return true;
  }

  // Affiche le transfert suivi. Retourne false s'il n'y en a pas.
  function show() {
    if (!active) return false;
    onStatus(active.status ?? "pending", active.transfer);
    return true;
  }

  return { start, resume, unblock, show };
}

export { createTransfers };
