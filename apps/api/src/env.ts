import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");

export const env = {
  PORT: Number(process.env.PORT ?? 3001),
  // URL pública de la web (en desarrollo, Vite en el 5173 hace de proxy al API)
  APP_URL: process.env.APP_URL ?? "http://localhost:5173",
  DATABASE_URL: process.env.DATABASE_URL,
  MIGRATE_ON_STARTUP: process.env.MIGRATE_ON_STARTUP !== "false",
  DATA_DIR: process.env.DATA_DIR ?? path.join(root, "data"),
  // Listas públicas de sitios de phishing y estafas para avisar en los links de los chats (ver linkSafety.ts).
  // Prendido en producción. LINK_LISTS=off lo apaga; LINK_LISTS=on lo prende en desarrollo (baja de internet).
  LINK_LISTS: (process.env.LINK_LISTS ?? (process.env.NODE_ENV === "production" ? "on" : "off")) === "on",
  // Buzón de sugerencias (ver suggestions.ts): token de GitHub que puede crear discusiones en ese repositorio. Sin token,
  // las sugerencias se leen en el panel pero no se pueden publicar.
  SUGGESTIONS_GITHUB_TOKEN: process.env.SUGGESTIONS_GITHUB_TOKEN,
  SUGGESTIONS_GITHUB_REPO: process.env.SUGGESTIONS_GITHUB_REPO ?? "RGabrielR/qule.ar",
  SUGGESTIONS_GITHUB_CATEGORY: process.env.SUGGESTIONS_GITHUB_CATEGORY ?? "ideas",
  BETTER_AUTH_SECRET: process.env.BETTER_AUTH_SECRET ?? "solo-para-desarrollo-cambiar-en-produccion",
  GOOGLE_CLIENT_ID: process.env.GOOGLE_CLIENT_ID,
  GOOGLE_CLIENT_SECRET: process.env.GOOGLE_CLIENT_SECRET,
  VAPID_PUBLIC_KEY: process.env.VAPID_PUBLIC_KEY,
  VAPID_PRIVATE_KEY: process.env.VAPID_PRIVATE_KEY,
  // Mails (recuperar contraseña y avisos de moderación). Ej. con Amazon SES:
  // smtps://USUARIO_SMTP:CLAVE_SMTP@email-smtp.eu-west-1.amazonaws.com:465
  SMTP_URL: process.env.SMTP_URL,
  // Tope de mails en 24 horas, entre todos. Si se llega, no sale ninguno más hasta que baje (ver mail.ts).
  MAIL_DAILY_CAP: Number(process.env.MAIL_DAILY_CAP ?? 2000),
  MAIL_FROM: process.env.MAIL_FROM ?? "qule.ar <hola@qule.local>",
  // Emails con acceso al panel de moderación, separados por coma
  ADMIN_EMAILS: (process.env.ADMIN_EMAILS ?? "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean),
  // IDs de cuenta con acceso a moderación. Sirve para quien entra con mail y contraseña: hoy esos mails no se
  // verifican, así que ADMIN_EMAILS solo cuenta para cuentas con el mail verificado (por ejemplo, las de Google).
  ADMIN_USER_IDS: (process.env.ADMIN_USER_IDS ?? "").split(",").map((s) => s.trim()).filter(Boolean),
  // Carpeta con la web compilada (en producción el API la sirve)
  // La app guardada en el dispositivo (apps/web/public/sw.js). "off" la apaga y borra lo guardado (ver docs/DEPLOY.md)
  SAVED_APP: process.env.SAVED_APP !== "off",
  WEB_DIST: process.env.WEB_DIST ?? path.join(root, "apps/web/dist"),
  // Clave que cifra los datos de salud en la base (32 bytes en base64). Obligatoria en producción; en desarrollo
  // se crea sola en DATA_DIR. Si se pierde, esos datos no se recuperan: guardala también fuera del servidor.
  DATA_KEY: process.env.DATA_KEY,
  // Encabezado del que sale la IP real de cada persona (límite de intentos y sesiones). Tiene que ser uno que el
  // proxy de adelante pise siempre: cf-connecting-ip con el túnel de Cloudflare, x-real-ip con el nginx de deploy/.
  CLIENT_IP_HEADER: (process.env.CLIENT_IP_HEADER ?? "cf-connecting-ip").toLowerCase(),
  // Fotos en todos los grupos que cumplen el criterio de groupPhotoRollout.ts. Apagado, valen solo los de la lista.
  GROUP_PHOTO_AUTO: process.env.GROUP_PHOTO_AUTO === "true",
  // Grupos que tienen fotos aunque no cumplan el criterio.
  GROUP_PHOTO_PILOT_IDS: (process.env.GROUP_PHOTO_PILOT_IDS ?? "").split(",").map((id) => id.trim()).filter(Boolean),
  GROUP_AUDIO_PILOT_IDS: (process.env.GROUP_AUDIO_PILOT_IDS ?? "").split(",").map((id) => id.trim()).filter((id) => id && id !== "general"),
  // Dónde se guardan fotos y videos: "disk" (por defecto, en DATA_DIR/uploads) o "s3" (Cloudflare R2 u otro
  // compatible con S3). Con s3 hacen falta los cinco S3_*. Ver docs/DEPLOY.md, "Fotos en R2".
  STORAGE: process.env.STORAGE === "s3" ? "s3" : "disk",
  S3_ENDPOINT: process.env.S3_ENDPOINT, // R2: https://<cuenta>.r2.cloudflarestorage.com
  S3_BUCKET: process.env.S3_BUCKET,
  S3_REGION: process.env.S3_REGION ?? "auto", // R2 usa "auto"
  S3_ACCESS_KEY_ID: process.env.S3_ACCESS_KEY_ID,
  S3_SECRET_ACCESS_KEY: process.env.S3_SECRET_ACCESS_KEY,
  // Chequeo anti-bots al crear una cuenta con mail (ver botCheck.ts): bits en cero que tiene que encontrar el
  // navegador. 16 son un par de segundos en un celu. 0 lo apaga (por defecto, fuera de producción).
  SIGNUP_POW_BITS: Number(process.env.SIGNUP_POW_BITS ?? (process.env.NODE_ENV === "production" ? 16 : 0)),
  // Las cuentas creadas desde esta fecha necesitan confirmar el mail para entrar y aparecer en Gente.
  // Las de antes conservan el acceso. Fuera de producción se puede fijar la fecha para probar la confirmación.
  EMAIL_VERIFY_SINCE: new Date(
    process.env.EMAIL_VERIFY_SINCE ?? (process.env.NODE_ENV === "production" ? "2026-11-25T00:00:00-03:00" : "9999-01-01T00:00:00Z"),
  ),
};

if (process.env.NODE_ENV === "production" && !process.env.BETTER_AUTH_SECRET) {
  throw new Error("Falta BETTER_AUTH_SECRET");
}
