/**
 * La marca de qule.ar, en un solo lugar.
 *
 * Todo lo que define cómo se ve y cómo se llama la app sale de acá:
 * - la web: las variables CSS (las genera `tokensCss()`; vite.config.ts las inyecta), el manifest y el <head>
 * - el API: el nombre en notificaciones y mails, y los colores de los mails
 *
 * Reglas (las controla `npm run lint`):
 * - En el CSS no se escriben colores, radios, sombras, capas (z-index), fuentes ni tamaños de letra sueltos:
 *   se usa la variable que corresponde. Si falta una, se agrega acá y se documenta en docs/LOOK.md.
 * - Los nombres son por uso ("--danger-soft"), no por valor ("--rojo-claro"), así se puede cambiar el
 *   valor sin tocar cada pantalla.
 *
 * Guía completa: docs/LOOK.md
 */

// ---------- Nombre ----------

/** Nombre de la app. Para renombrarla alcanza con cambiar esto. */
export const APP_NAME = "qule.ar";
export const APP_DESCRIPTION = "App comunitaria, gratuita y de código abierto para conocer gente y charlar en grupos.";
/** El lema: va con el logo (login, mails, README, piezas para redes). Elegido en la discusión de Look and feel. */
export const APP_SLOGAN = "Poné la pava.";

// ---------- Colores ----------

/** Colores que no cambian con el tema. */
export const palette = {
  /** Brasa: botones principales, lo que está activo. Se usa poco: si todo es naranja, nada se destaca. */
  accent: "#ff6a3d",
  /** Brasa más clara: hover del botón principal, links y texto sobre fondos brasa suaves. */
  accent2: "#ff8a63",
  /** Texto sobre brasa. */
  accentInk: "#1a0d08",
  /** Blanco: borde de citas sobre burbujas propias, para que se distinga del fondo brasa. */
  quoteLine: "#ffffff",
  /** Mensajes en cola del antispam, avisos informativos, favoritos. */
  queue: "#f5b84a",
  /** Borrar, bloquear, errores. */
  danger: "#ff4d6d",
  danger2: "#ff6680",
  dangerInk: "#ffffff",
  /** En línea, todo bien. */
  ok: "#4fd18b",
  /** Fondo detrás de fotos y videos a pantalla completa, y lo que va encima. */
  mediaBg: "#000000",
  onMedia: "#ffffff",
} as const;

export type ThemeColors = {
  /** Fondo de la app. También es el color de la barra del navegador y del manifest. */
  bg: string;
  /** Tarjetas, barras, hojas. */
  surface: string;
  /** Inputs, burbujas, botones secundarios. */
  surface2: string;
  /** Hover y lo que va encima de surface2. */
  surface3: string;
  /** Bordes y separadores. */
  line: string;
  text: string;
  /** Texto secundario. */
  muted: string;
};

/**
 * Los temas. No hay modo claro "blanco": la app tiene que poder abrirse en el colectivo sin que se note.
 * - oscuro: el de siempre, casi negro con un toque violeta. Es el tema por defecto.
 * - penumbra: un oscuro más suave para usar de día o con mucho brillo.
 * El acento y los colores de estado son los mismos en los dos.
 */
export const themes = {
  oscuro: {
    bg: "#0c0b0d",
    surface: "#151318",
    surface2: "#1e1b22",
    surface3: "#29252e",
    line: "#2e2a33",
    text: "#f2eef5",
    muted: "#9b94a4",
  },
  penumbra: {
    bg: "#2a2631",
    surface: "#332e3b",
    surface2: "#3d3746",
    surface3: "#484151",
    line: "#544c5e",
    text: "#f7f4fa",
    muted: "#bfb7c9",
  },
} as const satisfies Record<string, ThemeColors>;

export type ThemeName = keyof typeof themes;
export const DEFAULT_THEME: ThemeName = "oscuro";
export const THEME_LABELS: Record<ThemeName, string> = { oscuro: "Oscuro", penumbra: "Penumbra" };

/**
 * Mails: van sobre fondo claro porque muchos clientes de correo no respetan el modo oscuro.
 * Mismo acento, grises con el mismo toque violeta.
 */
export const mail = {
  bg: "#f4f1f6",
  card: "#ffffff",
  title: "#141216",
  text: "#2b2730",
  muted: "#8a8392",
  /** Brasa un poco más oscura: sobre blanco, #ff6a3d no se lee bien en texto chico. */
  link: "#e2532a",
  accent: palette.accent,
  accentInk: palette.accentInk,
} as const;

