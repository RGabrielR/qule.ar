import { useState } from "react";
import { useNightPrompt } from "./nightPrompts";

/**
 * La consigna del momento, arriba del chat de "Nadie brinda solo" (ver nightPrompts.ts). Es solo una invitación a
 * escribir: se contesta con un mensaje común, con las mismas reglas que el resto del chat. No guarda ni manda nada;
 * lo único que queda es, en este dispositivo, qué consigna cerraste. La siguiente vuelve a aparecer.
 */
const KEY = "qule:consigna-nochebuena-2026";

function lastClosed() {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

export function NightPromptCard({ onAnswer }: { onAnswer: () => void }) {
  const prompt = useNightPrompt();
  const [closed, setClosed] = useState(lastClosed);

  if (!prompt || closed === prompt.id) return null;

  function close(id: string) {
    setClosed(id);
    try {
      localStorage.setItem(KEY, id);
    } catch {
      /* sin storage: se oculta solo por ahora */
    }
  }

  return (
    <section key={prompt.id} className="notice night-prompt" aria-labelledby="night-prompt-title">
      <div className="night-prompt__text">
        <p id="night-prompt-title" className="muted small">Consigna de {prompt.when}</p>
        <p className="night-prompt__question">{prompt.question}</p>
        <p className="muted small">{prompt.hint}</p>
        <div className="night-prompt__actions">
          <button type="button" className="btn btn--small btn--primary" onClick={onAnswer}>Escribir</button>
          <button type="button" className="btn btn--small btn--ghost" onClick={() => close(prompt.id)}>Cerrar</button>
        </div>
      </div>
    </section>
  );
}
