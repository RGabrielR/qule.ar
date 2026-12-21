// Worker de Cloudflare que va adelante del entorno de prueba. Si la máquina está prendida, deja pasar todo. Si está
// apagada, en vez de un error muestra cuándo abre, con la cuenta regresiva. Es gratis y no guarda nada de quien entra.
import { APP_NAME, DEFAULT_THEME, FONTS_HREF, themes, tokensCss } from "@mortero/brand";
import { enArgentina, proximo } from "./horario.mjs";

const REPO = "https://github.com/RGabrielR/qule.ar";
const DIAS = ["lunes", "martes", "miércoles", "jueves", "viernes", "sábado", "domingo"];
// Lo que contesta Cloudflare cuando el túnel no tiene a nadie del otro lado. El 503 no está: lo usa la app.
const SIN_MAQUINA = new Set([502, 504, 520, 521, 522, 523, 524, 525, 526, 530]);
const TARDA = 10 * 60_000;

/** Los pedidos aprobados, que deja staging-pedidos.yml. Si algo falla, quedan los horarios fijos. */
async function pedidos(env) {
  try {
    const lista = await env.AGENDA?.get("pedidos", "json");
    return Array.isArray(lista) ? lista.filter((v) => Number.isFinite(v?.desde) && Number.isFinite(v?.hasta) && v.hasta > v.desde) : [];
  } catch {
    return [];
  }
}

const hora = (t) => enArgentina(t).hora.replace(/:00$/, "").replace(/^0/, "");

export function cuando(t, ahora) {
  const dia = enArgentina(t);
  if (dia.dia === enArgentina(ahora).dia) return `hoy a las ${hora(t)}`;
  if (dia.dia === enArgentina(ahora + 86_400_000).dia) return `mañana a las ${hora(t)}`;
  return `el ${DIAS[dia.semana - 1]} a las ${hora(t)}`;
}

export function textos(v, ahora) {
  if (!v.abierto) return { titulo: `Abrimos ${cuando(v.desde, ahora)}`, detalle: `Va a estar prendido hasta las ${hora(v.hasta)}, hora argentina.` };
  if (ahora - v.desde < TARDA) return { titulo: "Se está prendiendo", detalle: "Tarda un par de minutos. Esta página se actualiza sola." };
  return { titulo: "No está respondiendo", detalle: "A esta hora tendría que estar prendido. Puede que se esté publicando una versión nueva: probá en unos minutos." };
}