/** Un color #rrggbb con transparencia (0 a 1), como rgba(). */
export function alpha(hex: string, a: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
}

// ---------- Tipografía ----------

export const fonts = {
  /** Texto de toda la app. */
  text: { family: "Inter", weights: [400, 500, 600, 700] },
  /** Logo en texto y títulos grandes. */
  display: { family: "Bricolage Grotesque", weights: [600, 800] },
} as const;

const fallback = 'system-ui, -apple-system, "Segoe UI", sans-serif';

/** Link de Google Fonts con exactamente los pesos que se usan (si falta un peso, el navegador inventa una negrita fea). */
export const FONTS_HREF =
  "https://fonts.googleapis.com/css2?family=" +
  `${fonts.display.family.replaceAll(" ", "+")}:opsz,wght@${fonts.display.weights.map((w) => `12..96,${w}`).join(";")}` +
  `&family=${fonts.text.family}:wght@${fonts.text.weights.join(";")}&display=swap`;

/** Tamaños de letra. El texto base es de 15 px. */
export const fontSizes = {
  "text-2xs": "11px",
  "text-xs": "12px",
  "text-sm": "13px",
  "text-md": "14px",
  "text-base": "15px",
  "text-lg": "16px",
  "text-xl": "18px",
  /** Campos donde se escribe. Con menos de 16 px el iPhone hace zoom al tocarlos y la pantalla queda ampliada. */
  "text-input": "16px",
  "title-xs": "20px",
  "title-sm": "22px",
  "title-md": "24px",
  "title-lg": "26px",
  "title-xl": "28px",
  "title-2xl": "32px",
  "title-3xl": "34px",
  /** Inicial grande cuando no hay foto (grilla y perfil). */
  "display-md": "40px",
  "display-xl": "120px",
  /** El nombre de la app en la pantalla de bienvenida. */
  "wordmark-hero": "clamp(48px, 14vw, 72px)",
} as const;

// ---------- Formas ----------

/** Bordes redondeados. Tarjetas: xl (14 px). Botones, chips y contadores: pill. */
export const radii = {
  hair: "3px",
  xs: "6px",
  sm: "8px",
  md: "10px",
  lg: "12px",
  xl: "14px",
  "2xl": "18px",
  "3xl": "20px",
  "4xl": "22px",
  pill: "999px",
} as const;

/** Capas: qué va encima de qué. */
export const zIndex = {
  /** Adornos detrás del contenido, dentro de un contenedor con `isolation: isolate`. */
  behind: -1,
  raised: 1,
  sticky: 2,
  menu: 5,
  sheet: 20,
  toast: 30,
  viewer: 40,
  lightbox: 100,
} as const;

// ---------- Movimiento ----------

/**
 * Curvas y duraciones de las animaciones. Todo lo que se mueve usa estas, así la app se siente igual en todos lados.
 * Solo se anima transform y opacity (no tamaños ni posiciones), y siempre con una variante para movimiento reducido.
 */
export const motion = {
  /** Entrar, salir, responder a un toque: arranca rápido y frena suave. */
  "ease-out": "cubic-bezier(0.23, 1, 0.32, 1)",
  /** Algo que ya está en pantalla y se mueve o cambia de tamaño. */
  "ease-in-out": "cubic-bezier(0.77, 0, 0.175, 1)",
  /** Hojas que suben desde abajo, como en iOS. */
  "ease-sheet": "cubic-bezier(0.32, 0.72, 0, 1)",
  /** Respuesta a un toque (botones, chips). */
  "dur-press": "120ms",
  /** Fundidos chicos: fotos que terminan de cargar, avisos. */
  "dur-fast": "180ms",
  /** Lo que aparece en una lista, menús. */
  "dur-base": "240ms",
  /** Cambio de pantalla. */
  "dur-page": "280ms",
  /** Hojas y diálogos. */
  "dur-sheet": "320ms",
  /**
   * Lo que hay que mantener apretado algo para abrir su menú (y lo que tarda en achicarse mientras tanto).
   * 400 ms es lo que usa Android (ViewConfiguration.DEFAULT_LONG_PRESS_TIMEOUT); iOS no publica un valor fijo.
   */
  "dur-hold": "400ms",
  /** Una vuelta de una reacción animada (las de Año Nuevo): el gesto y un descanso. */
  "dur-reaction": "2s",
  /** Lo que tarda una estrellita en cruzar la pantalla (Año Nuevo). Es fondo: tiene que ser lento. */
  "dur-star-fall": "16s",
  /** La lluvia corta: a las 12 y cuando alguien reacciona con Brindis. */
  "dur-star-shower": "3s",
  /** El "¡Feliz 2027!" de las 12: aparece, se queda y se va. */
  "dur-midnight": "8s",
  /** Cada fuego artificial de las 12: sube, se abre y se apaga. */
  "dur-firework": "2.2s",
  /** Separación entre elementos que entran escalonados. */
  stagger: "35ms",
  /** Pulso de los esqueletos mientras se espera (una ida; vuelve con `alternate`). */
  "dur-pulse": "900ms",
} as const;

