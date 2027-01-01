// Parcours complet de l'extension sur une imitation de WhatsApp Web, avec le
// backend local et l'émulateur Firestore (lancer `npm run services` avant).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  backendUrl,
  captureLogs,
  firestoreEmulator,
  inExtension,
  launch,
  loadExtension,
} from "./browser.mjs";

const html = readFileSync(new URL("whatsapp-mock.html", import.meta.url));
const device = "24100000001";
const { host, port } = firestoreEmulator;
const docUrl = `http://${host}:${port}/v1/projects/enonce-4c66f/databases/(default)/documents/transactions/${device}`;

const readTx = async () => (await (await fetch(docUrl)).json()).fields ?? {};

// Joue le rôle du téléphone
async function phone(fields) {
  const mask = Object.keys(fields).map((k) => `updateMask.fieldPaths=${k}`).join("&");
  const body = {
    fields: Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, { stringValue: v }])),
  };
  const res = await fetch(`${docUrl}?${mask}`, { method: "PATCH", body: JSON.stringify(body) });
  assert.ok(res.ok, `émulateur : ${res.status}`);
}

for (const url of [backendUrl, `http://${host}:${port}`]) {
  await fetch(url).catch(() => {
    console.error(`${url} ne répond pas : lancer d'abord "npm run services"`);
    process.exit(1);
  });
}

const logs = [];
const { browser, cdp } = await launch({ headless: !process.argv.includes("--headed") });
let failed = 0;
let extensionId;
const storageKey = `transfer:${device}`;

// Transfert mémorisé par l'extension pour la reprise
const stored = () =>
  inExtension(browser, extensionId, async (k) => (await chrome.storage.local.get(k))[k], storageKey);
const store = (transfer) =>
  inExtension(browser, extensionId, (items) => chrome.storage.local.set(items), {
    [storageKey]: transfer,
  });
const sent = (page) => page.evaluate(() => mock.sent);

async function openWhatsApp() {
  const page = await browser.newPage();
  page.setDefaultTimeout(10_000);
  await captureLogs(page, (level, text) => logs.push(`[${level}] ${text}`));
  const session = await page.createCDPSession();
  await session.send("Fetch.enable", { patterns: [{ urlPattern: "https://web.whatsapp.com/*" }] });
  session.on("Fetch.requestPaused", ({ requestId, request }) =>
    session.send("Fetch.fulfillRequest", {
      requestId,
      responseCode: new URL(request.url).pathname === "/" ? 200 : 404,
      responseHeaders: [{ name: "Content-Type", value: "text/html; charset=utf-8" }],
      body: html.toString("base64"),
    })
  );
  const started = logs.length;
  await page.goto("https://web.whatsapp.com/");
  await until(() => logs.slice(started).some((l) => l.includes("Mode développement")), "extension démarrée");
  // Le script de contenu s'abonne juste après ce message
  await new Promise((r) => setTimeout(r, 300));
  await page.evaluate(() => mock.showPane());
  await page.waitForFunction(() => mock.ready());
  return page;
}

async function until(check, label) {
  const end = Date.now() + 10_000;
  while (Date.now() < end) {
    if (await check()) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`Délai dépassé : ${label}`);
}

const waitTitle = (page, text) =>
  page.waitForFunction(
    (t) => document.querySelector(".waplus-title")?.textContent === t,
    {},
    text
  );

const pause = (ms = 200) => new Promise((r) => setTimeout(r, ms));

async function openDialog(page, ...chat) {
  await page.evaluate((args) => mock.openChat(...args), chat);
  await pause();
  await page.evaluate(() => mock.toggleMenu());
  await page.waitForSelector(".waplus-menu-item");
  await page.evaluate(() => document.querySelector(".waplus-menu-item").click());
  await page.waitForSelector(".waplus-amount");
  assert.equal(await page.evaluate(() => !!document.querySelector("[role=menu]")), false);
}

async function startTransfer(page, amount) {
  await openDialog(page, "123456789012345", "lid", "24177123456");
  await page.type(".waplus-amount", amount);
  await page.click(".waplus-send");
  await waitTitle(page, "Traitement en attente");
  await until(async () => (await readTx()).status?.stringValue === "pending", "transaction créée");
}

