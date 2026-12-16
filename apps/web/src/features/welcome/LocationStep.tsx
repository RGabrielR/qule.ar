import { useState, type RefObject } from "react";
import { useMe } from "../../App";
import { PinIcon } from "../../components/Icons";
import { shareLocation, type ShareResult } from "../../location";

const PROBLEM: Record<Exclude<ShareResult, "ok">, string> = {
  denied: "El navegador no nos dio permiso. Podés habilitarlo en los ajustes del sitio y compartirla después desde Gente.",
  unsupported: "Este navegador no permite compartir la ubicación. Podés seguir igual.",
  error: "No pudimos encontrar tu zona. Probá de nuevo o compartila después desde Gente.",
};

export function LocationStep({ titleRef, onNext }: { titleRef: RefObject<HTMLHeadingElement | null>; onNext: () => void }) {
  const { reload } = useMe();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<Exclude<ShareResult, "ok"> | null>(null);

  async function share() {
    setBusy(true);
    setProblem(null);
    const result = await shareLocation();
    if (result === "ok") {
      await reload();
      onNext();
      return;
    }
    setProblem(result);
    setBusy(false);
  }

  return (
    <>
      <span className="welcome__icon"><PinIcon /></span>
      <h1 className="auth__title" ref={titleRef} tabIndex={-1}>Mirá quién está cerca</h1>
      <p className="muted">Compartí tu ubicación para ver primero a la gente de tu zona, y que te encuentren.</p>
      <ul className="welcome__list muted small">
        <li>No guardamos dónde estás: solo una zona de unos 500 m.</li>
        <li>Los demás ven a qué distancia estás, en tramos. Nunca un punto en el mapa.</li>
        <li>Podés ocultar la distancia o borrar tu ubicación cuando quieras, en Configuración.</li>
      </ul>
      {problem && <p className="error" role="alert">{PROBLEM[problem]}</p>}
      {problem !== "unsupported" && (
        <button className="btn btn--primary" disabled={busy} onClick={share}>{busy ? "Buscando…" : "Compartir mi ubicación"}</button>
      )}
      <button className="btn btn--ghost" disabled={busy} onClick={onNext}>{problem ? "Seguir sin ubicación" : "Ahora no"}</button>
    </>
  );
}