// ---------- CSS ----------

const night = themes.oscuro;

/** Variables que dependen del tema. */
function themeVars(t: ThemeColors): Record<string, string> {
  return {
    bg: t.bg,
    surface: t.surface,
    "surface-2": t.surface2,
    "surface-3": t.surface3,
    line: t.line,
    text: t.text,
    muted: t.muted,
  };
}

/** Variables iguales en todos los temas. */
function globalVars(): Record<string, string> {
  const p = palette;
  return {
    accent: p.accent,
    "accent-2": p.accent2,
    "accent-ink": p.accentInk,
    "quote-line": p.quoteLine,
    "accent-ink-muted": alpha(p.accentInk, 0.65),
    "accent-soft": alpha(p.accent, 0.14),
    "accent-glow": alpha(p.accent, 0.18),
    "accent-line": alpha(p.accent, 0.5),

    queue: p.queue,
    "queue-soft": alpha(p.queue, 0.1),
    "queue-line": alpha(p.queue, 0.25),
    "queue-strong": alpha(p.queue, 0.5),

    danger: p.danger,
    "danger-2": p.danger2,
    "danger-ink": p.dangerInk,
    "danger-soft": alpha(p.danger, 0.12),
    "danger-line": alpha(p.danger, 0.25),
    "danger-strong": alpha(p.danger, 0.5),

    ok: p.ok,

    // Las estrellitas que caen: las de Año Nuevo y las del tema de un chat
    star: newYear.gold2,

    // Sobre fotos y videos: siempre oscuro, sin importar el tema, para que el texto se lea.
    "media-bg": p.mediaBg,
    "on-media": p.onMedia,
    "on-media-faint": alpha(p.onMedia, 0.08),
    "on-media-track": alpha(p.onMedia, 0.2),
    "on-media-dim": alpha(p.onMedia, 0.3),
    "on-media-muted": alpha(night.text, 0.75),
    "on-media-soft": alpha(night.text, 0.85),
    "scrim-light": alpha(night.bg, 0.6),
    scrim: alpha(night.bg, 0.75),
    "scrim-fade": alpha(night.bg, 0.88),
    "scrim-strong": alpha(night.bg, 0.95),
    backdrop: alpha("#000000", 0.6),

    "shadow-pop": `0 12px 30px ${alpha("#000000", 0.5)}`,
    "shadow-icon": `0 1px 2px ${alpha("#000000", 0.6)}`,
    "shadow-ring-ok": `0 0 0 2px ${alpha(p.ok, 0.25)}`,

    // Cuánto se desenfoca una foto explícita tapada (features/explicit): en la grilla y en la portada del perfil
    "explicit-blur-tile": "16px",
    "explicit-blur-cover": "28px",
    // En las fotitos redondas (chat general, mensajes, grupos): son chicas, con menos alcanza
    "explicit-blur-avatar": "6px",

    // Logo en texto (Wordmark): "qule" en el crema del mate y ".ar" con su degradé, igual que en docs/marca.
    // Los colores salen del dibujo original (apps/web/brand/icono.svg).
    "logo-cream": "#f9eee2",
    "logo-gradient": "linear-gradient(180deg, #fcb000, #fc5917 50%, #fc0c4e)",

    // El botón "Seguir con Google" respeta los colores de Google
    "google-bg": "#ffffff",
    "google-bg-hover": "#eeeeee",
    "google-ink": "#1f1f1f",

    font: `"${fonts.text.family}", ${fallback}`,
    display: `"${fonts.display.family}", var(--font)`,
    ...Object.fromEntries(Object.entries(fontSizes)),
    ...Object.fromEntries(Object.entries(radii).map(([k, v]) => [`radius-${k}`, v])),
    ...Object.fromEntries(Object.entries(zIndex).map(([k, v]) => [`z-${k}`, String(v)])),
    ...motion,
  };
}

