// Exécute du JavaScript (lu sur l'entrée standard) dans le WhatsApp Web ouvert
// par `npm run browser`, et affiche la valeur renvoyée par `return`.
// Si la première ligne est `//node`, le code reçoit `page` (Puppeteer).
import { connect } from "node:net";
import { fileURLToPath } from "node:url";

const socket = connect(fileURLToPath(new URL("logs/inspect.sock", import.meta.url)));
socket.on("error", (e) => {
  console.error(`Navigateur injoignable (npm run browser) : ${e.message}`);
  process.exit(1);
});
process.stdin.pipe(socket);
socket.pipe(process.stdout);
