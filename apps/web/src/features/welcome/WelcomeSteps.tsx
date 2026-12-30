import { useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { useMe } from "../../App";
import { Wordmark } from "../../components/Wordmark";
import { GroupsStep } from "./GroupsStep";
import { LocationStep } from "./LocationStep";
import { PhotoStep } from "./PhotoStep";

const STEPS = ["foto", "ubicacion", "grupos"] as const;

/**
 * Los primeros pasos, apenas se crea el perfil: una foto, la ubicación y un grupo con movimiento.
 * Todo es opcional y se puede saltear; después se completa desde Yo y desde Gente.
 * Si ya hay foto o ubicación (por ejemplo, al recargar), arranca en el primer paso que falta.
 */
export function WelcomeSteps() {
  const { me } = useMe();
  const [index, setIndex] = useState(() => {
    if (!me?.photos.some((p) => !p.isPrivate)) return 0;
    return me.profile?.hasLocation ? 2 : 1;
  });
  const title = useRef<HTMLHeadingElement>(null);
  const first = useRef(true);

  // Al pasar de paso, el foco va al título nuevo: si no, quien usa lector de pantalla no se entera
  useEffect(() => {
    if (first.current) first.current = false;
    else title.current?.focus();
  }, [index]);

  const step = STEPS[index];
  const next = () => setIndex((i) => Math.min(i + 1, STEPS.length - 1));

  return (
    <div className="auth">
      <Wordmark />
      <div className="auth__card welcome">
        <p className="muted small">Paso {index + 1} de {STEPS.length}</p>
        {step === "foto" && <PhotoStep titleRef={title} onNext={next} />}
        {step === "ubicacion" && <LocationStep titleRef={title} onNext={next} />}
        {step === "grupos" && <GroupsStep titleRef={title} />}
      </div>
      {step !== "grupos" && <Link className="linkbtn small muted" to="/cerca" replace>Saltear todo y entrar</Link>}
    </div>
  );
}
