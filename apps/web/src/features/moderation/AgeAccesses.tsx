import { useEffect, useState } from "react";
import { api } from "../../api";
import { UserName } from "../../components/UserName";

type Access = { id: string; at: string; by: string; person: string; reason: string };

const fmt = (iso: string) => new Date(iso).toLocaleString("es-AR", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

/**
 * Quién abrió documentos de edad, cuándo y por qué. Con `userId`, los de esa cuenta; sin él, los últimos de todas. Lo ve
 * también quien tiene el permiso Verificar edad, para que la administración general no sea la única que controla.
 * `version`: al cambiar, se vuelve a pedir.
 */
export function AgeAccesses({ userId, version = 0 }: { userId?: string; version?: number }) {
  const [items, setItems] = useState<Access[] | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let alive = true;
    api<Access[]>(`/admin/age/accesses${userId ? `?userId=${encodeURIComponent(userId)}` : ""}`)
      .then((r) => { if (alive) { setItems(r); setError(""); } })
      .catch((e) => { if (alive) setError((e as Error).message); });
    return () => { alive = false; };
  }, [userId, version]);

  return (
    <section className="agecheck__accesses" aria-labelledby="age-accesses-title">
      <h3 id="age-accesses-title">Últimos accesos</h3>
      {error && <p className="error small" role="alert">{error}</p>}
      {items && items.length === 0 && <p className="muted small">Nadie abrió {userId ? "este documento" : "un documento"} todavía.</p>}
      {items && items.length > 0 && (
        <ul className="small">
          {items.map((a) => (
            <li key={a.id}>
              <b><UserName name={a.by} /></b>{!userId && <> abrió el de <UserName name={a.person} /></>}
              <span className="muted"> · {fmt(a.at)}</span>
              <span className="agecheck__reason">{a.reason}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
