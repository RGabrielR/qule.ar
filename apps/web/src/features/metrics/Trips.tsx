import type { Trip } from "@mortero/shared/metrics";
import { useEffect, useState } from "react";
import { api } from "../../api";
import { number } from "./ShareBar";

/** Las acciones más comunes, en palabras. El resto se muestra con su ruta: la pantalla es para quienes desarrollan. */
const LABELS: Record<string, string> = {
  "POST /auth/sign-up/email": "Crear la cuenta",
  "POST /auth/sign-in/email": "Entrar con mail",
  "POST /auth/sign-in/social": "Entrar con Google",
  "POST /auth/request-password-reset": "Pedir cambiar la contraseña",
  "POST /auth/reset-password": "Cambiar la contraseña",
  "GET /auth/verify-email": "Confirmar el mail",
  "PUT /me/profile": "Guardar el perfil",
  "PUT /me/location": "Compartir la ubicación",
  "POST /me/photos": "Subir una foto",
  "DELETE /me": "Borrar la cuenta",
  "GET /nearby": "Ver Gente",
  "GET /users/:id": "Abrir un perfil",
  "POST /users/:id/toques": "Mandar un toque",
  "GET /conversations": "Ver Mensajes",
  "POST /conversations": "Empezar una charla",
  "POST /conversations/:id/messages": "Mandar un mensaje privado",
  "GET /groups": "Ver Grupos",
  "POST /groups": "Crear un grupo",
  "POST /groups/:id/requests": "Pedir entrar a un grupo",
  "POST /groups/:id/messages": "Escribir en un grupo",
  "POST /groups/:id/messages/photo": "Mandar una foto a un grupo",
  "GET /files/:key": "Cargar una foto",
  "POST /reports": "Reportar",
};
const KINDS = [
  { key: "failed", label: "fallaron" }, { key: "slow", label: "tardaron" },
  { key: "limited", label: "frenadas por un límite" }, { key: "rejected", label: "rechazadas" },
] as const;

/** Con qué tropieza la gente: cuenta veces, no personas. */
export function Trips() {
  const [trips, setTrips] = useState<Trip[] | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    api<Trip[]>("/metrics/trips").then(setTrips).catch(() => setError(true));
  }, []);

  return (
    <section className="rcard" aria-labelledby="metrics-trips">
      <h2 id="metrics-trips" className="metrics__title">Con qué tropiezan</h2>
      <p className="muted small">
        Últimos 7 días, en veces y no en personas. "Fallaron" es un error nuestro y "tardaron", más de 3 segundos.
        Un rechazo puede estar bien: una contraseña equivocada también cuenta.
      </p>
      {error ? <p className="notice notice--error" role="alert">No pudimos cargar esta parte.</p>
        : !trips ? <p className="muted small" role="status">Cargando…</p>
        : trips.length === 0 ? <p className="muted small">Sin tropiezos en los últimos 7 días.</p>
        : (
          <ul className="metrics__list">
            {trips.map((t) => (
              <li key={t.route} className="trip">
                <b className="trip__name">{LABELS[t.route] ?? t.route}</b>
                <span className="small">
                  {KINDS.filter((k) => t[k.key] > 0).map((k, i) => (
                    <span key={k.key} className={k.key === "failed" ? "trip__failed" : undefined}>{i > 0 && " · "}{number(t[k.key])} {k.label}</span>
                  ))}
                </span>
                <span className="muted small">de {number(t.total)}</span>
              </li>
            ))}
          </ul>
        )}
    </section>
  );
}
