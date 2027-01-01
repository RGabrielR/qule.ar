import { FALLING_STARS, MAX_FALLING, type ChatTheme } from "@mortero/shared/chatTheme";
import { useState } from "react";
import { CHAT_COLOR_LABELS, DEFAULT_CHAT_COLOR } from "../../brand";
import { DialogFocus } from "../../components/DialogFocus";
import { StarIcon } from "../../components/Icons";
import { ReactionIcon } from "../../components/Reactions";
import { useSheetExit } from "../../components/useSheetExit";
import { FallingStars } from "../awareness/FallingStars";
import { CHAT_COLORS, cleanChatTheme, FALLING_OPTIONS } from "./chatTheme";

/**
 * Hoja para elegir el tema de un chat: el color y lo que cae de fondo, con una muestra. No cambia nada hasta guardar.
 * `note` dice quién lo va a ver.
 */
export function ChatThemeSheet({ theme, note, onSave, onClose }: {
  theme: ChatTheme | null;
  note: string;
  onSave: (theme: ChatTheme | null) => void | Promise<void>;
  onClose: () => void;
}) {
  const [color, setColor] = useState(theme?.color ?? DEFAULT_CHAT_COLOR);
  const [falling, setFalling] = useState(theme?.falling ?? []);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const { close, backdrop } = useSheetExit(onClose);
  const full = falling.length >= MAX_FALLING;

  function toggle(kind: string) {
    setFalling((list) => list.includes(kind) ? list.filter((k) => k !== kind) : [...list, kind]);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    setError("");
    try {
      await onSave(cleanChatTheme({ color, falling }));
      close();
    } catch (err) {
      setError((err as Error).message || "No se pudo guardar el tema. Probá de nuevo.");
      setSaving(false);
    }
  }

  return (
    <div className="sheet-backdrop" {...backdrop}>
      <form className="sheet chat-theme" role="dialog" aria-modal aria-labelledby="chat-theme-title" onSubmit={submit}>
        <DialogFocus onClose={close} />
        <div>
          <h2 id="chat-theme-title">Tema del chat</h2>
          <p className="muted small">{note}</p>
        </div>
        <div className={`chat-theme__preview chat-color-${color}`} aria-hidden="true">
          {falling.length > 0 && <FallingStars kinds={falling} />}
          <div className="bubble"><p>¿Unos mates?</p></div>
          <div className="bubble bubble--mine"><p>Dale, pongo la pava</p></div>
        </div>
        <div className="field" role="group" aria-labelledby="chat-theme-color">
          <span id="chat-theme-color">Color</span>
          <div className="chat-theme__colors">
            {CHAT_COLORS.map((name) => (
              <button key={name} type="button" className="chat-theme__color" aria-pressed={color === name} onClick={() => setColor(name)}>
                <span className={`chat-theme__swatch chat-color-${name}`} />
                {CHAT_COLOR_LABELS[name]}
              </button>
            ))}
          </div>
        </div>
        <div className="field" role="group" aria-labelledby="chat-theme-falling">
          <span id="chat-theme-falling">Lo que cae de fondo <span className="muted">(hasta {MAX_FALLING})</span></span>
          <div className="chat-theme__falling">
            {FALLING_OPTIONS.map(({ kind, label }) => {
              const on = falling.includes(kind);
              return (
                <button key={kind} type="button" className={`reaction-picker__btn ${on ? "reaction-picker__btn--on" : ""}`}
                  aria-label={label} title={label} aria-pressed={on} disabled={full && !on} onClick={() => toggle(kind)}>
                  {kind === FALLING_STARS ? <span className="chat-theme__star"><StarIcon filled size={24} /></span> : <ReactionIcon kind={kind} size={28} />}
                </button>
              );
            })}
          </div>
        </div>
        {error && <p className="error" role="alert">{error}</p>}
        <div className="row">
          <button type="button" className="btn" onClick={() => close()}>Cancelar</button>
          <button className="btn btn--primary" disabled={saving}>{saving ? "Guardando…" : "Guardar"}</button>
        </div>
      </form>
    </div>
  );
}
