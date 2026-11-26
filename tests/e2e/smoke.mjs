// Teste de fumaça no navegador (sem backend): navegação, upload com leitura local do STL e layout no celular.
// Uso: npm run build && npx vite preview --port 4173 & node tests/e2e/smoke.mjs
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
const require = createRequire(import.meta.url);
const { chromium, devices } = require("playwright");
const here = path.dirname(fileURLToPath(import.meta.url));
const BASE = process.env.BASE_URL || "http://localhost:4173";
const out = process.env.SHOTS || here;
let failures = 0;
const check = (ok, msg) => { console.log(`${ok ? "ok  " : "FALHOU"} ${msg}`); if (!ok) failures++; };

const browser = await chromium.launch({ args: ["--use-gl=swiftshader", "--enable-webgl", "--ignore-gpu-blocklist"] });
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));

await page.goto(BASE);
check(await page.getByRole("heading", { name: /Da sua ideia à peça/ }).isVisible(), "home carrega");
check(await page.getByText("Backend não conectado").isVisible(), "aviso de backend ausente aparece sem variáveis");
await page.screenshot({ path: `${out}/home.png` });

await page.getByRole("link", { name: "Enviar arquivo" }).first().click();
await page.waitForURL(/\/enviar/);
await page.setInputFiles('input[type="file"]', path.join(here, "caixa_40x30x20.stl"));
await page.waitForSelector("canvas", { timeout: 10000 });
const dims = await page.getByText(/40,0 × 30,0 × 20,0 mm/).isVisible();
check(dims, "STL lido no navegador: 40 × 30 × 20 mm");
check(await page.getByText(/24,0 cm³/).isVisible(), "volume calculado: 24 cm³");
check(await page.getByRole("link", { name: /Entre para ver o preço fechado/ }).isVisible(), "preço fechado pede login");
await page.waitForTimeout(500);
await page.screenshot({ path: `${out}/upload.png` });

for (const [route, text] of [["/galeria", "Galeria"], ["/nomes", "Nomes e letreiros 3D"], ["/ia", "Crie com IA"], ["/modelagem", "Modelagem sob encomenda"], ["/politicas/conteudo", "Política de conteúdo"], ["/admin", "Entrar"]]) {
  await page.goto(BASE + route);
  check(await page.getByRole("heading", { name: text }).first().waitFor({ timeout: 8000 }).then(() => true).catch(() => false), `rota ${route}`);
}
await page.goto(BASE + "/nomes");
await page.waitForSelector("canvas", { timeout: 10000 }).catch(() => null);
await page.waitForTimeout(800);
await page.screenshot({ path: `${out}/nomes.png` });

const mobile = await browser.newPage({ ...devices["iPhone 13"] });
await mobile.goto(BASE + "/enviar");
const scroll = await mobile.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
check(scroll <= 1, `celular sem rolagem horizontal (${scroll}px)`);
await mobile.screenshot({ path: `${out}/celular.png` });

check(errors.length === 0, `sem erros de JavaScript${errors.length ? ": " + errors.join(" | ") : ""}`);
await browser.close();
if (failures) { console.error(`${failures} verificação(ões) falharam`); process.exit(1); }
console.log("FUMAÇA OK");