const block = (selector: string, vars: Record<string, string>) =>
  `${selector} {\n${Object.entries(vars).map(([k, v]) => `  --${k}: ${v};`).join("\n")}\n}`;

/**
 * Navidad: los colores del grupo de Nochebuena compartida y su aviso en Gente (clase navidad). Rojo del gorro de la
 * "q" (apenas más oscuro, para que el blanco encima llegue a 4,5 de contraste) y un verde pino oscuro, para que siga
 * siendo discreto como el resto de la app.
 */
const christmas = { red: "#e2263a", red2: "#f5505f", green: "#2f9e5b", gold: "#f5c451" };
function christmasVars(): Record<string, string> {
  return {
    accent: christmas.red,
    "accent-2": christmas.red2,
    "accent-ink": "#ffffff",
    "accent-ink-muted": alpha("#ffffff", 0.72),
    "accent-soft": alpha(christmas.red, 0.16),
    "accent-glow": alpha(christmas.red, 0.2),
    "accent-line": alpha(christmas.red, 0.5),
    bg: "#0a1410",
    surface: "#0f1c16",
    "surface-2": "#15271e",
    "surface-3": "#1d3328",
    line: "#24392e",
    "xmas-red": christmas.red,
    "xmas-green": christmas.green,
    "xmas-gold": christmas.gold,
    "xmas-wire": "#3d5a48",
    "festive-soft": alpha(christmas.green, 0.24),
    "festive-line": alpha(christmas.green, 0.45),
    // El brillo de cada foquito de las lucecitas (ChristmasLights)
    "shadow-xmas-red": `0 0 3px ${christmas.red}`,
    "shadow-xmas-gold": `0 0 3px ${christmas.gold}`,
    "shadow-xmas-green": `0 0 3px ${christmas.green}`,
  };
}

/**
 * Año Nuevo (31/12 y 1/1): el mismo grupo y el mismo aviso, con la clase anio-nuevo. Una noche violeta, de la familia
 * del fondo de siempre, y un dorado champán suave para lo que se toca y para las estrellitas que caen.
 */
const newYear = { gold: "#eac26b", gold2: "#f4d797", ink: "#1f1505", violet: "#8f7ae0" };
/** Los fondos de la noche violeta: los de Año Nuevo y los del color Noche de los chats. */
const nightSky = { bg: "#0f0b1c", surface: "#171229", surface2: "#201938", surface3: "#2b2249", line: "#362c57" };
function newYearVars(): Record<string, string> {
  return {
    accent: newYear.gold,
    "accent-2": newYear.gold2,
    "accent-ink": newYear.ink,
    "accent-ink-muted": alpha(newYear.ink, 0.72),
    "accent-soft": alpha(newYear.gold, 0.16),
    "accent-glow": alpha(newYear.gold, 0.2),
    "accent-line": alpha(newYear.gold, 0.5),
    bg: nightSky.bg,
    surface: nightSky.surface,
    "surface-2": nightSky.surface2,
    "surface-3": nightSky.surface3,
    line: nightSky.line,
    // Los fuegos artificiales de las 12: de colores, y claros para que se vean sobre la noche
    "firework-red": "#ff5a6e",
    "firework-orange": "#ff9d47",
    "firework-green": "#5fe3a1",
    "firework-blue": "#5cc8ff",
    "firework-violet": "#b79bff",
    "firework-pink": "#ff7fd0",
    "festive-soft": alpha(newYear.violet, 0.24),
    "festive-line": alpha(newYear.violet, 0.45),
  };
}

type ChatColor = Omit<ThemeColors, "text" | "muted"> & { label: string; accent: string; accent2: string; accentInk: string };

/**
 * Los colores que se pueden elegir para un chat (features/chatTheme). Todos oscuros, para que siga siendo discreto, e
 * iguales en los dos temas de la app. El de siempre es Clásico, que sí cambia con el tema.
 */
