import { config } from "./config.js";
import { images } from "./images.js";

function validateNumber(number) {
  // Si ce n'est pas un numéro gabonais, on ne continue pas
  if (!number.startsWith("241")) return "";

  // On récupère le numéro sans l'indicatif 241
  let tempPhoneNumber = number.substring(3);

  // On ajoute un 0 au debut s'il n'y en a pas
  if (!tempPhoneNumber.startsWith("0")) tempPhoneNumber = "0" + tempPhoneNumber;

  // On met le numéro à la nouvelle numérotation
  if (tempPhoneNumber.length === 8) {
    if (/^0[265]/.test(tempPhoneNumber)) {
      tempPhoneNumber = "06" + tempPhoneNumber.substring(1);
    } else if (/^0[47]/.test(tempPhoneNumber)) {
      tempPhoneNumber = "07" + tempPhoneNumber.substring(1);
    }
  }

  return tempPhoneNumber;
}

// 077123456 => 077 12 34 56
function formatNumber(number) {
  return number.replace(/\B(?=(\d{2})+(?!\d))/g, " ").replace(" ", "");
}

function injectScript() {
  const script = document.createElement("script");
  script.src = chrome.runtime.getURL("scripts/inject.js");
  script.type = "text/javascript";
  document.head.appendChild(script);
}

// Résout à true une fois le message envoyé par le script injecté
function sendMessage(id, content, chatId) {
  return new Promise((resolve) => {
    window.addEventListener("message", function listener(event) {
      if (event.source !== window) return;
      if (event.data?.type !== "TX_SENT" || event.data.id !== id) return;
      window.removeEventListener("message", listener);
      resolve(event.data.ok);
    });
    window.postMessage({ type: "TX_OK", id, chatId, content }, "*");
  });
}

// Ajoute l'option au menu « + » s'il est ouvert et ne la contient pas déjà
function addMenuItem(onClick) {
  const attachButton = document.querySelector(config.attachButtonSelector);
  if (!attachButton || document.querySelector(".waplus-menu-item")) return;

  const lastItem = [...document.querySelectorAll(config.menuItemSelector)].at(-1);
  if (!lastItem) return;

  const item = lastItem.cloneNode(true);
  const label = "Envoyer de l'argent";
  item.classList.add("waplus-menu-item");
  item.setAttribute("aria-label", label);

  const svg = item.querySelector("svg");
  svg.setAttribute("viewBox", "0 0 20 20");
  svg.setAttribute("fill", "currentColor");
  svg.innerHTML = images.mobileMoneyIcon;
  item.querySelector("span:not([aria-hidden])").textContent = label;

  item.addEventListener("click", (event) => {
    event.stopPropagation();
    attachButton.click(); // referme le menu
    onClick();
  });
  lastItem.after(item);
}

export { validateNumber, formatNumber, injectScript, sendMessage, addMenuItem };
