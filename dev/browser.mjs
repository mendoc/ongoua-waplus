// Lancement de Brave avec l'extension en mode développement et capture des logs.
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer-core";

export const extensionDir = fileURLToPath(new URL("../extension", import.meta.url));
export const backendUrl = "http://localhost:8888";
export const firestoreEmulator = { host: "127.0.0.1", port: 8085 };

const candidates = [
  process.env.BROWSER_PATH,
  "/opt/brave.com/brave/brave",
  "/usr/bin/brave-browser",
  "/snap/bin/brave",
  "/usr/bin/google-chrome",
];

export async function launch(options = {}) {
  const executablePath = candidates.find((p) => p && existsSync(p));
  if (!executablePath) throw new Error("Aucun navigateur trouvé (BROWSER_PATH)");
  const { args = [], ...rest } = options;
  const browser = await puppeteer.launch({
    executablePath,
    pipe: true,
    enableExtensions: true,
    defaultViewport: null,
    // L'accès de web.whatsapp.com à localhost demanderait sinon une autorisation
    args: ["--disable-features=LocalNetworkAccessChecks", "--no-first-run", ...args],
    ...rest,
  });
  const cdp = await browser.target().createCDPSession();
  return { browser, cdp };
}

// Charge (ou recharge) l'extension et la branche sur l'environnement local.
export async function loadExtension({ browser, cdp }) {
  const { id } = await cdp.send("Extensions.loadUnpacked", { path: extensionDir });
  await inExtension(browser, id, (dev) => chrome.storage.local.set({ dev }), {
    backendUrl,
    firestoreEmulator,
  });
  return id;
}

// Exécute `fn` dans une page de l'extension, qui a accès à chrome.storage.
export async function inExtension(browser, id, fn, arg) {
  const page = await browser.newPage();
  try {
    await page.goto(`chrome-extension://${id}/manifest.json`);
    return await page.evaluate(fn, arg);
  } finally {
    await page.close();
  }
}

const render = (arg) => {
  if (arg.value !== undefined) {
    return typeof arg.value === "string" ? arg.value : JSON.stringify(arg.value);
  }
  if (arg.preview?.properties) {
    const props = arg.preview.properties.map((p) => `${p.name}: ${p.value}`);
    return `${arg.description} {${props.join(", ")}}`;
  }
  return arg.description ?? arg.unserializableValue ?? arg.type;
};

// Transmet à `log` la console et les erreurs de l'extension (pas celles de WhatsApp).
export async function captureLogs(page, log) {
  const session = await page.createCDPSession();
  const extensionContexts = new Set();
  const ours = (contextId, stack, url = "") =>
    extensionContexts.has(contextId) ||
    url.startsWith("chrome-extension://") ||
    !!stack?.callFrames.some((f) => f.url.startsWith("chrome-extension://"));

  session.on("Runtime.executionContextCreated", ({ context }) => {
    if (context.origin.startsWith("chrome-extension://")) extensionContexts.add(context.id);
  });
  session.on("Runtime.executionContextsCleared", () => extensionContexts.clear());
  session.on("Runtime.consoleAPICalled", (e) => {
    if (!ours(e.executionContextId, e.stackTrace)) return;
    log(e.type, e.args.map(render).join(" "));
  });
  session.on("Runtime.exceptionThrown", ({ exceptionDetails: d }) => {
    if (!ours(d.executionContextId, d.stackTrace, d.url)) return;
    log("exception", `${d.exception?.description ?? d.text} (${d.url}:${d.lineNumber + 1})`);
  });
  session.on("Log.entryAdded", ({ entry }) => {
    const text = `${entry.text} ${entry.url ?? ""}`;
    if (!/chrome-extension:|localhost:8888|127\.0\.0\.1:8085/.test(text)) return;
    log(entry.level, text);
  });
  await session.send("Runtime.enable");
  await session.send("Log.enable");
  return session;
}
