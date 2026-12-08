import { PARA_YA_MAX_PHOTOS, PARA_YA_MINUTES } from "@mortero/shared/paraYa";
import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router";
import { api, type MyParaYa, type NearbyPerson } from "../api";
import { useMe } from "../App";
import { Avatar } from "../components/Avatar";
import { ClockIcon, FlameIcon, RefreshIcon } from "../components/Icons";
import { SkeletonGrid } from "../components/Skeleton";
import { UserName } from "../components/UserName";
import { useTabTransition } from "../features/navigation/pageTransition";
import { useRememberScroll } from "../features/navigation/viewMemory";
import { ParaYaContent } from "../features/paraYa/ParaYaContent";
import { isActive, minutesLeft } from "../features/paraYa/ParaYaMark";
import { ParaYaSheet } from "../features/paraYa/ParaYaSheet";

type Page = { people: NearbyPerson[]; nextOffset: number | null };

/** Pestaña de Gente: quiénes avisaron que están con ganas ahora, y el botón para avisar vos. */
export function ParaYa({ tabs }: { tabs: React.ReactNode }) {
  const enter = useTabTransition();
  const { me } = useMe();
  const [mine, setMine] = useState<MyParaYa | null>(null);
  const [list, setList] = useState<Page | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [open, setOpen] = useState(false);
  const pageRef = useRef<HTMLDivElement>(null);
  useRememberScroll(pageRef, list != null);

  const load = useCallback(async () => {
    setBusy(true);
    setFailed(false);
    try {
      const [own, page] = await Promise.all([api<MyParaYa>("/para-ya"), api<Page>("/nearby?paraya=1")]);
      setMine(own);
      setList(page);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  async function more(offset: number) {
    setBusy(true);
    try {
      const page = await api<Page>(`/nearby?paraya=1&offset=${offset}`);
      setList((prev) => {
        const seen = new Set(prev?.people.map((p) => p.id));
        return { people: [...(prev?.people ?? []), ...page.people.filter((p) => !seen.has(p.id))], nextOffset: page.nextOffset };
      });
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function end() {
    setError("");
    try {
      setMine(await api<MyParaYa>("/para-ya", { method: "DELETE" }));
    } catch (err) {
      setError((err as Error).message);
    }
  }

  // Cada medio minuto se actualiza lo que falta y se van los que terminaron, sin pedirle nada al servidor
  const [, tick] = useState(0);
  useEffect(() => {
    const t = window.setInterval(() => tick((n) => n + 1), 30_000);
    return () => window.clearInterval(t);
  }, []);

  const people = list?.people.filter((p) => isActive(p.paraYa)) ?? [];
  const own = isActive(mine?.active) ? mine.active : null;

  return (
    <div className={`page ${enter}`} ref={pageRef}>
      <header className="topbar">
        <h1 className="topbar__title">Gente</h1>
        <div className="topbar__actions">
          <button className={`iconbtn ${busy ? "iconbtn--busy" : ""}`} disabled={busy} onClick={() => void load()} aria-label="Actualizar" title="Actualizar"><RefreshIcon /></button>
        </div>
      </header>
      {tabs}
      {failed && <div className="notice notice--error" role="alert">No pudimos cargar esta parte. Probá de nuevo en un rato.</div>}
      {error && <div className="notice notice--error" role="alert">{error}</div>}
      <div className="paraya-list">
        {mine && (own ? (
          <section className="paraya paraya--mine" aria-label="Tu aviso">
            <div className="paraya__head">
              <span className="paraya__icon"><FlameIcon /></span>
              <div className="paraya__who"><b>Estás para ya</b><TimeLeft value={own} /></div>
            </div>
            <ParaYaContent value={own} name="" mine />
            <div className="row">
              {own.photos.length < PARA_YA_MAX_PHOTOS && <button className="btn btn--small" onClick={() => setOpen(true)}>Sumar fotos</button>}
              <button className="btn btn--small" onClick={() => void end()}>Terminar ahora</button>
            </div>
          </section>
        ) : (
          <section className="paraya paraya--mine" aria-label="Tu aviso">
            <div className="paraya__head">
              <span className="paraya__icon"><FlameIcon /></span>
              <p className="paraya__who">{mine.available ? `¿Estás con ganas ahora? Avisá por ${PARA_YA_MINUTES} minutos, una vez por día.` : "Ya usaste tu media hora de hoy. Mañana tenés otra."}</p>
            </div>
            {mine.available && (me?.profile?.incognito
              ? <p className="muted small">Estás en incógnito y nadie te vería. Desactivalo en Configuración para avisar.</p>
              : <button className="btn btn--primary" onClick={() => setOpen(true)}>Estoy para ya</button>)}
          </section>
        ))}
        {!list && !failed && <SkeletonGrid />}
        {list && people.length === 0 && (
          <div className="empty">
            <p className="empty__title">Ahora no hay nadie</p>
            <p className="muted">Cuando alguien avise, lo vas a ver acá.</p>
          </div>
        )}
        {people.map((p) => <PersonCard key={p.id} p={p} />)}
        {list?.nextOffset != null && <div className="center"><button className="btn btn--small" disabled={busy} onClick={() => void more(list.nextOffset!)}>Ver más</button></div>}
      </div>
      {open && mine && <ParaYaSheet mine={{ ...mine, active: own }} onChange={setMine} onClose={() => setOpen(false)} />}
    </div>
  );
}

function TimeLeft({ value }: { value: NonNullable<NearbyPerson["paraYa"]> }) {
  const min = minutesLeft(value);
  return <span className="paraya__time"><ClockIcon /> {min === 1 ? "Queda 1 min" : `Quedan ${min} min`}</span>;
}

function PersonCard({ p }: { p: NearbyPerson }) {
  const nav = useNavigate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const value = p.paraYa!;

  async function message() {
    setBusy(true);
    setError("");
    try {
      const { id } = await api<{ id: string }>("/conversations", { method: "POST", json: { userId: p.id } });
      nav(`/mensajes/${id}`);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <article className="paraya" aria-label={p.name}>
      <div className="paraya__head">
        <Link to={`/perfil/${p.id}`} className="paraya__person">
          <Avatar src={p.photo} name={p.name} size={48} blur={p.blur} />
          <span className="paraya__who">
            <span className="paraya__name">
              {p.online ? <i className="dot dot--on" /> : p.recent ? <i className="dot dot--recent" /> : null}
              <b><UserName name={p.name} />{p.age != null && `, ${p.age}`}</b>
            </span>
            {p.distance && <span className="muted small">{p.distance}</span>}
          </span>
        </Link>
        <TimeLeft value={value} />
      </div>
      <ParaYaContent value={value} name={p.name} />
      {error && <p className="error" role="alert">{error}</p>}
      <button className="btn btn--small btn--primary" disabled={busy} onClick={() => void message()}>Mandar mensaje</button>
    </article>
  );
}
