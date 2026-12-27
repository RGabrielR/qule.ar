import { expect, test } from "@playwright/test";
import { createAccount, signIn, uniqueName } from "./fixtures";

test.use({
  serviceWorkers: "block",
});

function twoSecondsOfAudio() {
  const rate = 8000;
  const samples = rate * 2;
  const wav = Buffer.alloc(44 + samples * 2);
  wav.write("RIFF", 0);
  wav.writeUInt32LE(wav.length - 8, 4);
  wav.write("WAVEfmt ", 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(rate, 24);
  wav.writeUInt32LE(rate * 2, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write("data", 36);
  wav.writeUInt32LE(samples * 2, 40);
  for (let i = 0; i < samples; i++) wav.writeInt16LE(Math.round(Math.sin(i * 440 * 2 * Math.PI / rate) * 1000), 44 + i * 2);
  return wav;
}

for (const theme of ["oscuro", "penumbra"] as const) {
  test(`el botón del compositor escribe, graba y manda audio en ${theme}`, async ({ page, baseURL }) => {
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
    const created = await page.request.post("/api/groups", { headers: { origin: baseURL! }, data: { name: uniqueName("Piloto de prueba") } });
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
        id: "nota-de-prueba", audio: { seconds: 2, hidden: false },
        groupId: id, status: "published", body: "", scheduledAt: new Date().toISOString(),
        author: { id: user.id, name: account.name, photo: null }, reactions: [], replyTo: null,
      } } });
    });
    await page.route(`**/api/groups/${id}/messages/nota-de-prueba/audio`, (route) => {
      const wav = twoSecondsOfAudio();
      const range = /^bytes=(\d+)-(\d*)$/.exec(route.request().headers().range ?? "");
      const headers = { "accept-ranges": "bytes", "content-type": "audio/wav" };
      if (!range) return route.fulfill({ headers, body: wav });
      const start = Number(range[1]);
      const end = range[2] ? Math.min(Number(range[2]), wav.length - 1) : wav.length - 1;
      return route.fulfill({ status: 206, headers: { ...headers, "content-range": `bytes ${start}-${end}/${wav.length}` },
        body: wav.subarray(start, end + 1) });
    });
    await page.goto(`/grupos/${id}`);
    const input = page.getByRole("textbox", { name: /Mensaje para/ });
    const action = page.locator(".composer .sendbtn");
    await expect(action).toHaveAccessibleName("Grabar nota de voz");
    const sameButton = await action.elementHandle();
    await input.fill("Un mensaje por escrito");
    await expect(action).toHaveAccessibleName("Mandar");
    expect(await action.evaluate((element, original) => element === original, sameButton)).toBe(true);
    await action.click();
    const sentText = page.getByText("Un mensaje por escrito", { exact: true });
    await expect(sentText).toBeVisible();
    const log = await page.getByRole("log", { name: "Mensajes del grupo" }).boundingBox();
    const message = await sentText.boundingBox();
    expect(message!.x + message!.width).toBeGreaterThan(log!.x + log!.width * 0.75); // a la derecha queda lugar para tu foto
    await expect(action).toHaveAccessibleName("Grabar nota de voz");
    await action.click();
    // La primera vez avisa que el audio puede circular. Si se cancela, no graba y vuelve a avisar.
    const notice = page.getByRole("dialog", { name: "Antes de grabar" });
    await notice.getByRole("button", { name: "Cancelar" }).click();
    await expect(notice).toHaveCount(0);
    await expect(action).toHaveAccessibleName("Grabar nota de voz");
    await action.click();
    await notice.getByRole("button", { name: "Entendido, grabar" }).click();
    await expect(notice).toHaveCount(0);
    await expect(action).toHaveAccessibleName("Mandar audio");
    await expect(input).toHaveCount(0);
    await expect(page.getByLabel("Tiempo de grabación")).toBeVisible();
    await expect.poll(() => page.locator(".composer-voice__wave line").evaluateAll((lines) =>
      lines.some((line) => Number(line.getAttribute("y1")) < 10))).toBe(true);
    await expect(page.locator("html")).toHaveAttribute("data-voice-recorded", "1");
    expect(await action.evaluate((element, original) => element === original, sameButton)).toBe(true);
    await action.click();
    await expect(page.getByRole("alert")).toHaveText("Probá de nuevo.");
    await expect(action).toHaveAccessibleName("Mandar audio");
    await action.click();
    const voice = page.getByRole("group", { name: `Nota de voz de ${account.name}` });
    await expect(voice).toBeVisible();
    const bubble = await voice.boundingBox();
    expect(bubble!.x + bubble!.width).toBeGreaterThan(log!.x + log!.width * 0.75); // a la derecha queda lugar para tu foto
    await expect(action).toHaveAccessibleName("Grabar nota de voz");
    await expect(input).toBeVisible();
    expect(keys).toHaveLength(2);
    expect(keys[0]).toBeTruthy();
    expect(keys[0]).toBe(keys[1]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375);
    await voice.getByRole("button", { name: "Reproducir audio" }).click();
    await expect.poll(() => voice.locator("line[data-played]").count()).toBeGreaterThan(0);
    await voice.getByRole("button", { name: "Pausar audio" }).click();
    await expect(voice.getByRole("button", { name: "Reproducir audio" })).toBeVisible();
    const slider = voice.getByRole("slider", { name: "Posición del audio" });
    const bounds = await slider.boundingBox();
    expect(bounds).not.toBeNull();
    await slider.click({ position: { x: bounds!.width * 0.7, y: bounds!.height / 2 } });
    await expect.poll(() => voice.locator("line[data-played]").count()).toBeGreaterThan(15);

    // Guardar: si el servidor está ocupado se puede reintentar
    let saves = 0;
    await page.route(`**/api/groups/${id}/messages/nota-de-prueba/audio/video`, (route) => ++saves === 1
      ? route.fulfill({ status: 503, json: { error: "Hay varios audios procesándose. Probá de nuevo." } })
      : route.fulfill({ contentType: "video/mp4", body: Buffer.from("video") }));
    await page.locator("#gm-nota-de-prueba").press("Enter");
    await page.getByRole("menuitem", { name: "Guardar o compartir audio" }).click();
    const saveDialog = page.getByRole("dialog", { name: "Guardar o compartir audio" });
    await expect(saveDialog.getByRole("alert")).toHaveText("Hay varios audios procesándose. Probá de nuevo.");
    await saveDialog.getByRole("button", { name: "Reintentar" }).click();
    const download = page.waitForEvent("download");
    await saveDialog.getByRole("link", { name: "Guardar" }).click();
    expect((await download).suggestedFilename()).toBe("audio-qule-ar.mp4");
    await page.keyboard.press("Escape");
    await expect(saveDialog).toHaveCount(0);

    // Ya aceptado, el aviso no vuelve a aparecer
    await action.click();
    await expect(action).toHaveAccessibleName("Mandar audio");
    await expect(notice).toHaveCount(0);
    await page.getByRole("button", { name: "Descartar audio" }).click();
  });
}