async function test(name, fn) {
  const from = logs.length;
  let page;
  try {
    await fetch(docUrl, { method: "DELETE" });
    await inExtension(browser, extensionId, (key) => chrome.storage.local.remove(key), storageKey);
    page = await openWhatsApp();
    await fn(page);
    // Un refus du backend (409) est un cas prévu, que le navigateur signale quand même
    const errors = logs
      .slice(from)
      .filter((l) => /^\[(error|exception)\]/.test(l) && !l.includes("409 (Conflict)"));
    assert.deepEqual(errors, [], "erreurs dans la console");
    console.log(`ok   ${name}`);
  } catch (e) {
    failed++;
    console.log(`FAIL ${name}\n${e.message}\n--- logs\n${logs.slice(from).join("\n")}\n---`);
  } finally {
    if (page && !page.isClosed()) await page.close();
  }
}

try {
  extensionId = await loadExtension({ browser, cdp });

  await test("envoi réussi : SMS de confirmation dans la conversation", async (page) => {
    await startTransfer(page, "1500");
    const tx = await readTx();
    assert.equal(tx.amount.integerValue, "1500");
    assert.equal(tx.receipt.stringValue, "077123456");
    await phone({ status: "progress" });
    await waitTitle(page, "Traitement en cours");
    await phone({ status: "ok", sms: "SMS de test" });
    await waitTitle(page, "Transaction effectuée");
    await page.waitForFunction(() => mock.sent.length === 1);
    assert.deepEqual(await page.evaluate(() => mock.sent), [
      { to: "123456789012345@lid", text: "SMS de test" },
    ]);
    await page.waitForFunction(() => !document.querySelector(".waplus-dialog"));
  });

  await test("échec : transaction annulée et nouvel essai possible", async (page) => {
    await startTransfer(page, "500");
    await phone({ status: "error" });
    await waitTitle(page, "Traitement échoué");
    assert.equal(await stored(), undefined);
    await page.click(".waplus-retry");
    await page.waitForSelector(".waplus-send", { visible: true });
    await page.click(".waplus-send");
    await until(async () => (await readTx()).status?.stringValue === "pending", "second essai");
    assert.equal(await page.evaluate(() => mock.sent.length), 0);
  });

  await test("saisie possible dès l'ouverture, sans cliquer dans le champ", async (page) => {
    await openDialog(page, "24177123456");
    await pause();
    await page.keyboard.type("1500");
    assert.equal(await page.$eval(".waplus-amount", (input) => input.value), "1500");
  });

  await test("reprise : transfert terminé pendant que l'onglet était fermé", async (page) => {
    await startTransfer(page, "1500");
    await page.close();
    await phone({ status: "ok", sms: "SMS de test" });

    page = await openWhatsApp();
    await page.waitForFunction(() => mock.sent.length === 1);
    assert.deepEqual(await sent(page), [{ to: "123456789012345@lid", text: "SMS de test" }]);
    await until(async () => !(await stored()), "demande effacée");
    await page.close();

    page = await openWhatsApp();
    await pause(1000);
    assert.equal((await sent(page)).length, 0, "message envoyé deux fois");
    await page.close();
  });

  await test("reprise : transfert encore en cours à la réouverture", async (page) => {
    await startTransfer(page, "1500");
    await phone({ status: "progress" });
    await waitTitle(page, "Traitement en cours");
    await page.close();

    page = await openWhatsApp();
    await waitTitle(page, "Traitement en cours");
    await phone({ status: "ok" });
    await page.waitForFunction(() => mock.sent.length === 1);
    assert.equal((await sent(page))[0].text, "Vous avez envoyé 1500F au 077123456");
    await page.close();
  });

  await test("reprise : demande périmée annulée", async (page) => {
    await startTransfer(page, "1500");
    await page.close();
    await store({ ...(await stored()), createdAt: Date.now() - 61_000 });

    page = await openWhatsApp();
    await waitTitle(page, "Traitement trop long");
    assert.equal((await readTx()).status, undefined);
    assert.equal(await stored(), undefined);
    assert.equal((await sent(page)).length, 0);
    await page.close();
  });

  await test("reprise : demande remplacée par une autre", async (page) => {
    await startTransfer(page, "1500");
    await page.close();
    await phone({ id: "autre", status: "ok" });

    page = await openWhatsApp();
    await waitTitle(page, "Suivi interrompu");
    assert.equal((await sent(page)).length, 0);
    await page.close();
  });

  await test("transfert bloqué : déblocage manuel", async (page) => {
    await startTransfer(page, "1500");
    await phone({ status: "progress" });
    await waitTitle(page, "Traitement en cours");
    await page.close();
    await store({ ...(await stored()), createdAt: Date.now() - 6 * 60_000 });

    page = await openWhatsApp();
    await waitTitle(page, "Transfert toujours en cours");
    assert.equal((await readTx()).status.stringValue, "progress");
    await page.click(".waplus-unblock");
    await page.waitForSelector(".waplus-send", { visible: true });
    assert.equal((await readTx()).status, undefined);
    assert.equal(await stored(), undefined);
    await page.close();
  });

  await test("nouvelle demande refusée si une autre est en cours ailleurs", async (page) => {
    await phone({ id: "ailleurs", status: "progress" });
    await openDialog(page, "24177123456");
    await page.type(".waplus-amount", "1500");
    await page.click(".waplus-send");
    await waitTitle(page, "Un transfert est déjà en cours");
    assert.equal((await readTx()).id.stringValue, "ailleurs");
    await page.click(".waplus-unblock");
    await page.waitForSelector(".waplus-send", { visible: true });
    await page.click(".waplus-send");
    await until(async () => (await readTx()).status?.stringValue === "pending", "demande créée");
  });

  await test("fenêtre fermée : le suivi continue sans se rouvrir", async (page) => {
    await startTransfer(page, "1500");
    await page.click(".waplus-progress .waplus-close");
    await phone({ status: "progress" });
    await pause(500);
    assert.equal(await page.$(".waplus-dialog"), null);
    await page.evaluate(() => mock.toggleMenu());
    await page.waitForSelector(".waplus-menu-item");
    await page.evaluate(() => document.querySelector(".waplus-menu-item").click());
    await waitTitle(page, "Traitement en cours");
    await page.click(".waplus-progress .waplus-close");
    await phone({ status: "ok" });
    await page.waitForFunction(() => mock.sent.length === 1);
  });

  await test("message non envoyé : renvoyé à la réouverture", async (page) => {
    await startTransfer(page, "1500");
    await page.evaluate(() => (mock.failSend = true));
    await phone({ status: "ok" });
    await page.waitForFunction(() =>
      document.querySelector(".waplus-subtitle").textContent.includes("pas le message")
    );
    await page.close();

    page = await openWhatsApp();
    await page.waitForFunction(() => mock.sent.length === 1);
    await page.close();
  });

  await test("backend : une seule demande simultanée, pas d'annulation en cours", async () => {
    const post = (id) => fetch(`${backendUrl}/${device}/077123456/500?id=${id}`, { method: "POST" });
    const statuses = (await Promise.all(["a", "b", "c"].map(post))).map((r) => r.status).sort();
    assert.deepEqual(statuses, [200, 409, 409]);
    const id = (await readTx()).id.stringValue;
    assert.equal((await post(id)).status, 200, "rejouer la même demande");
    await phone({ status: "progress" });
    const cancel = (query) => fetch(`${backendUrl}/cancel/${device}?${query}`);
    assert.equal((await cancel(`id=${id}`)).status, 409);
    assert.equal((await cancel("")).status, 409);
    assert.equal((await readTx()).status.stringValue, "progress");
    assert.equal((await cancel(`id=${id}&force=1`)).status, 200);
  });

  await test("montants hors limites refusés", async (page) => {
    await openDialog(page, "24177123456");
    for (const [amount, error] of [["50", "minimum"], ["500001", "maximum"], ["12a", "invalide"]]) {
      await page.$eval(".waplus-amount", (input) => (input.value = ""));
      await page.type(".waplus-amount", amount);
      const text = await page.$eval(".waplus-error", (e) => e.textContent);
      assert.ok(text.includes(error), `${amount} : ${text}`);
      assert.equal(await page.$eval(".waplus-send", (b) => b.disabled), true);
    }
  });

  await test("pas d'option pour un groupe ou un numéro étranger", async (page) => {
    const chats = [["24177123456-1", "g.us"], ["33612345678", "c.us"], ["123", "lid", "33612345678"]];
    for (const chat of chats) {
      await page.evaluate((args) => mock.openChat(...args), chat);
      await pause();
      await page.evaluate(() => mock.toggleMenu());
      await pause();
      assert.equal(await page.$(".waplus-menu-item"), null);
      await page.evaluate(() => mock.toggleMenu());
    }
  });

  await test("une erreur du script injecté apparaît dans les logs", async (page) => {
    const from = logs.length;
    await page.evaluate(() => {
      delete window.__waplusInjected;
      window.require = () => ({});
      const source = document.querySelector('script[src*="inject.js"]').src;
      document.head.append(Object.assign(document.createElement("script"), { src: source }));
    });
    await until(() => logs.slice(from).some((l) => l.startsWith("[exception]")), "exception capturée");
    logs.splice(from);
  });
} finally {
  await browser.close();
}

if (process.argv.includes("--logs")) console.log(logs.join("\n"));
process.exit(failed ? 1 : 0);
