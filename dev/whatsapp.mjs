// Ouvre le vrai WhatsApp Web dans un profil dédié. Les logs de l'extension vont
// dans le terminal et dans logs/extension.log. Recharge à chaque modification.
import {
  appendFileSync,
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  watch,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:net";
import { fileURLToPath } from "node:url";
import { captureLogs, extensionDir, launch, loadExtension } from "./browser.mjs";

const path = (p) => fileURLToPath(new URL(p, import.meta.url));
const whatsappUrl = "https://web.whatsapp.com/";
const logFile = path("logs/extension.log");
mkdirSync(path("logs"), { recursive: true });
writeFileSync(logFile, "");

function log(level, text) {
  const line = `${new Date().toISOString()} [${level}] ${text}`;
  console.log(line);
  appendFileSync(logFile, `${line}\n`);
}

// Brave Shields bloque les requêtes de WhatsApp vers localhost : on le désactive
// pour ce site, dans ce profil uniquement.
function disableShields(profile) {
  const file = `${profile}/Default/Preferences`;
  const prefs = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {};
  const settings = (((prefs.profile ??= {}).content_settings ??= {}).exceptions ??= {});
  (settings.braveShields ??= {})["web.whatsapp.com,*"] = { setting: 2 };
  mkdirSync(`${profile}/Default`, { recursive: true, mode: 0o700 });
  writeFileSync(file, JSON.stringify(prefs), { mode: 0o600 });
}

const profileDir = path(".browser-profile");
disableShields(profileDir);

const { browser, cdp } = await launch({
  headless: false,
  userDataDir: profileDir,
});
await loadExtension({ browser, cdp });
const [page] = await browser.pages();
await captureLogs(page, log);
await page.goto(whatsappUrl, { waitUntil: "domcontentloaded" });
log("dev", "WhatsApp Web ouvert, extension chargée");

async function reload() {
  try {
    await loadExtension({ browser, cdp });
    await page.goto(whatsappUrl, { waitUntil: "domcontentloaded" });
    log("dev", "Extension rechargée");
  } catch (e) {
    log("dev", `Échec du rechargement : ${e.message}`);
  }
}

let timer;
let queue = Promise.resolve();
watch(extensionDir, { recursive: true }, () => {
  clearTimeout(timer);
  timer = setTimeout(() => (queue = queue.then(reload)), 300);
});

// Exécute dans la page le JavaScript reçu de inspect.mjs. Le socket n'est
// accessible qu'à l'utilisateur courant : il donne accès à la session WhatsApp.
const socketPath = path("logs/inspect.sock");
rmSync(socketPath, { force: true });
process.umask(0o077);
createServer({ allowHalfOpen: true }, async (socket) => {
  socket.on("error", () => {});
  let code = "";
  socket.setEncoding("utf8").on("data", (chunk) => (code += chunk));
  await new Promise((resolve) => socket.once("end", resolve));
  let reply;
  try {
    // Avec `//node` en tête, le code pilote la page avec Puppeteer (vrais clics)
    const result = code.startsWith("//node")
      ? await new Function("page", `return (async () => {${code}\n})()`)(page)
      : await page.evaluate(`(async () => {${code}\n})()`);
    reply = { result };
  } catch (e) {
    reply = { error: e.message };
  }
  socket.end(JSON.stringify(reply, null, 2) + "\n");
}).listen(socketPath, () => chmodSync(socketPath, 0o600));

browser.on("disconnected", () => process.exit(0));
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => browser.close());
