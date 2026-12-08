import { PA_QULEAR_MAX_PHOTOS, PA_QULEAR_MINUTES } from "@mortero/shared/paQulear";
import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router";
import { api, type MyPaQulear, type NearbyPerson } from "../api";
import { useMe } from "../App";
import { Avatar } from "../components/Avatar";
import { ClockIcon, FlameIcon, RefreshIcon } from "../components/Icons";
import { SkeletonGrid } from "../components/Skeleton";
import { UserName } from "../components/UserName";
import { useTabTransition } from "../features/navigation/pageTransition";
import { useRememberScroll } from "../features/navigation/viewMemory";
import { PaQulearContent } from "../features/paQulear/PaQulearContent";
import { isActive, minutesLeft } from "../features/paQulear/PaQulearMark";
import { PaQulearSheet } from "../features/paQulear/PaQulearSheet";

type Page = { people: NearbyPerson[]; nextOffset: number | null };

/** Pestaña de Gente: quiénes avisaron que están con ganas ahora, y el botón para avisar vos. */
export function PaQulear({ tabs }: { tabs: React.ReactNode }) {
  const enter = useTabTransition();
  const { me } = useMe();
  const [mine, setMine] = useState<MyPaQulear | null>(null);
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
      const [own, page] = await Promise.all([api<MyPaQulear>("/pa-qulear"), api<Page>("/nearby?paqulear=1")]);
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
      const page = await api<Page>(`/nearby?paqulear=1&offset=${offset}`);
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
      setMine(await api<MyPaQulear>("/pa-qulear", { method: "DELETE" }));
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

  const people = list?.people.filter((p) => isActive(p.paQulear)) ?? [];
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
      <div className="paq-list">
        {mine && (own ? (
          <section className="paq paq--mine" aria-label="Tu aviso">
            <div className="paq__head">
              <span className="paq__icon"><FlameIcon /></span>
              <div className="paq__who"><b>Estás pa' qulear</b><TimeLeft value={own} /></div>
            </div>
            <PaQulearContent value={own} name="" mine />
            <div className="row">
              {own.photos.length < PA_QULEAR_MAX_PHOTOS && <button className="btn btn--small" onClick={() => setOpen(true)}>Sumar fotos</button>}
              <button className="btn btn--small" onClick={() => void end()}>Terminar ahora</button>
            </div>
          </section>
        ) : (
          <section className="paq paq--mine" aria-label="Tu aviso">
            <div className="paq__head">
              <span className="paq__icon"><FlameIcon /></span>
              <p className="paq__who">{mine.available ? `¿Estás con ganas ahora? Avisá por ${PA_QULEAR_MINUTES} minutos, una vez por día.` : "Ya usaste tu media hora de hoy. Mañana tenés otra."}</p>
            </div>
            {mine.available && (me?.profile?.incognito
              ? <p className="muted small">Estás en incógnito y nadie te vería. Desactivalo en Configuración para avisar.</p>
              : <button className="btn btn--primary" onClick={() => setOpen(true)}>Estoy pa' qulear</button>)}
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
      {open && mine && <PaQulearSheet mine={{ ...mine, active: own }} onChange={setMine} onClose={() => setOpen(false)} />}
    </div>
  );
}

function TimeLeft({ value }: { value: NonNullable<NearbyPerson["paQulear"]> }) {
  const min = minutesLeft(value);
  return <span className="paq__time"><ClockIcon /> {min === 1 ? "Queda 1 min" : `Quedan ${min} min`}</span>;
}

function PersonCard({ p }: { p: NearbyPerson }) {
  const nav = useNavigate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const value = p.paQulear!;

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
    <article className="paq" aria-label={p.name}>
      <div className="paq__head">
        <Link to={`/perfil/${p.id}`} className="paq__person">
          <Avatar src={p.photo} name={p.name} size={48} blur={p.blur} />
          <span className="paq__who">
            <span className="paq__name">
              {p.online ? <i className="dot dot--on" /> : p.recent ? <i className="dot dot--recent" /> : null}
              <b><UserName name={p.name} />{p.age != null && `, ${p.age}`}</b>
            </span>
            {p.distance && <span className="muted small">{p.distance}</span>}
          </span>
        </Link>
        <TimeLeft value={value} />
      </div>
      <PaQulearContent value={value} name={p.name} />
      {error && <p className="error" role="alert">{error}</p>}
      <button className="btn btn--small btn--primary" disabled={busy} onClick={() => void message()}>Mandar mensaje</button>
    </article>
  );
}
