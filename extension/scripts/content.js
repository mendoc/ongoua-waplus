(async () => {
  const load = (name) => import(chrome.runtime.getURL(`scripts/${name}.js`));

  const { firebaseConfig } = await load("firebase-config");
  const { initializeApp } = await load("firebase-app");
  const { getFirestore, connectFirestoreEmulator, onSnapshot, doc } =
    await load("firebase-firestore");
  const { config } = await load("config");
  const { openMoneyDialog } = await load("dialog");
  const { createTransfers } = await load("transfers");
  const { validateNumber, formatNumber, injectScript, sendMessage, addMenuItem } =
    await load("utils");

  const app = initializeApp(firebaseConfig);
  const db = getFirestore(app);

  // Réglages de développement, absents en usage normal (voir dev/browser.mjs)
  const { dev } = await chrome.storage.local.get("dev");
  const baseUrl = dev?.backendUrl ?? config.backendUrl;
  if (dev?.firestoreEmulator) {
    const { host, port } = dev.firestoreEmulator;
    connectFirestoreEmulator(db, host, port);
    console.warn(`Mode développement : ${baseUrl}, Firestore ${host}:${port}`);
  }

  // Fenêtre ouverte, s'il y en a une. Le suivi continue quand elle est fermée.
  let dialog;
  let dismissed = false;

  const transfers = createTransfers({
    baseUrl,
    config,
    storage: chrome.storage.local,
    watch: (user, onData, onError) =>
      onSnapshot(
        doc(db, "transactions", user),
        (snapshot) => onData(snapshot.data(), snapshot.metadata.fromCache),
        onError
      ),
    sendMessage,
    onStatus(status, transfer) {
      // Fenêtre fermée par l'utilisateur : on ne la rouvre que pour un résultat
      if (!dialog && dismissed && ["pending", "progress"].includes(status)) return;
      dialog ??= openDialog(transfer);
      dialog.setStatus(status, describe(transfer));
      if (status === "ok") {
        const shown = dialog;
        setTimeout(() => shown === dialog && shown.close(), 3 * 1000);
      }
    },
  });

  const describe = ({ amount, receipt }) =>
    `${amount.toLocaleString("fr-FR")} F CFA au ${formatNumber(receipt)}`;

  // Le destinataire est figé à l'ouverture, même si la conversation change.
  function openDialog({ chatId, receipt }) {
    dismissed = false;
    const user = currentUser;
    return openMoneyDialog({
      receipt: formatNumber(receipt),
      onSend: (amount) =>
        transfers.start({ user, chatId, receipt, amount: Number(amount) }),
      onUnblock: async () => {
        if (await transfers.unblock(user)) dialog?.showForm();
      },
      onClose: () => {
        dialog = undefined;
        dismissed = true;
      },
    });
  }

  function sendMoney() {
    if (dialog) return;
    dismissed = false;
    // Un transfert est déjà suivi : on montre où il en est
    if (transfers.show()) return;
    dialog = openDialog({ chatId: currentChatId, receipt: receiptPhoneNumber });
  }

  let currentUser = "";
  let currentChatId = "";
  let receiptPhoneNumber = "";

  // Écoute les messages du script injecté
  window.addEventListener("message", (event) => {
    if (event.source !== window) return;
    switch (event.data?.type) {
      case "USER":
        currentUser = event.data.user;
        if (currentUser) transfers.resume(currentUser);
        else console.warn("Numéro du compte introuvable");
        break;
      case "CHAT_CHANGED":
        currentChatId = event.data.chatId;
        // Vide pour un groupe ou un numéro non gabonais
        receiptPhoneNumber = validateNumber(event.data.phone);
        break;
    }
  });

  let injected = false;
  function onDOMChange() {
    if (!injected && document.querySelector(config.appReadySelector)) {
      injected = true;
      injectScript();
    }
    if (receiptPhoneNumber) addMenuItem(sendMoney);
  }

  new MutationObserver(onDOMChange).observe(document.body, {
    childList: true,
    subtree: true,
  });
  onDOMChange();
})();
