import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { Link } from "react-router";
import { api, ApiError, authClient, closeSocket, type NotifyKind } from "../api";
import { useMe } from "../App";
import { APP_NAME, THEME_LABELS, themes, type ThemeName } from "../brand";
import { BackIcon, ChevronRightIcon } from "../components/Icons";
import { usePageTransition } from "../features/navigation/pageTransition";
import { useSectionBack } from "../useSectionBack";
import { useRememberScroll } from "../features/navigation/viewMemory";
import { disablePush, enablePush, pushHelp, pushState, testPush, type PushState } from "../push";
import { getTheme, setTheme } from "../theme";
import { forgetReplies, hasLearned } from "../features/replies/learnedReplies";
import { repliesEnabled, setRepliesEnabled } from "../features/replies/replyPreference";
import { staffNotices } from "../features/moderation/notices";
import { resetGrid } from "./Nearby";

const NOTICES: { kind: NotifyKind; label: string; hint?: string }[] = [
  { kind: "reportes", label: "Respuestas de Moderación" },
  { kind: "mensajes", label: "Mensajes privados" },
  { kind: "toques", label: "Toques" },
  { kind: "respuestas", label: "Respuestas en grupos", hint: "Cuando alguien responde un mensaje tuyo." },
  { kind: "grupos", label: "Mensajes nuevos en grupos", hint: "Como mucho uno cada 10 minutos por grupo. También podés silenciar un grupo solo." },
  { kind: "solicitudes", label: "Solicitudes e invitaciones", hint: "Pedidos para entrar a tus grupos, invitaciones y cuando te aceptan." },
];

/** Qué avisos le llegan. Se guarda en la cuenta, así vale para todos los dispositivos. */
function NoticePrefs({ initial, staff, owner }: { initial: Partial<Record<NotifyKind, boolean>>; staff: boolean; owner: boolean }) {
  const { reload } = useMe();
  const [prefs, setPrefs] = useState(initial);
  const [error, setError] = useState("");

  async function toggle(kind: NotifyKind) {
    const on = prefs[kind] !== false;
    const before = prefs;
    setPrefs({ ...prefs, [kind]: !on });
    setError("");
    try {
      const r = await api<{ notifyPrefs: Partial<Record<NotifyKind, boolean>> }>("/me/notificaciones", { method: "PUT", json: { [kind]: !on } });
      setPrefs(r.notifyPrefs);
      // El número de Grupos en la barra mira esta opción: que se entere sin recargar
      if (kind === "grupos") reload().catch(() => {});
    } catch {
      setPrefs(before);
      setError("No pudimos guardar el cambio. Probá de nuevo.");
    }
  }

  return (
    <>
      <p className="muted small prefs__lead">¿Qué avisos querés recibir?</p>
      <ul className="prefs">
        {(staff ? [...NOTICES, ...staffNotices(owner)] : NOTICES).map((n) => {
          const on = prefs[n.kind] !== false;
          return (
            <li key={n.kind} className="setting">
              <div>
                <p>{n.label}</p>
                {n.hint && <p className="muted small">{n.hint}</p>}
              </div>
              <button className={`switch ${on ? "switch--on" : ""}`} role="switch" aria-checked={on} aria-label={n.label} onClick={() => toggle(n.kind)}>
                <span />
              </button>
            </li>
          );
        })}
      </ul>
      {error && <p className="error small hint" role="alert">{error}</p>}
    </>
  );
}

function NotificationsSetting({ prefs, staff, owner }: { prefs: Partial<Record<NotifyKind, boolean>>; staff: boolean; owner: boolean }) {
  const [state, setState] = useState<PushState | null>(null);
  const [busy, setBusy] = useState(false);
  const [test, setTest] = useState("");
  useEffect(() => {
    pushState().then(setState).catch(() => setState("unsupported"));
  }, []);
  if (!state || state === "disabled") return null;

  async function toggle() {
    setBusy(true);
    setTest("");
    try {
      const next = state === "on" ? await disablePush() : await enablePush();
      setState(next);
      if (next === "on") await sendTest();
    } catch {
      setState(await pushState().catch(() => "unsupported" as const));
    } finally {
      setBusy(false);
    }
  }

  async function sendTest() {
    setTest("Mandando…");
    const sent = await testPush().catch(() => 0);
    setTest(sent ? `Mandamos una de prueba a ${sent === 1 ? "tu dispositivo" : `tus ${sent} dispositivos`}. Si no la ves, revisá que el navegador tenga permiso para mostrar notificaciones en tu sistema.` : "No pudimos mandarla. Probá desactivarlas y activarlas de nuevo.");
  }

  return (
    <section className="section">
      <div className="setting">
        <div>
          <h2 className="section__title section__title--tight">Notificaciones</h2>
          <p className="muted small">{pushHelp(state, APP_NAME)}</p>
        </div>
        {(state === "on" || state === "off") && (
          <button className={`switch ${state === "on" ? "switch--on" : ""}`} role="switch" aria-checked={state === "on"} aria-label="Notificaciones" disabled={busy} onClick={toggle}>
            <span />
          </button>
        )}
      </div>
      {state === "on" && (
        <>
          <p className="small hint">
            <button className="linkbtn" onClick={sendTest} disabled={busy}>Mandarme una de prueba</button>
            {test && <span className="muted" role="status"> · {test}</span>}
          </p>
          <NoticePrefs initial={prefs} staff={staff} owner={owner} />
        </>
      )}
    </section>
  );
}