function pagina(v, ahora, nonce) {
  const t = textos(v, ahora);
  return `<!doctype html>
<html lang="es-AR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="robots" content="noindex">
<meta name="theme-color" content="${themes[DEFAULT_THEME].bg}">
<title>${t.titulo} · Entorno de prueba</title>
<link rel="stylesheet" href="${FONTS_HREF.replaceAll("&", "&amp;")}">
<style>
${tokensCss()}
* { box-sizing: border-box; }
body { margin: 0; min-height: 100dvh; display: grid; place-items: center; padding: 24px; background: var(--bg); color: var(--text); font: 400 var(--text-lg)/1.5 var(--font); }
main { width: 100%; max-width: 420px; display: grid; gap: 20px; }
h1, p { margin: 0; }
h1 { font: 800 var(--title-2xl)/1.1 var(--display); text-wrap: balance; }
.donde { color: var(--muted); font-size: var(--text-md); font-weight: 600; }
.muted { color: var(--muted); }
.cuenta { display: grid; grid-auto-flow: column; grid-auto-columns: 1fr; gap: 8px; }
.cuenta[hidden] { display: none; }
.cuenta div { background: var(--surface); border-radius: var(--radius-2xl); padding: 14px 4px; text-align: center; }
.cuenta b { display: block; font: 800 var(--title-2xl)/1.1 var(--display); font-variant-numeric: tabular-nums; }
.cuenta span { color: var(--muted); font-size: var(--text-xs); }
.acciones { display: grid; gap: 10px; }
a { display: grid; place-items: center; min-height: 48px; padding: 0 18px; border-radius: var(--radius-pill); font-weight: 600; text-decoration: none; }
.principal { background: var(--accent); color: var(--accent-ink); }
.otra { background: var(--surface); color: var(--text); }
a:focus-visible { outline: 2px solid var(--accent); outline-offset: 3px; }
</style>
<script nonce="${nonce}">try{var t=localStorage.getItem("mortero:tema");if(t)document.documentElement.dataset.theme=t}catch(e){}</script>
</head>
<body>
<main>
<p class="donde">Entorno de prueba de ${APP_NAME}</p>
<h1>${t.titulo}</h1>
<div class="cuenta" role="timer" aria-label="Cuánto falta" hidden></div>
<p class="muted">${t.detalle}</p>
<p class="muted">Acá se prueban los cambios antes de que lleguen a la app. Las personas, los grupos y los chats son inventados.</p>
<div class="acciones">
<a class="principal" href="${REPO}/issues/new?template=prueba.yml">Pedir otro horario</a>
<a class="otra" href="https://qule.ar">Ir a ${APP_NAME}</a>
</div>
</main>
<script nonce="${nonce}">
(function () {
  // Cuenta con el reloj de acá, no con el del celu, que puede estar mal
  var falta = ${v.abierto ? 0 : v.desde - ahora}, inicio = performance.now(), caja = document.querySelector(".cuenta");
  function pintar() {
    var s = Math.ceil((falta - (performance.now() - inicio)) / 1000);
    if (s <= 0) { caja.hidden = true; return false; }
    var partes = [[Math.floor(s / 86400), "días"], [Math.floor(s / 3600) % 24, "horas"], [Math.floor(s / 60) % 60, "minutos"], [s % 60, "segundos"]];
    if (!partes[0][0]) partes.shift();
    if (caja.children.length !== partes.length) caja.replaceChildren.apply(caja, partes.map(function () {
      var d = document.createElement("div"); d.append(document.createElement("b"), document.createElement("span")); return d;
    }));
    partes.forEach(function (p, i) { caja.children[i].firstChild.textContent = p[0]; caja.children[i].lastChild.textContent = p[0] === 1 ? p[1].slice(0, -1) : p[1]; });
    caja.hidden = false;
    return true;
  }
  var contando = pintar();
  if (contando) var reloj = setInterval(function () { if (!pintar()) { clearInterval(reloj); location.reload(); } }, 1000);
  // Cuando la app responde, se entra sola. Con la pantalla apagada o en otra pestaña, no pregunta.
  setInterval(function () {
    if (document.hidden || falta - (performance.now() - inicio) > ${TARDA}) return;
    fetch("/version.json", { cache: "no-store" }).then(function (r) { if (r.ok) location.reload(); }).catch(function () {});
  }, 20000);
})();
</script>
</body>
</html>`;
}

export default {
  async fetch(request, env, _ctx, ahora = Date.now()) {
    // El chat en vivo pasa derecho: si no hay nadie, la app ya sabe reintentar
    if (request.headers.get("upgrade")) return fetch(request);
    let r;
    try {
      r = await fetch(request);
    } catch {
      r = null;
    }
    if (r && !SIN_MAQUINA.has(r.status)) {
      // Que los buscadores no muestren el entorno de prueba
      const copia = new Response(r.body, r);
      copia.headers.set("x-robots-tag", "noindex, nofollow");
      return copia;
    }
    const v = proximo(ahora, await pedidos(env));
    const comunes = { "cache-control": "no-store", "x-robots-tag": "noindex, nofollow", "retry-after": String(v.abierto ? 60 : Math.ceil((v.desde - ahora) / 1000)) };
    const pideHtml = ["GET", "HEAD"].includes(request.method) && (request.headers.get("accept") ?? "").includes("text/html");
    if (!pideHtml) {
      const { titulo } = textos(v, ahora);
      return Response.json({ error: `El entorno de prueba está apagado. ${titulo}.` }, { status: 503, headers: comunes });
    }
    const nonce = crypto.randomUUID();
    return new Response(pagina(v, ahora, nonce), {
      status: 503,
      headers: {
        ...comunes,
        "content-type": "text/html; charset=utf-8",
        "x-content-type-options": "nosniff",
        "referrer-policy": "no-referrer",
        "content-security-policy": `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
      },
    });
  },
};
