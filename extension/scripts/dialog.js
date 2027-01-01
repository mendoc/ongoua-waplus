import { images } from "./images.js";

const statuses = {
  pending: {
    title: "Traitement en attente",
    subtitle:
      "Veuillez finaliser la procédure sur votre téléphone. Vous pouvez fermer cette fenêtre, le suivi continue.",
    icon: images.loading,
  },
  progress: {
    title: "Traitement en cours",
    subtitle:
      "Traitement en cours sur le téléphone. Vous pouvez fermer cette fenêtre, le suivi continue.",
    icon: images.loading,
  },
  stuck: {
    title: "Transfert toujours en cours",
    subtitle:
      "Le téléphone n'a pas donné de réponse. Vérifiez-y que l'argent n'est pas parti avant de débloquer.",
    icon: images.timeout,
    unblock: true,
  },
  busy: {
    title: "Un transfert est déjà en cours",
    subtitle:
      "Une demande précédente n'est pas terminée. Vérifiez sur le téléphone que l'argent n'est pas parti avant de débloquer.",
    icon: images.timeout,
    unblock: true,
  },
  cancel: {
    title: "Transaction annulée",
    subtitle: "La transaction a été annulée",
    icon: images.cancel,
  },
  ok: {
    title: "Transaction effectuée",
    subtitle: "La transaction a été effectuée avec succès",
    icon: images.ok,
  },
  unsent: {
    title: "Transaction effectuée",
    subtitle:
      "L'argent est envoyé, mais pas le message de confirmation. Il sera renvoyé à la prochaine ouverture de WhatsApp Web.",
    icon: images.ok,
  },
  error: {
    title: "Traitement échoué",
    subtitle: "Une erreur s'est produite lors du traitement de la transaction",
    icon: images.error,
    retry: true,
  },
  timeout: {
    title: "Traitement trop long",
    subtitle:
      "Le téléphone n'a pas pris en charge la demande, qui a été annulée. Veuillez réessayer.",
    icon: images.timeout,
    retry: true,
  },
  lost: {
    title: "Suivi interrompu",
    subtitle:
      "Cette demande a été annulée ou remplacée. Vérifiez sur le téléphone si l'argent est parti avant de recommencer.",
    icon: images.error,
  },
};

const template = `
  <form class="waplus-form">
    <h1>Envoyer de l'argent</h1>
    <p>Bénéficiaire : <span class="waplus-receipt"></span></p>
    <label>Montant à envoyer (F CFA)
      <input class="waplus-amount" type="text" inputmode="numeric" autocomplete="off"
        placeholder="Saisissez le montant à envoyer" />
    </label>
    <p class="waplus-error" role="alert"></p>
    <div class="waplus-actions">
      <button type="button" class="waplus-close">Annuler</button>
      <button type="submit" class="waplus-send" disabled>Envoyer</button>
    </div>
  </form>
  <div class="waplus-progress" role="status" hidden>
    <h1 class="waplus-title"></h1>
    <p class="waplus-summary"></p>
    <span class="waplus-icon"></span>
    <p class="waplus-subtitle"></p>
    <div class="waplus-actions">
      <button type="button" class="waplus-close">Fermer</button>
      <button type="button" class="waplus-unblock">Débloquer</button>
      <button type="button" class="waplus-retry">Réessayer</button>
    </div>
  </div>`;

// Retourne le message d'erreur à afficher, ou une chaîne vide
function checkAmount(amount) {
  if (!/^[1-9][0-9]*$/.test(amount)) return "Le montant saisi est invalide.";
  if (parseInt(amount) < 100) return "Le montant minimum est 100.";
  if (parseInt(amount) > 500000) return "Le montant maximum est 500000.";
  return "";
}

// Boîte de dialogue propre à l'extension, indépendante du DOM de WhatsApp.
function openMoneyDialog({ receipt, onSend, onUnblock, onClose }) {
  const dialog = document.createElement("dialog");
  dialog.className = "waplus-dialog";
  dialog.innerHTML = template;

  const $ = (selector) => dialog.querySelector(selector);
  const form = $(".waplus-form");
  const progress = $(".waplus-progress");
  const input = $(".waplus-amount");
  const send = $(".waplus-send");

  $(".waplus-receipt").textContent = receipt;

  input.addEventListener("input", () => {
    const error = checkAmount(input.value);
    $(".waplus-error").textContent = input.value ? error : "";
    send.disabled = !!error;
  });
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    if (!checkAmount(input.value)) onSend(input.value);
  });
  function showForm() {
    progress.hidden = true;
    form.hidden = false;
    input.focus();
  }
  $(".waplus-retry").addEventListener("click", showForm);
  $(".waplus-unblock").addEventListener("click", onUnblock);
  dialog
    .querySelectorAll(".waplus-close")
    .forEach((button) => button.addEventListener("click", () => dialog.close()));
  dialog.addEventListener("close", () => {
    document.removeEventListener("selectionchange", keepCaret);
    dialog.remove();
    onClose();
  });
  // WhatsApp capte les frappes pour les envoyer dans le champ de message
  for (const type of ["keydown", "keypress", "keyup", "paste"]) {
    dialog.addEventListener(type, (event) => event.stopPropagation());
  }

  // En refermant son menu, WhatsApp replace le curseur dans la zone de message :
  // le champ garde le focus mais ne reçoit plus la frappe.
  function keepCaret() {
    if (document.activeElement !== input) return;
    if (dialog.contains(document.getSelection().anchorNode)) return;
    input.setSelectionRange(input.selectionStart, input.selectionEnd);
  }
  document.addEventListener("selectionchange", keepCaret);

  document.body.appendChild(dialog);
  dialog.showModal();
  input.focus();

  return {
    close: () => dialog.close(),
    showForm,
    setStatus(name, summary = "") {
      const status = statuses[name];
      if (!status) return;
      form.hidden = true;
      progress.hidden = false;
      $(".waplus-title").textContent = status.title;
      $(".waplus-summary").textContent = summary;
      $(".waplus-subtitle").textContent = status.subtitle;
      $(".waplus-icon").innerHTML = status.icon;
      $(".waplus-retry").hidden = !status.retry;
      $(".waplus-unblock").hidden = !status.unblock;
    },
  };
}

export { openMoneyDialog };