function ThemeSetting() {
  const [theme, setCurrent] = useState(getTheme);
  const choose = (t: ThemeName) => setTheme(t, () => flushSync(() => setCurrent(t)));
  return (
    <section className="section">
      <h2 className="section__title section__title--tight">Apariencia</h2>
      <p className="muted small lead">Penumbra es un oscuro más suave, para usar de día o con mucho brillo.</p>
      <div className="segmented" role="radiogroup" aria-label="Tema">
        {(Object.keys(themes) as ThemeName[]).map((t) => (
          <button key={t} role="radio" aria-checked={theme === t} onClick={() => choose(t)}>{THEME_LABELS[t]}</button>
        ))}
      </div>
    </section>
  );
}

function RepliesSetting({ userId }: { userId: string }) {
  const [on, setOn] = useState(repliesEnabled);
  const [learned, setLearned] = useState(() => hasLearned(userId));
  const [forgotten, setForgotten] = useState(false);
  function toggle() {
    setRepliesEnabled(!on);
    setOn(!on);
  }
  function forget() {
    forgetReplies();
    setLearned(false);
    setForgotten(true);
  }
  return (
    <section className="section">
      <div className="setting">
        <div>
          <h2 className="section__title section__title--tight">Respuestas sugeridas</h2>
          <p className="muted small">En los chats privados te proponemos respuestas cortas. Aprenden de lo que más repetís, quedan solo en tu dispositivo y nunca se mandan solas.</p>
        </div>
        <button className={`switch ${on ? "switch--on" : ""}`} role="switch" aria-checked={on} aria-label="Respuestas sugeridas" onClick={toggle}>
          <span />
        </button>
      </div>
      {learned && <p className="small hint"><button type="button" className="linkbtn" onClick={forget}>Borrar lo que aprendieron</button></p>}
      <p className="muted small" role="status">{forgotten && "Listo, se borró lo que aprendieron."}</p>
    </section>
  );
}

