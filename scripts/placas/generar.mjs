// Arma las placas para las redes de qule.ar a partir de un JSON. Guía: scripts/placas/README.md
// Uso: npm run placas -- scripts/placas/ejemplos/wrapped-2026.json [--salida carpeta]
import { chromium } from "@playwright/test";
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { APP_NAME, FONTS_HREF, alpha, fonts, palette, themes } from "../../packages/brand/src/index.ts";

const root = fileURLToPath(new URL("../..", import.meta.url));
const here = join(root, "scripts/placas");
const REACCIONES = join(root, "apps/web/public/reacciones");
const FORMATOS = [
  { nombre: "4x5", alto: 1350 }, // X e Instagram
  { nombre: "9x16", alto: 1920 }, // TikTok e historias: con aire arriba y abajo para los botones de la app
];

const salir = (m) => { console.error(m); process.exit(1); };
const args = process.argv.slice(2);
const iSalida = args.indexOf("--salida");
const salida = iSalida >= 0 ? args.splice(iSalida, 2)[1] : null;
if (!args[0] || (iSalida >= 0 && !salida)) salir("Uso: npm run placas -- <archivo.json> [--salida carpeta]");
const archivo = resolve(args[0]);
const tanda = JSON.parse(readFileSync(archivo, "utf8"));
const out = resolve(salida ?? join(root, "placas", basename(archivo, ".json")));

// ---------- Textos ----------
// Todo se escapa: el JSON es texto, no HTML. Solo se puede marcar *degradé*, **negrita** y saltos de línea.
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const texto = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, "<b>$1</b>").replace(/\*(.+?)\*/g, '<span class="grad">$1</span>').replaceAll("\n", "<br>");

