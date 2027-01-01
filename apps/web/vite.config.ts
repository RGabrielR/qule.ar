import { readdirSync, readFileSync } from "node:fs";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { APP_DESCRIPTION, APP_NAME, APP_SLOGAN, DEFAULT_THEME, FONTS_HREF, appShortName, appTitle, isStaging, themes, tokensCss, webManifest } from "@mortero/brand";

/**
 * Lleva la marca (packages/brand) a la web:
 * - `import "virtual:brand.css"` da todas las variables CSS (colores, temas, tamaños, radios…)
 * - completa los %MARCADORES% de index.html (nombre, color de la barra, fuentes, tema guardado, tags para redes)
 * - arma /manifest.webmanifest
 * - en staging (según APP_URL), cambia los íconos por los suyos y avisa al código con __STAGING__ (ver src/staging.ts)
 */
function brand(): Plugin {
  const CSS_ID = "virtual:brand.css";
  // Aplica el tema guardado antes de pintar, así no parpadea el oscuro al abrir en penumbra
  const colors = JSON.stringify(Object.fromEntries(Object.entries(themes).map(([k, v]) => [k, v.bg])));
  const themeScript =
    `(function(){try{var t=localStorage.getItem("mortero:tema"),c=${colors};` +
    `if(t&&t!==${JSON.stringify(DEFAULT_THEME)}&&c[t]){document.documentElement.dataset.theme=t;` +
    `document.querySelector('meta[name="theme-color"]').setAttribute("content",c[t]);}}catch(e){}})();`;
  // URL pública para og:url, canonical y og:image (los crawlers no resuelven rutas relativas).
  // En Docker llega por --build-arg (ver Dockerfile); el default es producción.
  const siteUrl = (process.env.APP_URL ?? "https://qule.ar").replace(/\/+$/, "");
  const staging = isStaging(siteUrl);
  const manifest = JSON.stringify(webManifest(staging), null, 2);
  const vars: Record<string, string> = {
    APP_NAME,
    APP_TITLE: appTitle(staging),
    APP_SHORT_NAME: appShortName(staging),
    APP_DESCRIPTION,
    APP_SLOGAN,
    SITE_URL: siteUrl,
    THEME_COLOR: themes[DEFAULT_THEME].bg,
    FONTS_HREF,
    THEME_SCRIPT: themeScript,
  };
  return {
    name: "brand",
    config: () => ({ define: { __STAGING__: JSON.stringify(staging) } }),
    resolveId: (id) => (id === CSS_ID ? "\0" + CSS_ID : undefined),
    load: (id) => (id === "\0" + CSS_ID ? tokensCss() : undefined),
    transformIndexHtml: {
      order: "pre",
      handler: (html) => html.replace(/%([A-Z_]+)%/g, (m, k: string) => vars[k] ?? m),
    },
    configureServer(server) {
      server.middlewares.use("/manifest.webmanifest", (_req, res) => {
        res.setHeader("Content-Type", "application/manifest+json");
        res.end(manifest);
      });
    },
    generateBundle() {
      this.emitFile({ type: "asset", fileName: "manifest.webmanifest", source: manifest });
      // Se llaman igual que los de public/ y quedan en su lugar: así también los usan los mails y las notificaciones
      if (!staging) return;
      const dir = new URL("./brand/staging/", import.meta.url);
      for (const file of readdirSync(dir)) this.emitFile({ type: "asset", fileName: file, source: readFileSync(new URL(file, dir)) });
    },
  };
}

/**
 * Versión de la web: un sello por cada build. Va dentro del código (__APP_VERSION__) y en /version.json.
 * La app instalada en el celu no se recarga nunca sola, así que compara las dos para avisar que hay una nueva
 * (ver components/UpdateBanner.tsx).
 */
function version(): Plugin {
  const id = process.env.APP_VERSION || new Date().toISOString().replace(/\D/g, "").slice(0, 14);
  const json = JSON.stringify({ version: id });
  return {
    name: "version",
    config: () => ({ define: { __APP_VERSION__: JSON.stringify(id) } }),
    configureServer(server) {
      server.middlewares.use("/version.json", (_req, res) => {
        res.setHeader("Content-Type", "application/json");
        res.setHeader("Cache-Control", "no-store");
        res.end(json);
      });
    },
    generateBundle() {
      this.emitFile({ type: "asset", fileName: "version.json", source: json });
    },
  };
}

// En desarrollo, Vite hace de proxy al API para que todo quede en el mismo origen (cookies de sesión).
export default defineConfig({
  plugins: [react(), brand(), version()],
  server: {
    port: 5173,
    proxy: {
      "/api": "http://localhost:3001",
      "/socket.io": { target: "http://localhost:3001", ws: true },
    },
  },
});
