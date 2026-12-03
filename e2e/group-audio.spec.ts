import { expect, test } from "@playwright/test";
import { createAccount, signIn } from "./fixtures";

test.use({
  serviceWorkers: "block",
});

for (const theme of ["oscuro", "penumbra"] as const) {
  test(`graba, previsualiza y reintenta la misma nota de voz en ${theme}`, async ({ page, baseURL }) => {
    await page.addInitScript((value) => {
      localStorage.setItem("mortero:tema", value);
      navigator.mediaDevices.getUserMedia = async (constraints) => {
        if (!constraints?.audio || constraints.video) throw new Error("La prueba solo genera audio");
        const context = new AudioContext();
        const output = context.createMediaStreamDestination();
        const tone = context.createOscillator();
        tone.connect(output);
        tone.start();
        await context.resume();
        const [track] = output.stream.getAudioTracks();
        const stop = track.stop.bind(track);
        track.stop = () => {
          stop();
          if (context.state !== "closed") void context.close();
        };
        return output.stream;
      };
      const start = MediaRecorder.prototype.start;
      MediaRecorder.prototype.start = function (timeslice) {
        this.addEventListener("dataavailable", (event) => {
          if (event.data.size) document.documentElement.dataset.voiceRecorded = "1";
        });
        start.call(this, timeslice);
      };
    }, theme);
    const account = await createAccount(baseURL!, "Voz de prueba");
    await signIn(page, account);
    const created = await page.request.post("/api/groups", { headers: { origin: baseURL! }, data: { name: "Piloto de prueba" } });
    await expect(created).toBeOK();
    const { id } = await created.json();
    const { user } = await (await page.request.get("/api/me")).json();
    await page.route((url) => url.pathname === `/api/groups/${id}`, async (route) => {
      const response = await route.fetch();
      await route.fulfill({ response, json: { ...await response.json(), audioPilot: true, audioUploadsPaused: false } });
    });
    const keys: string[] = [];
    await page.route(`**/api/groups/${id}/messages/audio`, async (route) => {
      keys.push(route.request().headers()["idempotency-key"]);
      expect(route.request().postDataBuffer()?.length ?? 0).toBeGreaterThan(500);
      if (keys.length === 1) return route.fulfill({ status: 503, json: { error: "Probá de nuevo." } });
      return route.fulfill({ json: { message: {
        id: "nota-de-prueba", audio: { seconds: 1, hidden: false },
        groupId: id, status: "published", body: "", scheduledAt: new Date().toISOString(),
        author: { id: user.id, name: account.name, photo: null }, reactions: [], replyTo: null,
      } } });
    });
    await page.goto(`/grupos/${id}`);
    await page.getByRole("button", { name: "Grabar nota de voz" }).click();
    await expect(page.getByText(/Grabando/)).toBeVisible();
    await expect(page.locator("html")).toHaveAttribute("data-voice-recorded", "1");
    await page.getByRole("button", { name: "Detener" }).click();
    await expect(page.getByLabel("Escuchar antes de mandar")).toBeVisible();
    await page.getByRole("button", { name: "Mandar audio" }).click();
    await expect(page.getByRole("alert")).toHaveText("Probá de nuevo.");
    await page.getByRole("button", { name: "Mandar audio" }).click();
    await expect(page.getByLabel(`Nota de voz de ${account.name}`)).toBeVisible();
    expect(keys).toHaveLength(2);
    expect(keys[0]).toBeTruthy();
    expect(keys[0]).toBe(keys[1]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375);
  });
}