export function Settings() {
  const { me, reload } = useMe();
  const enter = usePageTransition();
  const goBack = useSectionBack("/yo");
  const pageRef = useRef<HTMLDivElement>(null);
  // Al volver (por ejemplo, de Personas bloqueadas) queda donde estabas; al entrar desde Mi perfil arranca arriba
  useRememberScroll(pageRef, enter !== "page--forward");
  const [blockedCount, setBlockedCount] = useState<number | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteText, setDeleteText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    api<{ total: number }>("/blocks/page?limit=0").then((r) => setBlockedCount(r.total)).catch(() => {});
  }, []);

  if (!me?.profile) return null;

  async function change(action: () => Promise<void>) {
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "No se pudo aplicar el cambio. Probá de nuevo.");
    } finally {
      setBusy(false);
    }
  }

  function updatePrivacy(json: { incognito?: boolean; showDistance?: boolean; showAge?: boolean; hideExplicit?: boolean }) {
    return change(async () => {
      await api("/me/privacy", { method: "PUT", json });
      resetGrid();
      await reload();
    });
  }

  function clearLocation() {
    return change(async () => {
      await api("/me/location", { method: "DELETE" });
      resetGrid();
      await reload();
    });
  }

  function logout() {
    return change(async () => {
      const result = await authClient.signOut();
      if (result.error) throw new Error();
      closeSocket();
      await reload();
    });
  }

  function deleteAccount() {
    return change(async () => {
      await api("/me", { method: "DELETE" });
      closeSocket();
      await reload();
    });
  }

  return (
    <div className="page" ref={pageRef}>
      <header className="topbar topbar--thread">
        <button type="button" className="iconbtn" onClick={goBack} aria-label="Volver a Mi perfil"><BackIcon /></button>
        <h1 className="topbar__title">Configuración</h1>
      </header>

      <div className={`page__body ${enter}`}>
      <ThemeSetting />
      <NotificationsSetting prefs={me.profile.notifyPrefs ?? {}} staff={(me.user.access ?? []).length > 0} owner={(me.user.access ?? []).includes("owner")} />
      <RepliesSetting userId={me.user.id} />
      {error && <p className="notice notice--error" role="alert">{error}</p>}
      <section className="section">
        <h2 className="section__title">Fotos</h2>
        <div className="stack">
          <label className="check">
            <input
              type="checkbox"
              checked={me.profile.hideExplicit}
              disabled={busy}
              onChange={(e) => updatePrivacy({ hideExplicit: e.currentTarget.checked })}
            />
            <span><b>Tapar fotos explícitas.</b> Las fotos con genitales o culo al descubierto se ven borrosas en la grilla y en los perfiles, con un botón para verlas igual. Tus fotos las ves siempre normales.</span>
          </label>
          <p className="muted small">Las reconoce un modelo que corre en nuestro servidor: ninguna foto sale a otra empresa. Puede equivocarse; no se usa para nada más que taparlas.</p>
        </div>
      </section>

      <section className="section">
        <h2 className="section__title">Privacidad y ubicación</h2>
        <div className="stack">
          <p className="muted small">
            {me.profile.hasLocation
              ? "Mientras usás la app, tu zona se actualiza sola. Guardamos una zona de unos 500 m."
              : "Todavía no compartiste tu ubicación."}
          </p>
          <label className="check">
            <input
              type="checkbox"
              checked={me.profile.incognito}
              disabled={busy}
              onChange={(e) => updatePrivacy({ incognito: e.currentTarget.checked })}
            />
            <span><b>Modo incógnito.</b> No aparecés en la grilla, nadie ve si estás en línea y tus visitas a perfiles no quedan registradas. Podés seguir chateando con quien quieras.</span>
          </label>
          <label className="check">
            <input
              type="checkbox"
              checked={me.profile.showDistance}
              disabled={busy}
              onChange={(e) => updatePrivacy({ showDistance: e.currentTarget.checked })}
            />
            <span>Mostrar a qué distancia estoy. Si lo apagás, tampoco vas a ver la distancia de los demás.</span>
          </label>
          <label className="check">
            <input
              type="checkbox"
              checked={me.profile.showAge}
              disabled={busy}
              onChange={(e) => updatePrivacy({ showAge: e.currentTarget.checked })}
            />
            <span><b>Mostrar mi edad.</b> Si lo apagás, tu edad queda oculta y tu perfil aparece solo en búsquedas sin filtro de edad.</span>
          </label>
          {me.profile.hasLocation && (
            <button
              className="btn btn--ghost settings__clear-location"
              disabled={busy}
              onClick={clearLocation}
            >
              Borrar mi ubicación
            </button>
          )}
        </div>
      </section>

      <section className="section">
        <h2 className="section__title">Personas bloqueadas</h2>
        <Link to="/yo/configuracion/bloqueadas" className="settings-link">
          <span>
            {blockedCount == null ? "Ver la lista"
              : blockedCount === 0 ? "No bloqueaste a nadie"
              : `${blockedCount} ${blockedCount === 1 ? "persona" : "personas"}`}
          </span>
          <ChevronRightIcon />
        </Link>
      </section>

      <section className="section">
        <h2 className="section__title">Cuenta</h2>
        <p className="muted small">{me.user.email}</p>
        <div className="stack settings__account-actions">
          <Link to="/yo/reportes" className="btn btn--ghost">Mis reportes</Link>
          <button className="btn" onClick={logout} disabled={busy}>Cerrar sesión</button>
          {deleting ? (
            <div className="confirm confirm--danger">
              <p>Se borran tu perfil, tus fotos y tus mensajes. <b>No se puede deshacer.</b> Escribí <b>borrar</b> para confirmar.</p>
              <input className="input" value={deleteText} onChange={(e) => setDeleteText(e.target.value)} aria-label="Escribí borrar para confirmar" />
              <div className="row">
                <button className="btn" onClick={() => { setDeleting(false); setDeleteText(""); }}>Cancelar</button>
                <button className="btn btn--danger" disabled={busy || deleteText.trim().toLowerCase() !== "borrar"} onClick={deleteAccount}>Borrar mi cuenta</button>
              </div>
            </div>
          ) : (
            <button className="btn btn--ghost btn--dangertext" onClick={() => setDeleting(true)}>Borrar mi cuenta</button>
          )}
        </div>
        <p className="fineprint">
          {APP_NAME} es software libre (AGPL-3.0), hecho en comunidad. Está en beta:{" "}
          <Link to="/terminos">Términos</Link> · <Link to="/privacidad">Privacidad</Link>.
        </p>
      </section>
      </div>
    </div>
  );
}