export const chatColors = {
  noche: { label: "Noche", ...nightSky, accent: newYear.gold, accent2: newYear.gold2, accentInk: newYear.ink },
  brasa: { label: "Brasa", bg: "#1a0e0a", surface: "#241511", surface2: "#331f18", surface3: "#442a21", line: "#573629", accent: palette.accent, accent2: palette.accent2, accentInk: palette.accentInk },
  rosa: { label: "Rosa", bg: "#1b0c15", surface: "#261320", surface2: "#361c2d", surface3: "#47263c", line: "#5b324d", accent: "#ff7fb8", accent2: "#ffa6cd", accentInk: "#26081a" },
  mar: { label: "Mar", bg: "#08131d", surface: "#0e1c29", surface2: "#162a3b", surface3: "#1f384d", line: "#29475f", accent: "#5cb8f2", accent2: "#8fd0f8", accentInk: "#04141f" },
  yerba: { label: "Yerba", bg: "#0b140d", surface: "#121e15", surface2: "#1b2c1f", surface3: "#263c2b", line: "#324e38", accent: "#8ccf6a", accent2: "#b0e096", accentInk: "#0c1a07" },
} as const satisfies Record<string, ChatColor>;

/** El de siempre, con los colores del tema de la app. */
export const DEFAULT_CHAT_COLOR = "clasico";
export type ChatColorName = keyof typeof chatColors | typeof DEFAULT_CHAT_COLOR;
export const CHAT_COLOR_LABELS = {
  [DEFAULT_CHAT_COLOR]: "Clásico",
  ...Object.fromEntries(Object.entries(chatColors).map(([name, c]) => [name, c.label])),
} as Record<ChatColorName, string>;

function chatColorVars(c: ChatColor): Record<string, string> {
  return {
    accent: c.accent,
    "accent-2": c.accent2,
    "accent-ink": c.accentInk,
    "accent-ink-muted": alpha(c.accentInk, 0.72),
    "accent-soft": alpha(c.accent, 0.16),
    "accent-glow": alpha(c.accent, 0.2),
    "accent-line": alpha(c.accent, 0.5),
    // Sobre los acentos más claros que la brasa, el blanco de las citas no se distingue
    "quote-line": c.accent === palette.accent ? palette.quoteLine : c.accentInk,
    bg: c.bg,
    surface: c.surface,
    "surface-2": c.surface2,
    "surface-3": c.surface3,
    line: c.line,
  };
}

/** Clásico también tiene su clase: en el selector se muestra al lado de los otros, adentro de un chat que ya cambió. */
function classicChatVars(t: ThemeColors): Record<string, string> {
  const all = globalVars();
  const own = ["accent", "accent-2", "accent-ink", "accent-ink-muted", "accent-soft", "accent-glow", "accent-line", "quote-line"];
  return { ...Object.fromEntries(own.map((k) => [k, all[k]])), ...themeVars(t) };
}

/** Todas las variables CSS de la marca. Lo usa vite.config.ts; no hace falta llamarlo a mano. */
export function tokensCss(): string {
  const others = (Object.keys(themes) as ThemeName[]).filter((n) => n !== DEFAULT_THEME);
  return [
    "/* Generado por @mortero/brand (packages/brand/src/index.ts). No editar a mano. */",
    block(":root", { ...globalVars(), ...themeVars(themes[DEFAULT_THEME]) }),
    ...others.map((n) => block(`:root[data-theme="${n}"]`, themeVars(themes[n]))),
    block(".navidad", christmasVars()),
    block(".anio-nuevo", newYearVars()),
    block(`.chat-color-${DEFAULT_CHAT_COLOR}`, classicChatVars(themes[DEFAULT_THEME])),
    ...others.map((n) => block(`:root[data-theme="${n}"] .chat-color-${DEFAULT_CHAT_COLOR}`, classicChatVars(themes[n]))),
    ...Object.entries(chatColors).map(([name, c]) => block(`.chat-color-${name}`, chatColorVars(c))),
    "",
  ].join("\n\n");
}

/** El manifest de la PWA (lo arma vite.config.ts). */
export function webManifest() {
  const bg = themes[DEFAULT_THEME].bg;
  return {
    name: APP_NAME,
    short_name: APP_NAME,
    description: APP_DESCRIPTION,
    start_url: "/",
    display: "standalone",
    background_color: bg,
    theme_color: bg,
    lang: "es",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    id: "/",
    scope: "/",
    orientation: "portrait",
  };
}
