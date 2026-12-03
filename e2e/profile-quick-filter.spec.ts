import { expect, test } from "@playwright/test";
import { createAccount, signIn } from "./fixtures";

for (const theme of ["oscuro", "penumbra"]) {
  test(`las etiquetas del perfil aplican un filtro en Gente (${theme})`, async ({ page, baseURL }) => {
    const account = await createAccount(baseURL!, "Perfil con etiquetas");
    await page.addInitScript((theme) => {
      localStorage.setItem("mortero:tema", theme);
      if (!localStorage.getItem("mortero:filtros")) {
        localStorage.setItem("mortero:filtros", JSON.stringify({ tribes: ["Nutria"], lookingFor: ["Charlar"], withPhoto: true }));
      }
    }, theme);
    await signIn(page, account);
    const headers = { Origin: baseURL! };
    await expect(await page.request.put("/api/me/profile", {
      headers, data: { displayName: account.name, birthdate: "1990-01-01", tribes: ["Oso"], lookingFor: ["Citas"] },
    })).toBeOK();

    await page.goto("/yo");
    const request = page.waitForRequest((r) => {
      const url = new URL(r.url());
      return url.pathname === "/api/nearby" && url.searchParams.get("tribes") === "Oso";
    });
    await page.getByRole("button", { name: "Ver gente de la tribu Oso" }).click();
    const query = new URL((await request).url()).searchParams;
    expect(query.get("lookingFor")).toBe("Charlar");
    expect(query.get("withPhoto")).toBe("1");
    await expect(page.getByRole("button", { name: "Filtros · 3" })).toBeVisible();

    await page.goBack();
    await page.getByRole("button", { name: "Ver gente que busca Citas" }).click();
    await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem("mortero:filtros")!).lookingFor)).toEqual(["Citas"]);
    await page.reload();
    await expect(page.getByRole("button", { name: "Filtros · 3" })).toBeVisible();
  });
}
