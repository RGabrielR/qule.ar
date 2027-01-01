import { randomUUID } from "node:crypto";
import { expect, request, type Page } from "@playwright/test";

/** Los nombres de grupo no se repiten (ver groupNameKey en el API): cada prueba arma el suyo. */
/** Hasta 40 caracteres, el máximo del nombre de un grupo. */
export const uniqueName = (base: string) => `${base.slice(0, 35).trimEnd()} ${randomUUID().slice(0, 4)}`;

export async function createAccount(baseURL: string, name: string) {
  const id = randomUUID();
  const account = {
    name: `${name} ${id.slice(0, 8)}`,
    email: `${id}@example.test`,
    password: randomUUID(),
  };
  const api = await request.newContext({ baseURL, extraHTTPHeaders: { Origin: baseURL } });
  try {
    const signup = await api.post("/api/auth/sign-up/email", { data: account });
    await expect(signup).toBeOK();
    const profile = await api.put("/api/me/profile", {
      data: { displayName: account.name, birthdate: "1990-01-01", acceptTerms: true },
    });
    await expect(profile).toBeOK();
    return account;
  } finally {
    await api.dispose();
  }
}

export async function signIn(page: Page, account: Awaited<ReturnType<typeof createAccount>>) {
  // El aviso del Día del VIH (solo el 1/12/2026) corre la grilla hacia abajo: en el resto de las pruebas va cerrado.
  // Tiene sus propias pruebas en e2e/hiv-day.spec.ts.
  await page.addInitScript(() => localStorage.setItem("qule:aviso-dia-vih-2026", "1"));
  await logIn(page, account);
}

/** Entra sin tocar los avisos que se cierran una vez. */
export async function logIn(page: Page, account: Awaited<ReturnType<typeof createAccount>>) {
  await page.goto("/");
  await page.getByRole("textbox", { name: "Email" }).fill(account.email);
  await page.getByLabel("Contraseña", { exact: true }).fill(account.password);
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  await expect(page.getByRole("link", { name: "Gente", exact: true })).toBeVisible();
}

export async function openProfile(page: Page, account: Awaited<ReturnType<typeof createAccount>>) {
  await page.getByRole("link", { name: "Gente", exact: true }).click();
  // El cartel para activar avisos aparece un momento después y puede tapar el perfil: si está en el medio, se cierra.
  const banner = page.getByRole("region", { name: "Activar avisos" });
  await page.addLocatorHandler(banner, () => banner.getByRole("button", { name: "Ahora no" }).click());
  await page.getByRole("link", { name: new RegExp(`^${account.name}(?:,|$)`) }).click();
  await page.removeLocatorHandler(banner);
  await expect(page.getByRole("heading", { name: account.name, exact: true })).toBeVisible();
}

/**
 * Hace que cada lista de la apertura (grupos, invitaciones, bandeja y toques) se pida sola, como cuando falla el pedido
 * junto (/api/start). Para las pruebas que cambian la respuesta de una de ellas.
 */
export async function separateStart(page: Page) {
  await page.route("**/api/start", (route) => route.abort());
}
