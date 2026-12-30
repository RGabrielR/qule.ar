import { expect, test, type Page } from "@playwright/test";
import sharp from "sharp";
import { createAccount, signIn } from "./fixtures";

// La lista se simula: el permiso sale de la configuración del servidor. El guardado de verdad (permisos, tandas y
// registro) se prueba en apps/api/src/explicit-photos.test.ts.
type Decision = { id: string; explicit: boolean };

async function openReviews(page: Page, baseURL: string, count: number) {
  await signIn(page, await createAccount(baseURL, "Modera Prueba"));
  const image = await sharp({ create: { width: 400, height: 500, channels: 3, background: "teal" } }).png().toBuffer();
  let pending = Array.from({ length: count }, (_, i) => ({
    id: `f${i + 1}`, url: `/api/files/prueba-${i + 1}.png`, person: { id: `p${i + 1}`, name: `Persona ${i + 1}`, age: 30, photo: null },
    score: 0.5 + i / 100, checkedAt: "2026-12-20T12:00:00.000Z", requestedAt: "2026-12-21T12:00:00.000Z", flaggedAt: null, flags: 0,
  }));
  const calls = { lists: 0, batches: [] as Decision[][], fail: false };
  await page.route("**/api/me", async (route) => {
    const me = await (await route.fetch()).json();
    await route.fulfill({ json: { ...me, user: { ...me.user, isAdmin: true, access: ["reports"] } } });
  });
  await page.route((url) => url.pathname.startsWith("/api/admin/"), (route) => route.fulfill({ json: [] }));
  await page.route((url) => url.pathname === "/api/admin/stats", (route) =>
    route.fulfill({ json: { users: 10, groups: 2, openReports: 0, suspended: 0, openAppeals: 0 } }));
  await page.route((url) => url.pathname.startsWith("/api/files/prueba-"), (route) => route.fulfill({ body: image, contentType: "image/png" }));
  await page.route((url) => url.pathname === "/api/admin/explicit/calibration", (route) => route.fulfill({ json: {
    decisions: 40, explicit: 20, goal: 150, current: { threshold: 0.5, tappedWrongly: 3, missed: 2 }, suggested: { threshold: 0.5, tappedWrongly: 3, missed: 2 },
    doubtful: { from: 0.25, decisions: 12, explicit: 9, pending: 333 }, missedLabels: [],
  } }));
  await page.route((url) => url.pathname === "/api/admin/explicit", async (route) => {
    if (route.request().method() === "GET") {
      calls.lists++;
      return route.fulfill({ json: /requested|doubtful/.test(route.request().url()) ? pending : [] });
    }
    if (calls.fail) return route.fulfill({ status: 500, json: { error: "No se pudo guardar" } });
    const { decisions } = route.request().postDataJSON() as { decisions: Decision[] };
    calls.batches.push(decisions);
    pending = pending.filter((p) => !decisions.some((d) => d.id === p.id));
    return route.fulfill({ json: { saved: decisions.length, skipped: 0 } });
  });
  await page.goto("/admin");
  await page.getByRole("tab", { name: "Fotos tapadas" }).click();
  await expect(page.getByRole("heading", { name: "¿Es explícita?" })).toBeVisible();
  return calls;
}

const answer = (page: Page, n: number, text: "Sí" | "No") =>
  page.getByRole("group", { name: `¿Es explícita la foto de Persona ${n}?`, exact: true }).getByRole("button", { name: text });

