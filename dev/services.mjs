// Démarre l'émulateur Firestore (8085) puis les fonctions et le simulateur (8888).
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const here = fileURLToPath(new URL(".", import.meta.url));
const children = [];
let stopping = false;

function run(bin, args, cwd) {
  const child = spawn(bin, args, { cwd, stdio: ["ignore", "inherit", "inherit"] });
  children.push(child);
  child.on("error", (e) => stop(e.message));
  child.on("exit", (code) => stop(`${args[0]} s'est arrêté (${code})`));
}

function stop(reason) {
  if (stopping) return;
  stopping = true;
  console.log(`Arrêt des services : ${reason}`);
  for (const child of children) child.kill("SIGINT");
}

process.on("SIGINT", () => stop("SIGINT"));
process.on("SIGTERM", () => stop("SIGTERM"));

run(
  `${here}node_modules/.bin/firebase`,
  ["emulators:start", "--only", "firestore", "--project", "enonce-4c66f"],
  here
);
run(
  `${here}../backend/node_modules/.bin/netlify`,
  ["dev", "--offline", "--no-open"],
  `${here}../backend`
);
