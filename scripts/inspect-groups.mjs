/**
 * Imprime a resposta CRUA de GET /group/list, para confirmar os nomes dos campos
 * antes de confiar no normalizador.
 *
 *   npm run inspect:groups
 *   npm run inspect:groups -- --force        (força atualizacao do cache de grupos)
 *   npm run inspect:groups -- --participants (inclui os participantes na resposta)
 *
 * Le UAZAPI_BASE_URL e UAZAPI_ADMIN_TOKEN de .env.local (ou do ambiente).
 */

import fs from "node:fs";
import path from "node:path";

function carregarEnvLocal() {
  const arquivo = path.join(process.cwd(), ".env.local");
  if (!fs.existsSync(arquivo)) return;
  for (const linha of fs.readFileSync(arquivo, "utf8").split(/\r?\n/)) {
    const m = linha.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (!m) continue;
    const valor = m[2].replace(/^["']|["']$/g, "");
    if (!process.env[m[1]]) process.env[m[1]] = valor;
  }
}

carregarEnvLocal();

const base = (process.env.UAZAPI_BASE_URL || "").replace(/\/+$/, "");
const token = process.env.UAZAPI_ADMIN_TOKEN || "";

if (!base || !token) {
  console.error("Faltam UAZAPI_BASE_URL e/ou UAZAPI_ADMIN_TOKEN (.env.local ou ambiente).");
  process.exit(1);
}

const force = process.argv.includes("--force");
const comParticipantes = process.argv.includes("--participants");

const url = new URL(`${base}/group/list`);
url.searchParams.set("noparticipants", String(!comParticipantes));
if (force) url.searchParams.set("force", "true");

console.log(`GET ${url.toString()}`);
console.log("-".repeat(70));

const resposta = await fetch(url, { headers: { token }, cache: "no-store" });
const texto = await resposta.text();

console.log(`HTTP ${resposta.status} ${resposta.statusText}`);

let dados;
try {
  dados = JSON.parse(texto);
} catch {
  console.log("resposta nao e JSON:\n", texto.slice(0, 2000));
  process.exit(1);
}

console.log("\n=== JSON CRU (primeiros 2 grupos) ===");
const lista = Array.isArray(dados) ? dados : dados?.groups;
console.log(JSON.stringify(Array.isArray(lista) ? lista.slice(0, 2) : dados, null, 2).slice(0, 4000));

if (!Array.isArray(lista)) {
  console.log("\nA resposta nao tem um array de grupos. Chaves do topo:", Object.keys(dados || {}));
  process.exit(1);
}

console.log(`\n=== ${lista.length} grupo(s). Chaves presentes no primeiro objeto ===`);
console.log(Object.keys(lista[0] || {}).join(", "));

console.log("\n=== O que o normalizador extrairia ===");
const { normalizarGrupos } = await import("../lib/uazapi-groups.ts");
console.table(normalizarGrupos(dados).slice(0, 10));