for (const theme of ["oscuro", "penumbra"]) {
  test(`fotos tapadas: se marcan varias y van en una sola tanda (${theme}, 375 px)`, async ({ page, baseURL }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.addInitScript((value) => localStorage.setItem("mortero:tema", value), theme);
    const calls = await openReviews(page, baseURL!, 8);
    const bar = page.getByRole("region", { name: "Tanda sin mandar" });
    await expect(bar).toHaveCount(0);

    // Tapadas hasta que se elige verlas. En tanda solo se responde por las que ya se vieron
    const rest = page.getByRole("group", { name: "Marcar las que ya viste" });
    await expect(rest).toHaveCount(0);
    const blurred = page.locator(".explicit-reviews__grid .profile__cover-media--blur");
    await expect(blurred).toHaveCount(8);
    await page.getByRole("button", { name: "Ver foto de Persona 1", exact: true }).click();
    await expect(blurred).toHaveCount(7);
    await expect(rest).toContainText("La que ya viste:");
    await rest.getByRole("button", { name: "No" }).click();
    await expect(bar).toContainText("1 marcada");
    await expect(rest).toHaveCount(0);
    await answer(page, 1, "No").click();
    await page.getByRole("button", { name: "Ver todas las fotos" }).click();
    await expect(blurred).toHaveCount(0);

    // Marcar no manda nada ni vuelve a pedir la lista
    const lists = calls.lists;
    await answer(page, 1, "Sí").click();
    await answer(page, 2, "No").click();
    await answer(page, 3, "Sí").click();
    await answer(page, 3, "Sí").click(); // tocar de nuevo la saca
    await expect(bar).toContainText("2 marcadas");
    expect(calls.lists).toBe(lists);
    expect(calls.batches).toEqual([]);
    // La barra queda a la vista, pegada a la de navegación y sin nada encima (0,99: puede quedar una fracción de píxel afuera)
    await expect(bar).toBeInViewport({ ratio: 0.99 });
    await expect(page.getByRole("region", { name: "Activar avisos" })).toBeHidden();
    const gap = async () => (await page.locator(".tabbar").boundingBox())!.y - await bar.evaluate((el) => el.getBoundingClientRect().bottom);
    expect(Math.abs(await gap())).toBeLessThanOrEqual(1);
    await expect.poll(() => answer(page, 1, "Sí").evaluate((el) => el.getAnimations().length)).toBe(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375);
    await page.screenshot({ path: test.info().outputPath(`tanda-${theme}.png`) });

    // Lo marcado sigue al cambiar de filtro y al recargar
    await page.getByRole("button", { name: "Avisos de la gente" }).click();
    await expect(page.getByText("Nadie avisó de fotos sin tapar.")).toBeVisible();
    await expect(bar).toContainText("2 marcadas");
    await page.getByRole("button", { name: "Revisión pedida" }).click();
    await expect(answer(page, 1, "Sí")).toHaveAttribute("aria-pressed", "true");

    // Las que ya se vieron, de una; las ya marcadas no cambian
    await expect(rest).toContainText("Las 6 que ya viste:");
    await rest.getByRole("button", { name: "No" }).click();
    await expect(bar).toContainText("8 marcadas");
    await expect(bar).toContainText("1 sí · 7 no");

    // Si falla, la tanda no se pierde
    calls.fail = true;
    await bar.getByRole("button", { name: "Mandar" }).click();
    await expect(bar.getByRole("alert")).toBeVisible();
    await expect(bar).toContainText("8 marcadas");
    await page.screenshot({ path: test.info().outputPath(`final-${theme}.png`) });
    expect(Math.abs(await gap())).toBeLessThanOrEqual(1);
    calls.fail = false;
    await bar.getByRole("button", { name: "Mandar" }).click();
    await expect(page.getByText("Se guardaron 8 fotos.")).toBeInViewport();
    await expect(bar).toHaveCount(0);
    await expect(page.getByText("No hay pedidos de revisión.")).toBeVisible();
    expect(calls.batches).toHaveLength(1);
    expect(calls.batches[0].filter((d) => d.explicit).map((d) => d.id)).toEqual(["f1"]);
    expect(calls.batches[0]).toHaveLength(8);
  });
}

for (const theme of ["oscuro", "penumbra"]) {
  test(`fotos tapadas: las dudosas se revisan igual y dicen para qué son (${theme}, 375 px)`, async ({ page, baseURL }) => {
    await page.addInitScript((value) => localStorage.setItem("mortero:tema", value), theme);
    const calls = await openReviews(page, baseURL!, 4);
    const why = page.getByText("El modelo dudó con estas fotos y no las tapó.");
    await expect(why).toHaveCount(0);
    await page.getByRole("button", { name: "Dudosas", exact: true }).click();
    await expect(why).toBeVisible();
    await expect(page.locator(".explicit-reviews__grid .profile__cover-media--blur")).toHaveCount(4);
    await expect(page.getByText("Dudosas (desde 25%): 12 decididas, 9 explícitas. Faltan 333.")).toBeAttached();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375);
    await answer(page, 2, "Sí").click();
    await page.getByText("Dudosas (desde 25%)").scrollIntoViewIfNeeded();
    await page.screenshot({ path: test.info().outputPath(`dudosas-${theme}.png`) });
    await page.getByRole("region", { name: "Tanda sin mandar" }).getByRole("button", { name: "Mandar" }).click();
    await expect(page.getByText("Se guardó 1 foto.")).toBeVisible();
    expect(calls.batches).toEqual([[{ id: "f2", explicit: true }]]);
  });
}

test("fotos tapadas: la tanda sobrevive a una recarga y se puede borrar (compu)", async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openReviews(page, baseURL!, 12);
  await page.getByRole("button", { name: "Ver todas las fotos" }).click();
  await answer(page, 4, "No").click();
  await page.screenshot({ path: test.info().outputPath("tanda-compu.png") });
  await page.reload();
  await page.getByRole("tab", { name: "Fotos tapadas" }).click();
  await expect(answer(page, 4, "No")).toHaveAttribute("aria-pressed", "true");
  const bar = page.getByRole("region", { name: "Tanda sin mandar" });
  await bar.getByRole("button", { name: "Borrar" }).click();
  await expect(bar).toHaveCount(0);
  await expect(answer(page, 4, "No")).toHaveAttribute("aria-pressed", "false");
});