// ---------- Dibujos ----------
const svgs = (dir) => readdirSync(dir).filter((f) => f.endsWith(".svg")).map((f) => f.slice(0, -4));
const propios = svgs(join(here, "dibujos")), reacciones = svgs(REACCIONES);
let usados = 0;
function dibujo(nombre) {
  if (propios.includes(nombre)) {
    // Va adentro de la página para que use las letras de la marca. Cada copia lleva sus propios id.
    const p = `d${usados++}-`;
    return readFileSync(join(here, "dibujos", `${nombre}.svg`), "utf8").replace("<svg ", '<svg class="dibujo" ')
      .replace(/\bid="/g, `id="${p}`).replace(/url\(#/g, `url(#${p}`);
  }
  if (reacciones.includes(nombre)) return `<img class="dibujo" alt="" src="data:image/svg+xml;base64,${readFileSync(join(REACCIONES, `${nombre}.svg`)).toString("base64")}">`;
  throw new Error(`No existe el dibujo "${nombre}". Hay: ${[...propios, ...reacciones].join(", ")}`);
}

// ---------- Plantillas ----------
const grande = (p) => (p.dibujo ? `<div class="hero">${dibujo(p.dibujo)}</div>` : '<div class="hero"></div>');
const opcional = (v, f) => (v ? f(v) : "");
const bajada = (p) => opcional(p.bajada, (b) => `<p class="lead">${texto(b)}</p>`);
// data-max: tamaño de letra más grande. data-lineas: cuántas líneas puede ocupar. La letra se achica sola hasta entrar.
const titulo = (t, max, lineas, clase = "") => `<h1 class="${clase}" data-max="${max}" data-lineas="${lineas}">${texto(t)}</h1>`;
const TIPOS = {
  portada: (p) => `${titulo(p.titulo, 176, 3, "cover")}${bajada(p)}${grande(p)}${opcional(p.fondo, (f) => `<div class="fondo">${esc(f)}</div>`)}`,
  destacado: (p) => `<div class="kick">${texto(p.categoria)}${opcional(p.chip, (c) => ` <span class="chip">${esc(c)}</span>`)}</div>${p.items
    .map((i) => `${titulo(`*${i.nombre}*`, p.items.length > 1 ? 126 : 196, 2)}${opcional(i.detalle, (d) => `<p class="by">${texto(d)}</p>`)}`).join("")}${grande(p)}`,
  novedad: (p) => `${titulo(p.titulo, 124, 3, "nov")}${bajada(p)}${grande(p)}${opcional(p.datos, (ds) => `<div class="datos">${ds
    .map((d) => `<div class="dato"><h3>${esc(d.categoria)}</h3><b>${texto(d.nombre)}</b>${opcional(d.detalle, (t) => `<p>${texto(t)}</p>`)}</div>`).join("")}</div>`)}`,
  lista: (p) => `${titulo(p.titulo, 100, 2, "lis")}<div class="filas">${p.filas
    .map((f) => `<div class="fila">${opcional(f.dibujo, dibujo)}<div><h3>${esc(f.categoria)}</h3><b>${texto(f.nombre)}</b>${opcional(f.detalle, (d) => `<small>${texto(d)}</small>`)}</div></div>`).join("")}</div>`,
};
const OBLIGATORIOS = { portada: ["titulo"], destacado: ["categoria", "items"], novedad: ["titulo"], lista: ["titulo", "filas"] };

const errores = [];
if (!Array.isArray(tanda.placas) || !tanda.placas.length) salir('El JSON tiene que tener "placas", con al menos una.');
tanda.placas.forEach((p, i) => {
  const donde = `placa ${i + 1}`;
  if (!Object.hasOwn(TIPOS, p.tipo)) return errores.push(`${donde}: el tipo "${p.tipo}" no existe. Hay: ${Object.keys(TIPOS).join(", ")}`);
  if (!/^[a-z0-9-]+$/.test(p.nombre ?? "")) errores.push(`${donde}: falta "nombre", en minúsculas y con guiones (es el nombre del archivo)`);
  for (const c of OBLIGATORIOS[p.tipo]) if (!p[c]?.length) errores.push(`${donde}: falta "${c}"`);
  if (!p.alt) errores.push(`${donde}: falta "alt", el texto para quien no ve la imagen`);
});
if (errores.length) salir(errores.join("\n"));

// ---------- Página ----------
const t = themes.oscuro;
const vars = { ...t, accent: palette.accent, accent2: palette.accent2, ink: palette.accentInk, accentSoft: alpha(palette.accent, 0.16), accentLine: alpha(palette.accent, 0.55),
  display: `"${fonts.display.family}"`, body: `"${fonts.text.family}"` };
const variables = `:root{${Object.entries(vars).map(([k, v]) => `--${k}:${v}`).join(";")}}`;
const css = readFileSync(join(here, "placas.css"), "utf8");
const [marca, punto] = [APP_NAME.slice(0, APP_NAME.indexOf(".")), APP_NAME.slice(APP_NAME.indexOf("."))];
const icono = `data:image/svg+xml;base64,${readFileSync(join(root, "apps/web/brand/icono.svg")).toString("base64")}`;
function pagina(p, i, formato) {
  const puntos = tanda.placas.length > 1 && !p.suelta ? `<div class="dots">${tanda.placas.map((_, j) => `<i${i === j ? ' class="on"' : ""}></i>`).join("")}</div>` : "";
  const etiqueta = p.etiqueta ?? tanda.etiqueta;
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><link href="${esc(FONTS_HREF)}" rel="stylesheet"><style>${variables}${css}</style></head>
<body class="f${formato.nombre}" style="height:${formato.alto}px"><div class="slide ${p.tipo}"><div class="glow glow--a"></div><div class="glow glow--${i % 2 ? "c" : "b"}"></div><div class="grain"></div>
<div class="top"><img src="${icono}" alt=""><div class="wm">${marca}<span>${punto}</span></div>${opcional(etiqueta, (e) => `<div class="pill">${esc(e)}</div>`)}</div>
${TIPOS[p.tipo](p)}<div class="foot">${puntos}<span>${texto(p.pie ?? `**${APP_NAME}**`)}</span></div></div></body></html>`;
}

// Corre en la página: achica los títulos hasta que entren y avisa lo que se sale o quedó muy chico
function acomodar(conDibujo) {
  const slide = document.querySelector(".slide"), est = getComputedStyle(slide);
  const izq = parseFloat(est.paddingLeft), der = slide.clientWidth - parseFloat(est.paddingRight);
  const ancho = (e) => { const r = document.createRange(); r.selectNodeContents(e); return r.getBoundingClientRect(); };
  const mal = [];
  for (const h of document.querySelectorAll("h1")) {
    let s = Number(h.dataset.max);
    const entra = () => { h.style.fontSize = `${s}px`; return ancho(h).right <= der + 1 && h.getBoundingClientRect().height <= s * (0.92 * Number(h.dataset.lineas) + 0.3); };
    while (!entra() && s > 60) s -= 2;
    if (!entra()) mal.push(`el título "${h.textContent}" es muy largo`);
  }
  for (const e of document.querySelectorAll(".slide p, .slide b, .slide small, .slide h3, .kick, .pill")) {
    const r = ancho(e);
    if (r.right > der + 2 || r.left < izq - 2) mal.push(`"${e.textContent.slice(0, 40)}" se sale del margen`);
  }
  for (const f of document.querySelectorAll(".fila, .dato")) if (f.scrollHeight > f.clientHeight + 1) mal.push(`"${f.textContent.trim().slice(0, 40)}" no entra en su recuadro`);
  if (document.querySelector(".foot").getBoundingClientRect().bottom > slide.clientHeight - parseFloat(est.paddingBottom) + 2) mal.push("hay demasiado texto: el pie se va de la placa");
  const d = document.querySelector(".hero .dibujo");
  if (conDibujo && d.getBoundingClientRect().height < 200) mal.push("queda poco lugar para el dibujo: sacá texto");
  if (!document.fonts.check('800 40px "Bricolage Grotesque"') || !document.fonts.check("400 20px Inter")) mal.push("no cargaron las letras de la marca: revisá la conexión");
  return mal;
}

// ---------- Imágenes ----------
const exe = process.env.PLACAS_CHROMIUM;
const browser = await chromium.launch(exe ? { executablePath: exe } : {}).catch((e) => salir(`${e.message}\n\nSi falta el navegador: npx playwright install chromium`));
try {
  await Promise.all(FORMATOS.map(async (formato) => {
    const dir = join(out, formato.nombre);
    mkdirSync(dir, { recursive: true });
    const page = await browser.newPage({ viewport: { width: 1080, height: formato.alto } });
    for (const [i, p] of tanda.placas.entries()) {
      await page.setContent(pagina(p, i, formato), { waitUntil: "networkidle" });
      await page.evaluate(() => document.fonts.ready);
      for (const m of await page.evaluate(acomodar, Boolean(p.dibujo))) errores.push(`${formato.nombre}/${p.nombre}: ${m}`);
      await page.screenshot({ path: join(dir, `${String(i + 1).padStart(2, "0")}-${p.nombre}.png`) });
    }
    await page.close();
  }));
  // Todas juntas, para revisarlas de un vistazo
  const page = await browser.newPage({ viewport: { width: 1320, height: 800 } });
  const fila = (f) => tanda.placas.map((p, i) => `<img src="data:image/png;base64,${readFileSync(join(out, f.nombre, `${String(i + 1).padStart(2, "0")}-${p.nombre}.png`)).toString("base64")}">`).join("");
  await page.setContent(`<style>body{margin:0;padding:10px;background:${t.surface3};display:grid;grid-template-columns:repeat(4,1fr);gap:10px;width:1300px}img{width:100%}hr{grid-column:1/-1;width:100%}</style>${FORMATOS.map(fila).join("<hr>")}`, { waitUntil: "load" });
  await page.screenshot({ path: join(out, "hoja.png"), fullPage: true });
} finally {
  await browser.close();
}
writeFileSync(join(out, "alt.md"), `# Textos alternativos\n\n${tanda.placas.map((p, i) => `**${String(i + 1).padStart(2, "0")}-${p.nombre}:** ${p.alt}`).join("\n\n")}\n`);
console.log(`${tanda.placas.length} placas en ${FORMATOS.length} formatos: ${out}`);
if (errores.length) salir(`\nPara corregir:\n- ${errores.join("\n- ")}`);
