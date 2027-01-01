import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { isDisposableEmail } from "disposable-email-domains-js";
import { verifySolution } from "./botCheck.js";
import { forgetUnlisted } from "./verification.js";
import { db, schema } from "./db/index.js";
import { env } from "./env.js";
import { claimUnverifiedAccount } from "./googleLink.js";
import { UNKNOWN_ATTEMPT } from "./googleLogin.js";
import { resetMail, sendMail, verifyMail } from "./mail.js";
import { stripBidiControls } from "./names.js";
import { forgetSessions } from "./sessionCache.js";
import { isSignupBlocked } from "./signupBlock.js";
import { clustered, hit } from "./shared.js";

export const googleEnabled = Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET);

export const auth = betterAuth({
  // La web y el API se sirven desde el mismo origen (en desarrollo, vía el proxy de Vite)
  baseURL: env.APP_URL,
  basePath: "/api/auth",
  secret: env.BETTER_AUTH_SECRET,
  trustedOrigins: [env.APP_URL],
  // Si el intento con Google ya se usó o venció, no se sabe a qué pantalla volver. Sin esto iba a la portada, que
  // mandaba a Entrar sin ningún aviso.
  onAPIError: { errorURL: new URL(`/entrar?${UNKNOWN_ATTEMPT}=1`, env.APP_URL).href },
  // IP real de quien usa la app, para el límite de intentos y la sesión. Sale de un encabezado que el proxy de
  // adelante pisa siempre (CLIENT_IP_HEADER, ver docs/DEPLOY.md). Por defecto Better Auth usaba X-Forwarded-For,
  // que puede mandar cualquiera: con eso el límite de intentos se salteaba.
  advanced: {
    ipAddress: { ipAddressHeaders: [env.CLIENT_IP_HEADER] },
    // Entrar con Google: la cookie que identifica el intento duraba 5 minutos y el intento guardado en la base, 10.
    // Quien tardaba más de 5 en Google (crear la cuenta, el código de verificación) volvía sin cookie y fallaba.
    cookies: { state: { attributes: { maxAge: 10 * 60 } } },
  },
  // Límite de intentos (activo en producción). Better Auth trae 3 cada 10 s en login, unos 1000 por hora:
  // muy poco para frenar a quien prueba contraseñas.
  rateLimit: {
    window: 60,
    max: 100,
    customRules: {
      "/sign-in/email": { window: 5 * 60, max: 10 },
      "/sign-up/email": { window: 60 * 60, max: 5 },
      "/request-password-reset": { window: 60 * 60, max: 3 },
      "/reset-password": { window: 60 * 60, max: 10 },
      "/send-verification-email": { window: 60 * 60, max: 5 },
    },
    // Con varios procesos del API, los intentos se cuentan en todos juntos (ver shared.ts). Si no, cada proceso
    // llevaría su propia cuenta y alcanzaría con repartir los intentos para multiplicar el límite.
    ...(clustered
      ? { customStorage: { consume: async (key: string, rule: { window: number; max: number }) => {
          const allowed = await hit(`auth:${key}`, rule.max, rule.window * 1000);
          return { allowed, retryAfter: allowed ? null : rule.window };
        } } }
      : {}),
  },
  database: drizzleAdapter(db, {
    provider: "pg",
    schema: {
      user: schema.user,
      session: schema.session,
      account: schema.account,
      verification: schema.verification,
    },
  }),
  // Entrar con Google a una cuenta creada con contraseña y sin confirmar: se unen, y antes se borra la contraseña y se
  // cierran las sesiones (claimUnverifiedAccount). Sin ese borrado esto no es seguro: no prender uno sin el otro.
  account: { accountLinking: { requireLocalEmailVerified: false } },
  // Se aplica al alta por correo y por Google. Las cuentas existentes siguen entrando.
  // Better Auth también escribe nombres al entrar con Google o cambiar los datos de la cuenta.
  databaseHooks: {
    account: {
      create: {
        before: async ({ providerId, userId }) => {
          if (providerId === "google") await claimUnverifiedAccount(userId);
        },
      },
    },
    user: {
      create: {
        before: async ({ email, name }, ctx) => {
          if (isDisposableEmail(email)) {
            throw new APIError("BAD_REQUEST", {
              code: "DISPOSABLE_EMAIL",
              message: "Ese correo es temporal. Usá tu correo habitual.",
            });
          }
          // Quien fue suspendido por algo grave no se registra de nuevo con ese mail ni, por un tiempo, desde esa IP
          // (ver signupBlock.ts). La IP sale del mismo encabezado que el límite de intentos.
          const ip = ctx?.request?.headers.get(env.CLIENT_IP_HEADER) ?? ctx?.headers?.get(env.CLIENT_IP_HEADER);
          if (await isSignupBlocked(email, ip)) {
            throw new APIError("FORBIDDEN", {
              code: "SIGNUP_BLOCKED",
              message: "No pudimos crear la cuenta. Si creés que es un error, escribinos a privacidad@qule.ar.",
            });
          }
          return { data: { name: stripBidiControls(name).trim() || "Cuenta sin nombre" } };
        },
      },
      update: {
        before: async ({ name }) => {
          if (name === undefined) return;
          if (typeof name !== "string") throw new APIError("BAD_REQUEST", { message: "Poné un nombre" });
          return { data: { name: stripBidiControls(name).trim() || "Cuenta sin nombre" } };
        },
        // Mail confirmado, nombre o mail nuevos: que el próximo pedido ya lo vea
        after: async (user) => forgetSessions(user?.id),
      },
    },
    // Cerrar sesión, cambiar la contraseña o sacar otros dispositivos: deja de valer al toque (ver sessionCache.ts)
    session: { delete: { after: async (session) => forgetSessions(session?.userId) } },
  },
  emailAndPassword: {
    enabled: true,
    minPasswordLength: 8,
    resetPasswordTokenExpiresIn: 60 * 60,
    // Al cambiar la contraseña se cierran las demás sesiones abiertas
    revokeSessionsOnPasswordReset: true,
    sendResetPassword: async ({ user, url }) => {
      // Tope por dirección y general en mail.ts. Better Auth responde lo mismo exista o no la cuenta.
      void sendMail(resetMail(user.email, url), "reset");
    },
  },
  // La sesión permite mostrar la pantalla de espera. La app exige confirmar el mail antes de usarla.
  emailVerification: {
    sendOnSignUp: true,
    autoSignInAfterVerification: true,
    expiresIn: 24 * 60 * 60,
    // Al confirmar, que aparezca en Gente sin esperar a que venza la lista en memoria (ver verification.ts)
    afterEmailVerification: async () => forgetUnlisted(),
    sendVerificationEmail: async ({ user, url }) => {
      // Tope por dirección y general en mail.ts
      void sendMail(verifyMail(user.email, url), "verify");
    },
  },
  hooks: {
    // Chequeo anti-bots antes de crear una cuenta con mail (ver botCheck.ts)
    before: createAuthMiddleware(async (ctx) => {
      if (ctx.path !== "/sign-up/email" || env.SIGNUP_POW_BITS <= 0) return;
      // Campo trampa: invisible para las personas, los bots que completan todo lo llenan
      if (ctx.headers?.get("x-qule-trampa")) throw new APIError("BAD_REQUEST", { code: "BOT_CHECK", message: "No se pudo crear la cuenta." });
      const result = await verifySolution(ctx.headers?.get("x-qule-desafio"));
      if (result !== "ok") {
        throw new APIError("BAD_REQUEST", {
          code: result === "expired" || result === "used" ? "BOT_CHECK_EXPIRED" : "BOT_CHECK",
          message: "No pudimos confirmar que sos una persona. Probá de nuevo.",
        });
      }
    }),
  },
  socialProviders: googleEnabled
    ? { google: { clientId: env.GOOGLE_CLIENT_ID!, clientSecret: env.GOOGLE_CLIENT_SECRET! } }
    : {},
});

export type AuthUser = typeof auth.$Infer.Session.user;
