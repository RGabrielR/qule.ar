import type { MetricsResponse, Trip } from "@mortero/shared/metrics";
import { expect, test } from "@playwright/test";
import { createAccount, signIn } from "./fixtures";

const active = { day: 1200, week: 5400, month: 9800, signups: 640 };
const numbers: MetricsResponse = {
  day: "2026-12-26",
  previous: { day: "2026-12-19", active: { day: 1100, week: 5000, month: 9100, signups: 700 } },
  data: {
    active,
    funnel: [
      { step: "confirmed", share: { n: 1800, of: 2000 } }, { step: "profile", share: { n: 1600, of: 2000 } },
      { step: "photo", share: { n: 1100, of: 2000 } }, { step: "wrote", share: { n: 900, of: 2000 } },
      { step: "answered", share: { n: 420, of: 2000 } }, { step: "group", share: { n: 300, of: 2000 } },
      { step: "toque", share: { n: 760, of: 2000 } },
    ],
    stays: [
      { step: "photo", did: { n: 1400, of: 2600 }, didNot: { n: 260, of: 1300 } },
      { step: "wrote", did: { n: 1200, of: 2100 }, didNot: { n: 460, of: 1800 } },
      { step: "answered", did: { n: 800, of: 1000 }, didNot: { n: 860, of: 2900 } },
      { step: "group", did: null, didNot: { n: 1660, of: 3890 } },
      { step: "toque", did: { n: 900, of: 1700 }, didNot: { n: 760, of: 2200 } },
    ],
    left: {
      total: 2000, talked: { n: 300, of: 2000 }, unanswered: { n: 700, of: 2000 },
      unreplied: { n: 260, of: 2000 }, silent: { n: 740, of: 2000 },
    },
    weeks: [
      { from: "2026-12-19", profiles: 600, d1: null, d7: null, d30: null },
      { from: "2026-12-12", profiles: 640, d1: { n: 380, of: 640 }, d7: null, d30: null },
      { from: "2026-11-14", profiles: 710, d1: { n: 430, of: 710 }, d7: { n: 300, of: 710 }, d30: { n: 142, of: 710 } },
    ],
  },
};

const trips: Trip[] = [
  { route: "POST /me/photos", total: 5200, rejected: 310, limited: 12, failed: 41, slow: 0 },
  { route: "POST /users/:id/toques", total: 8000, rejected: 0, limited: 640, failed: 0, slow: 0 },
  { route: "PUT /groups/:id/polls/:mid/vote", total: 900, rejected: 4, limited: 0, failed: 0, slow: 2 },
];

for (const theme of ["oscuro", "penumbra"]) {
  test(`Números de la app: con el permiso se ven los totales, sin entrar a moderación (${theme}, 375 px)`, async ({ page, baseURL }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.addInitScript((value) => {
      localStorage.setItem("mortero:tema", value);
      localStorage.setItem("mortero:avisos-oculto", String(Date.now()));
    }, theme);
    await signIn(page, await createAccount(baseURL!, "Dani Desarrolla"));
    // Sin el permiso no hay link, la dirección no abre y el servidor no contesta
    await page.goto("/yo");
    await expect(page.getByRole("link", { name: "Sugerencias y errores" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Números de la app" })).toHaveCount(0);
    expect((await page.request.get("/api/metrics")).status()).toBe(403);
    expect((await page.request.get("/api/metrics/trips")).status()).toBe(403);
    expect((await page.request.get("/api/metrics/timings")).status()).toBe(403);
    await page.goto("/yo/numeros");
    await expect(page).toHaveURL(/\/cerca$/);

    await page.route((url) => url.pathname === "/api/me", async (route) => {
      const me = await (await route.fetch()).json();
      await route.fulfill({ json: { ...me, user: { ...me.user, isAdmin: false, access: ["metrics"] } } });
    });
    let response: MetricsResponse = { day: null };
    await page.route((url) => url.pathname === "/api/metrics", (route) => route.fulfill({ json: response }));
    await page.route((url) => url.pathname === "/api/metrics/trips", (route) => route.fulfill({ json: trips }));
    await page.route((url) => url.pathname === "/api/metrics/timings", (route) => route.fulfill({ json: [
      { screen: "abrir-app", goal: 1000, result: { n: 930, of: 1000, most: 1000 } },
      { screen: "gente", goal: 200, result: { n: 4100, of: 10_000, most: 1500 } },
      { screen: "chat", goal: 200, result: null },
    ] }));
    await page.goto("/yo");
    await expect(page.getByRole("link", { name: "Moderación" })).toHaveCount(0);
    await page.getByRole("link", { name: "Números de la app" }).click();
    await expect(page.getByText("Todavía no hay números")).toBeVisible();

    response = numbers;
    await page.reload();
    const funnel = page.getByRole("region", { name: "Dónde se frenan" });
    await expect(funnel.getByRole("listitem").filter({ hasText: "Subió una foto" })).toContainText("55%");
    await expect(page.getByRole("region", { name: "Quiénes se quedan" }).getByText("Muy pocas personas para mostrarlo")).toHaveCount(1);
    await expect(page.getByRole("region", { name: "Quiénes no volvieron" }).getByRole("listitem").filter({ hasText: "nadie les contestó" })).toContainText("35%");
    const tripList = page.getByRole("region", { name: "Con qué tropiezan" }).getByRole("listitem");
    await expect(tripList.filter({ hasText: "Subir una foto" })).toContainText("41 fallaron · 12 frenadas por un límite · 310 rechazadas");
    await expect(tripList.filter({ hasText: "PUT /groups/:id/polls/:mid/vote" })).toContainText("2 tardaron");
    const timings = page.getByRole("region", { name: "Cuánto tarda en aparecer" }).getByRole("listitem");
    await expect(timings.filter({ hasText: "Abrir la app instalada, en menos de 1 s" })).toContainText("93%");
    await expect(timings.filter({ hasText: "Gente, en menos de 0,2 s" })).toContainText("9 de cada 10 veces: hasta 1,5 s");
    await expect(timings.filter({ hasText: "Un chat privado" })).toContainText("Se midió muy pocas veces");
    await expect(page.getByRole("row", { name: /14 nov/ })).toContainText("20%");
    // Nada se sale de la pantalla
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  });
}
