// Exécuté dans le contexte de la page : accès aux modules internes de WhatsApp.
(() => {
  // L'extension a pu être rechargée sans que la page le soit
  if (window.__waplusInjected) return;
  window.__waplusInjected = true;

  const { Chat } = window.require("WAWebCollections");
  const { getMaybeMePnUser } = window.require("WAWebUserPrefsMeUser");
  const { toPn } = window.require("WAWebLidMigrationUtils");
  const { sendTextMsgToChat } = window.require("WAWebSendTextMsgChatAction");

  // Une conversation est identifiée par un numéro (c.us), un groupe (g.us) ou
  // un identifiant interne (lid) à partir duquel on retrouve le numéro.
  function getPhone(chat) {
    if (chat.id.server === "c.us") return chat.id.user;
    if (chat.id.server !== "lid") return "";
    return (chat.contact?.phoneNumber ?? toPn(chat.id))?.user ?? "";
  }

  window.postMessage({ type: "USER", user: getMaybeMePnUser()?.user ?? "" }, "*");

  Chat.on("change:active", (chat) => {
    if (!chat.active) return;
    window.postMessage(
      { type: "CHAT_CHANGED", chatId: chat.id._serialized, phone: getPhone(chat) },
      "*"
    );
  });

  // Écoute les messages du script de contenu
  window.addEventListener("message", async (event) => {
    if (event.source !== window || event.data?.type !== "TX_OK") return;
    const { id, chatId, content } = event.data;
    console.log("[inject.js]: Envoi du SMS de confirmation");
    let ok = true;
    try {
      const chat = Chat.get(chatId);
      if (!chat) throw new Error("Conversation introuvable");
      await sendTextMsgToChat(chat, content, {});
    } catch (error) {
      ok = false;
      console.warn("[inject.js]: Message de confirmation non envoyé", error);
    }
    window.postMessage({ type: "TX_SENT", id, ok }, "*");
  });
})();
