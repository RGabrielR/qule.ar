import { ZODIAC_SIGNS, type ZodiacSign } from "@mortero/shared/zodiac";
import { zodiacLabel } from "../features/profile/zodiac";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type TouchEvent } from "react";
import { NEARBY_PAGE_SIZE } from "@mortero/shared/nearby";
import { InstallBanner } from "../components/InstallBanner";
import { HivDayNotice } from "../features/awareness/HivDayNotice";
import { NightCareNotice } from "../features/awareness/NightCareNotice";
import { NochebuenaNotice } from "../features/awareness/NochebuenaNotice";
import { Link, useLocation, useNavigate } from "react-router";
import { UserName } from "../components/UserName";
import { LoadError, useRetryOnReconnect } from "../components/LoadError";
import { api, type NearbyPerson } from "../api";
import { useMe } from "../App";
import { useScreenTiming } from "../features/metrics/screenTiming";
import { CheckIcon, FilterIcon, PinIcon, RefreshIcon, StarIcon } from "../components/Icons";
import { LOCATION_EVENT, shareLocation, updatesAlone, type LocationEvent } from "../location";
import { BODY_TYPES, KINKS, LOOKING_FOR, POSITIONS, RELATIONSHIP, TRIBES } from "../options";
import { DialogFocus } from "../components/DialogFocus";
import { useSheetExit } from "../components/useSheetExit";
import { getGridList, saveGridList, toGridPerson } from "../features/profileSwipe/gridList";
import { HasPlaceChips } from "../features/place/hasPlace";
import { ExplicitTileMark } from "../features/explicit/ExplicitVeil";
import { ExplicitNotice } from "../features/explicit/ExplicitNotice";
import { useTabTransition } from "../features/navigation/pageTransition";
import { photoAppear } from "../components/photoAppear";
import { Skeleton, SkeletonGrid } from "../components/Skeleton";
import { useArrival } from "../components/useArrival";
import { isActive, ParaYaMark } from "../features/paraYa/ParaYaMark";
import { AiChip } from "../features/photos/AiChip";
import { DistanceSlider, type DistanceAvailability } from "../features/distance/DistanceSlider";

import { EMPTY, loadFilters, saveFilters, type Filters } from "../features/nearby/filters";
import { dropFromSavedGrid, forgetSavedGrid, loadSavedGrid, saveGrid } from "../features/nearby/savedGrid";
import { gridPlace, saveGridPlace, type GridPlace } from "../features/nearby/gridPlace";

export { EMPTY, type Filters };

export function toQuery(f: Filters) {
  const q = new URLSearchParams();
  for (const k of ["ageMin", "ageMax", "heightMin", "heightMax", "weightMin", "weightMax"] as const) {
    if (f[k] != null) q.set(k, String(f[k]));
  }
  for (const k of ["bodyType", "position", "tribes", "lookingFor", "kinks", "relationship", "hasPlace", "zodiacSign"] as const) {
    if (f[k].length) q.set(k, f[k].join(","));
  }
  if (f.online) q.set("online", "1");
  if (f.withPhoto) q.set("withPhoto", "1");
  if (f.favorites) q.set("favorites", "1");
  if (f.maxKm != null) q.set("maxKm", String(f.maxKm));
  return q.toString();
}

/** Las pestañas de Gente que muestran la grilla: Todos y Nuevos (cuentas de los últimos 7 días con foto). */
export type GridView = "todos" | "nuevos";

/** Lo que se pide al servidor: los filtros y, en Nuevos, la marca de la pestaña. */
function gridQuery(f: Filters, view: GridView) {
  const q = toQuery(f);
  if (view !== "nuevos") return q;
  return q ? `${q}&nuevos=1` : "nuevos=1";
}

export function countFilters(f: Filters) {
  let n = 0;
  if (f.ageMin != null || f.ageMax != null) n++;
  if (f.heightMin != null || f.heightMax != null) n++;
  if (f.weightMin != null || f.weightMax != null) n++;
  n += [f.bodyType, f.position, f.tribes, f.lookingFor, f.kinks, f.relationship, f.hasPlace, f.zodiacSign].filter((x) => x.length).length;
  if (f.online) n++;
  if (f.withPhoto) n++;
  if (f.favorites) n++;
  if (f.maxKm != null) n++;
  return n;
}

type Status = "loading" | "ready" | "error";
type LocState = "none" | "asking" | "denied" | "unsupported" | "ok";
const REFRESH_DISTANCE = 100;
type NearbyPage = { hasLocation: boolean; staleLocation?: boolean; people: NearbyPerson[]; nextOffset: number | null };
// Dónde quedó la grilla la última vez, para volver ahí al tocar Gente desde otra pestaña (es otra entrada del historial).
// Solo se usa con la grilla guardada: así no se piden más personas que antes.
let lastPosition: GridPlace | undefined;

// Lo último que mostró la grilla. Al volver a la pestaña aparece al instante, sin esqueleto ni la entrada completa,
// y se revalida por detrás: solo las personas nuevas entran animadas (como en las apps nativas).
type GridCache = { userId: string; query: string; people: NearbyPerson[]; nextOffset: number | null };
let gridCache: GridCache | null = null;
// Si la grilla que se ve tenía arriba el cartel para compartir la ubicación: al volver sigue ahí, y no se corre nada
let gridLoc: Exclude<LocState, "asking"> = "ok";
// Cuándo se pidió la grilla al servidor por última vez. Si volvés antes de este tiempo (de un perfil o de otra
// pestaña), no se vuelve a pedir: casi siempre sería la misma, y reacomodarla se ve como una recarga.
let gridFetchedAt = 0;
const FRESH_MS = 2 * 60_000;
/** Al bloquear a alguien, sale de la grilla que se muestra al volver, sin esperar a pedirla de nuevo. */
export function dropFromGrid(personId: string) {
  dropFromSavedGrid(personId);
  const people = gridCache?.people.filter((p) => p.id !== personId);
  gridCache = gridCache && people?.length ? { ...gridCache, people } : null;
  gridFetchedAt = 0;
}

/** Al cambiar la privacidad (tapar fotos, esconder la distancia) o borrar la ubicación, lo de antes ya no sirve. */
export function resetGrid() {
  forgetSavedGrid();
  gridCache = null;
  gridFetchedAt = 0;
}
// Fotos que ya estaban en la grilla guardada: se piden y se decodifican junto con la ficha, sin esperar a saber si
// están en pantalla (lazy) ni dibujarse un instante después (en iPhone, eso dejaba las fichas vacías al volver)
const CACHED_PHOTO = { loading: "eager", decoding: "sync" } as const;
// Las fotos de la grilla quedan decodificadas en memoria, así al volver se dibujan enseguida (en iPhone, si no,
// las vuelve a leer del disco y aparecen un instante después).
const keptPhotos = new Map<string, HTMLImageElement>();
function keepPhotos(people: NearbyPerson[]) {
  const urls = new Set(people.flatMap((p) => (p.photo ? [p.photo] : [])));
  for (const url of keptPhotos.keys()) if (!urls.has(url)) keptPhotos.delete(url);
  for (const url of urls) {
    if (keptPhotos.has(url)) continue;
    const img = new Image();
    img.src = url;
    img.decode().catch(() => {});
    keptPhotos.set(url, img);
  }
}

export function Nearby({ tabs, view = "todos" }: { tabs?: React.ReactNode; view?: GridView }) {
  const { me, reload } = useMe();
  const location = useLocation();
  const navigate = useNavigate();
  const { state } = location;
  const filtersEntry = typeof state?.filtersEntry === "string" ? state.filtersEntry : undefined;
  const showFilters = filtersEntry !== undefined;
  // La hoja tiene su propia entrada del historial y comparte la posición de la grilla.
  const entry = filtersEntry ?? location.key;
  const userId = me?.user.id;
  const [filters, setFilters] = useState<Filters>(loadFilters);
  const hideExplicit = Boolean(me?.profile?.hideExplicit);
  const previousEntry = typeof state?.nearbyEntry === "string" ? state.nearbyEntry : entry;
  const [cached] = useState((): GridCache | null => {
    const query = gridQuery(filters, view);
    if (gridCache) return gridCache.userId === userId && gridCache.query === query ? gridCache : null;
    // Si hay que volver a un lugar (la app se recargó mientras se miraba un perfil), lo guardado no alcanza: se espera
    if ((gridPlace(entry) ?? gridPlace(previousEntry))?.top) return null;
    // Recién se abre la app: lo último que se vio, guardado en el dispositivo, mientras llega la grilla de ahora
    const people = userId && view === "todos" ? loadSavedGrid({ userId, query, hideExplicit }) : null;
    return userId && people ? { userId, query, people, nextOffset: null } : null;
  });
  const [people, setPeople] = useState<NearbyPerson[]>(() => cached?.people ?? []);
  // Las fotos de lo que ya estaba guardado se muestran directo, sin ocultarse hasta cargar ni fundido
  const [cachedIds] = useState(() => new Set(cached?.people.map((p) => p.id)));
  // Con qué filtros se pidió la grilla que se ve: si cambian, la grilla nueva entra entera
  const [peopleQuery, setPeopleQuery] = useState<string | undefined>(cached?.query);
  // Sube cada vez que se tira para actualizar: la grilla renovada vuelve a entrar entera
  const [refreshes, setRefreshes] = useState(0);
  const [nextOffset, setNextOffset] = useState<number | null>(cached?.nextOffset ?? null);
  const [status, setStatus] = useState<Status>(cached ? "ready" : "loading");
  const [loc, setLoc] = useState<LocState>(() => {
    if (!cached) return "ok";
    return cached === gridCache ? gridLoc : me?.profile?.hasLocation ? "ok" : "none";
  });
  useEffect(() => { gridLoc = loc === "asking" ? "none" : loc; }, [loc]);
  useScreenTiming("gente", status !== "loading");
  const [updating, setUpdating] = useState<"idle" | "busy" | "done">("idle");
  const [refreshDistance, setRefreshDistance] = useState(0);
  const [refreshError, setRefreshError] = useState(false);
  // Mi ubicación no se actualiza hace rato y la app no la puede actualizar sola (issue #507)
  const [staleLocation, setStaleLocation] = useState(false);
  const [moreError, setMoreError] = useState(false);
  const [pullDistance, setPullDistance] = useState(0);
  const enter = useTabTransition();
  const pageRef = useRef<HTMLDivElement>(null);
  const requestRef = useRef<AbortController | null>(null);
  const pull = useRef<{ x: number; y: number; distance: number } | null>(null);
  // Al volver de un perfil, la grilla vuelve a la misma posición (y carga las páginas que hagan falta)
  const [returnPosition] = useState(() => {
    const saved = gridPlace(entry) ?? gridPlace(previousEntry) ?? (cached ? lastPosition : undefined);
    if (!saved || saved.userId !== userId || saved.query !== gridQuery(filters, view)) return undefined;
    // Si desde el perfil pasaste a personas de páginas que la grilla no había cargado, se cargan también.
    const list = getGridList(gridPlace(entry) ? entry : previousEntry, userId);
    const swiped = list && list.query === saved.query ? list.people.length : 0;
    return { ...saved, count: Math.max(saved.count, swiped) };
  });
  const pendingRestore = useRef(returnPosition);
  // Las fotos entran escalonadas en cada tanda ("Ver más", actualizar). Al volver de un perfil a la misma
  // posición, no: la grilla tiene que verse como estaba.
  const arrival = useArrival(status === "ready" ? people.map((p) => p.id) : null, {
    quietFirst: returnPosition != null, batch: `${peopleQuery}#${refreshes}`, columns: 3,
  });
  const visible = useRef<{ people: NearbyPerson[]; ready: boolean }>({ people: [], ready: false });
  const shownQuery = useRef(peopleQuery);
  shownQuery.current = peopleQuery;
  const filtersRef = useRef(filters);
  filtersRef.current = filters;
  const hideExplicitRef = useRef(hideExplicit);
  hideExplicitRef.current = hideExplicit;

  // El perfil usa esta lista para pasar al anterior o al siguiente, con el mismo orden y los mismos filtros.
  useLayoutEffect(() => {
    if (status !== "ready" || !userId) return;
    saveGridList(entry, { userId, query: gridQuery(filtersRef.current, view), people: people.map(toGridPerson), nextOffset });
    gridCache = { userId, query: gridQuery(filtersRef.current, view), people, nextOffset };
    keepPhotos(people);
  }, [entry, userId, people, nextOffset, status, view]);

  useLayoutEffect(() => {
    visible.current = { people, ready: status === "ready" };
    if (status === "ready" && pendingRestore.current && pageRef.current) {
      pageRef.current.scrollTop = pendingRestore.current.top;
      pendingRestore.current = undefined;
    }
  }, [people, status]);

  useLayoutEffect(() => {
    const page = pageRef.current;
    const save = () => {
      const { people, ready } = visible.current;
      if (page && userId && ready) {
        lastPosition = { userId, query: gridQuery(filtersRef.current, view), top: page.scrollTop, count: people.length };
        saveGridPlace(entry, lastPosition);
      }
    };
    // También si la app se recarga estando en la grilla
    window.addEventListener("pagehide", save);
    return () => {
      window.removeEventListener("pagehide", save);
      save();
    };
  }, [entry, userId, view]);

  const load = useCallback(async (f: Filters, offset = 0, releasedDistance = 0, restoreCount = 0) => {
    requestRef.current?.abort();
    const controller = new AbortController();
    requestRef.current = controller;
    const { signal } = controller;
    // Con qué privacidad se pidió: si cambia mientras llega, lo guardado no se va a usar (ver savedGrid.ts)
    const askedHiding = hideExplicitRef.current;
    const page = pageRef.current;
    const columns = page ? Number(getComputedStyle(page).getPropertyValue("--people-grid-columns")) || 1 : 1;
    const previous = offset ? visible.current.people : [];
    const target = Math.max(
      Math.floor((previous.length + NEARBY_PAGE_SIZE) / columns) * columns,
      Math.ceil(restoreCount / columns) * columns,
    );
    const loaded = [...previous];
    const seen = new Set(previous.map((p) => p.id));
    const query = new URLSearchParams(gridQuery(f, view));
    let cursor: number | null = offset;
    let hasLocation = false;
    let stale = false;
    setRefreshDistance(releasedDistance);
    setRefreshError(false);
    setMoreError(false);
    try {
      do {
        query.set("offset", String(cursor));
        query.set("limit", String(Math.min(target - loaded.length, NEARBY_PAGE_SIZE)));
        const result: NearbyPage = await api<NearbyPage>(`/nearby?${query}`, { signal });
        hasLocation = result.hasLocation;
        stale = Boolean(result.staleLocation);
        cursor = result.nextOffset;
        // El orden puede cambiar entre pedidos si alguien entra en línea.
        for (const person of result.people) {
          if (seen.has(person.id)) continue;
          seen.add(person.id);
          loaded.push(person);
        }
      } while (!signal.aborted && cursor !== null && loaded.length < target);
      if (signal.aborted) return;
      setLoc((prev) => (hasLocation ? "ok" : prev === "ok" ? "none" : prev));
      // Con permiso, la app la actualiza sola en unos segundos: el aviso sería solo un parpadeo
      if (!offset) {
        if (!stale) setStaleLocation(false);
        else void updatesAlone().then((alone) => { if (!signal.aborted) setStaleLocation(!alone); });
      }
      if (!offset) gridFetchedAt = Date.now();
      setPeople(loaded);
      setNextOffset(cursor);
      setPeopleQuery(gridQuery(f, view));
      // Solo la pestaña con la que abre la app, y solo lo que acaba de llegar del servidor
      if (!offset && view === "todos" && userId) saveGrid({ userId, query: gridQuery(f, view), hideExplicit: askedHiding }, loaded);
      if (releasedDistance > 0) setRefreshes((n) => n + 1);
      setStatus("ready");
    } catch {
      if (controller.signal.aborted) return;
      if (releasedDistance > 0) setRefreshError(true);
      // Sin señal, lo que ya se veía queda donde estaba
      else if (offset) setMoreError(true);
      else if (visible.current.ready && shownQuery.current === gridQuery(f, view)) {
        // Arriba de todo se avisa; más abajo no, porque el aviso correría la grilla
        if (!page?.scrollTop) setRefreshError(true);
      }
      // Recuperando el lugar después de una recarga: se muestra hasta donde llegó
      else if (loaded.length) {
        setLoc((prev) => (hasLocation ? "ok" : prev === "ok" ? "none" : prev));
        setPeople(loaded);
        setNextOffset(cursor);
        setPeopleQuery(gridQuery(f, view));
        setStatus("ready");
      } else setStatus("error");
    } finally {
      if (requestRef.current === controller) {
        requestRef.current = null;
        setRefreshDistance(0);
      }
    }
  }, [view, userId]);

  function retry() {
    setStatus("loading");
    void load(filtersRef.current);
  }
  useRetryOnReconnect(status === "error", retry);
  // Con la grilla de antes a la vista: se actualiza sin sacarla
  useRetryOnReconnect(status === "ready" && refreshError, () => void load(filtersRef.current, 0, 0, visible.current.people.length));

  const cancelPull = useCallback(() => {
    pull.current = null;
    setPullDistance(0);
  }, []);

  function startPull(event: TouchEvent<HTMLDivElement>) {
    if (requestRef.current || showFilters || event.currentTarget.scrollTop > 0 || event.touches.length !== 1) {
      cancelPull();
      return;
    }
    const { clientX, clientY } = event.touches[0];
    pull.current = { x: clientX, y: clientY, distance: 0 };
  }

  useEffect(() => {
    const page = pageRef.current;
    if (!page) return;

    const movePull = (event: globalThis.TouchEvent) => {
      const start = pull.current;
      if (!start) return;
      if (event.touches.length !== 1 || page.scrollTop > 0) {
        cancelPull();
        return;
      }
      const { clientX, clientY } = event.touches[0];
      const down = clientY - start.y;
      const sideways = Math.abs(clientX - start.x);
      if (down < -8 || (sideways > 12 && sideways > down)) {
        cancelPull();
        return;
      }
      // Evita que el navegador convierta en scroll el movimiento de vuelta del mismo arrastre.
      if ((start.distance > 0 || down > sideways) && event.cancelable) event.preventDefault();
      start.distance = Math.max(0, Math.min(down, REFRESH_DISTANCE));
      setPullDistance(start.distance);
    };

    page.addEventListener("touchmove", movePull, { passive: false });
    return () => page.removeEventListener("touchmove", movePull);
  }, [cancelPull]);

  function endPull() {
    const gesture = pull.current;
    cancelPull();
    if (gesture?.distance === REFRESH_DISTANCE && !requestRef.current) void load(filters, 0, gesture.distance);
  }

  /** Pide la ubicación al navegador y manda solo lat/lng; el servidor la redondea a ~500 m. */
  async function share() {
    setLoc("asking");
    const r = await shareLocation();
    if (r === "ok") {
      setLoc("ok");
      if (!me?.profile?.hasLocation) reload();
    } else {
      setLoc(r === "error" ? "none" : r);
    }
  }

  /** Botón de la barra: vuelve a tomar la ubicación ahora (por si te moviste). */
  async function update() {
    setUpdating("busy");
    const r = await shareLocation();
    if (r === "ok") {
      setStaleLocation(false);
      setUpdating("done");
      setTimeout(() => setUpdating("idle"), 2500);
    } else {
      setUpdating("idle");
      if (r !== "error") setLoc(r);
    }
  }

  useEffect(() => {
    // Si cambiaste de zona (o tocaste "Actualizar mi ubicación"), la grilla se reordena.
    // Si volvés de un perfil, carga tantas personas como había para poder volver a la misma posición.
    const onLocation = () => load(filtersRef.current, 0, 0, pendingRestore.current?.count ?? visible.current.people.length);
    // Con la grilla guardada y reciente (y con todas las personas que hacen falta para volver a la misma posición),
    // no se pide de nuevo. Una ubicación nueva o tirar para actualizar sí la renuevan.
    const fresh = cached && Date.now() - gridFetchedAt < FRESH_MS && (pendingRestore.current?.count ?? 0) <= cached.people.length;
    if (!fresh) onLocation();
    const onLocationSent = (event: Event) => {
      // Ya está al día, aunque sigas en la misma zona y no haga falta pedir la grilla de nuevo
      setStaleLocation(false);
      if ((event as LocationEvent).detail.reorders) void onLocation();
    };
    window.addEventListener(LOCATION_EVENT, onLocationSent);
    return () => {
      window.removeEventListener(LOCATION_EVENT, onLocationSent);
      const current = requestRef.current;
      requestRef.current = null;
      current?.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function applyFilters(f: Filters) {
    pendingRestore.current = undefined;
    if (pageRef.current) pageRef.current.scrollTop = 0;
    setFilters(f);
    saveFilters(f);
    load(f);
  }

  function closeFilters() {
    navigate(-1);
  }

  // La distancia máxima solo filtra si tenés ubicación y mostrás la tuya (si no, el servidor la ignora)
  const distance: DistanceAvailability = !me?.profile?.showDistance ? "hidden" : me.profile.hasLocation ? "ok" : "no-location";
  const active = countFilters(distance === "ok" ? filters : { ...filters, maxKm: undefined });
  const refreshing = refreshDistance > 0;
  const refreshHeight = refreshing ? refreshDistance : pullDistance;
  const pullProgress = pullDistance / REFRESH_DISTANCE;
  const readyToRefresh = pullDistance === REFRESH_DISTANCE;

  return (
    <div ref={pageRef} className="page nearby-page" onTouchStart={startPull} onTouchEnd={endPull} onTouchCancel={cancelPull}>
      <header className="topbar">
        <h1 className="topbar__title">Gente</h1>
        {status === "loading" && <Skeleton className="skeleton--btn-sm" />}
        {status === "ready" && (
          <div className="topbar__actions">
            <button className={`btn btn--small ${active ? "btn--primary" : ""}`} onClick={() => navigate(location, { state: { ...state, filtersEntry: entry } })}>
              <FilterIcon /> Filtros{active ? ` · ${active}` : ""}
            </button>
          </div>
        )}
      </header>

      {tabs}
      <div className={`page__body ${enter}`}>
      <HivDayNotice />
      <NochebuenaNotice />
      <NightCareNotice />
      <InstallBanner />
      {me?.profile && <ExplicitNotice hideExplicit={me.profile.hideExplicit} onChange={async () => {
        await reload();
        // La grilla se vuelve a pedir, con las mismas personas, ahora con las fotos explícitas tapadas
        void load(filters, 0, 0, people.length);
      }} />}

      <p className="sr-only" aria-live="polite">{updating === "done" ? "Ubicación actualizada" : ""}</p>

      {status === "ready" && loc !== "ok" && (
        <div className="notice locate-bar">
          <span className="locate-bar__icon"><PinIcon /></span>
          <div className="locate-bar__text">
            <p>Compartí tu ubicación para ver a qué distancia está cada persona.</p>
            <p className="muted small">Guardamos solo una zona de unos 500 m y la distancia se muestra en tramos.</p>
            {loc === "denied" && <p className="error">El navegador no nos dio permiso. Habilitalo en los ajustes del sitio.</p>}
            {loc === "unsupported" && <p className="error">Este navegador no permite compartir la ubicación.</p>}
          </div>
          {loc !== "unsupported" && (
            <button className="btn btn--small btn--primary" disabled={loc === "asking"} onClick={share}>
              {loc === "asking" ? "Buscando…" : "Compartir"}
            </button>
          )}
        </div>
      )}

      {status === "ready" && loc === "ok" && staleLocation && (
        <div className="notice locate-bar">
          <span className="locate-bar__icon"><PinIcon /></span>
          <div className="locate-bar__text">
            <p>Tu ubicación no se actualiza hace más de 12 horas.</p>
            <p className="muted small">Hasta que la actualices, nadie ve a qué distancia estás.</p>
          </div>
          <button className="btn btn--small btn--primary" disabled={updating === "busy"} onClick={update}>
            {updating === "busy" ? "Buscando…" : "Actualizar"}
          </button>
        </div>
      )}

      {status === "error" && <LoadError title="No se pudo cargar Gente" onRetry={retry} />}
      {refreshError && <p className="notice notice--error" role="alert">No pudimos actualizar la grilla. Probá de nuevo.</p>}

      <div
        className={`nearby-refresh${readyToRefresh || refreshing ? " nearby-refresh--ready" : ""}${pullDistance > 0 ? " nearby-refresh--pulling" : ""}`}
        aria-hidden="true"
        style={{ height: refreshHeight }}
      >
        <span
          className={refreshing ? "nearby-refresh__spin" : undefined}
          style={refreshing ? undefined : { transform: `rotate(${(pullProgress - 1) * 270}deg)` }}
        >
          {readyToRefresh ? <CheckIcon /> : <RefreshIcon />}
        </span>
      </div>
      <p className="sr-only" role="status">{refreshing ? "Actualizando…" : readyToRefresh ? "Soltá para actualizar" : ""}</p>

      {status === "loading" && <SkeletonGrid />}

      {status === "ready" && people.length === 0 && (
        <div className="empty">
          <p className="empty__title">{active ? "Nadie con esos filtros" : view === "nuevos" ? "Nadie nuevo esta semana" : "Todavía no hay nadie más"}</p>
          {active ? (
            <button className="btn btn--small" onClick={() => applyFilters(EMPTY)}>Sacar filtros</button>
          ) : view === "nuevos" ? (
            <p className="muted">Quien se suma aparece acá durante 7 días, cuando sube una foto a su perfil.</p>
          ) : (
            <p className="muted">Pasate por el chat general o los grupos mientras tanto.</p>
          )}
        </div>
      )}

      {status === "ready" && people.length > 0 && (
        <>
          <ul className="grid">
            {people.map((p) => (
              <li key={p.id} {...arrival(p.id)}>
                <Link to={`/perfil/${p.id}`} state={{ nearbyEntry: entry }} className={p.photo && p.blur ? "tile tile--blur" : "tile"} aria-label={`${p.name}${p.distance ? `, ${p.distance}` : ""}${p.online ? ", en línea" : ""}${isActive(p.paraYa) ? ", está para ya" : ""}${p.photo && p.blur ? ", foto tapada" : ""}`}>
                  {p.photo ? <img src={p.photo} alt="" {...(cachedIds.has(p.id) ? CACHED_PHOTO : { loading: "lazy" as const, ...photoAppear })} /> : <span className="tile__empty">{p.name.charAt(0).toUpperCase()}</span>}
                  {p.photo && p.blur && <ExplicitTileMark />}
                  {p.favorite && <span className="tile__fav" aria-label="Favorito"><StarIcon filled size={14} /></span>}
                  {p.photo && <AiChip origin={p.photoAi} compact />}
                  <span className="tile__info">
                    <span className="tile__name">
                      {p.online ? <i className="dot dot--on" /> : p.recent ? <i className="dot dot--recent" /> : null}
                      <UserName name={p.name} className="tile__name-text" />
                      <ParaYaMark value={p.paraYa} />
                    </span>
                    {p.distance && <span className="tile__dist">{p.distance}</span>}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          {nextOffset !== null && (
            <div className="center">
              {moreError && <p className="error" role="alert">No pudimos traer más gente. Probá de nuevo.</p>}
              <button className="btn btn--small" disabled={refreshing} onClick={() => {
                if (!requestRef.current) void load(filters, nextOffset);
              }}>Ver más</button>
            </div>
          )}
        </>
      )}
      </div>

      {showFilters && <FilterSheet
        ownBack
        initial={filters}
        distance={distance}
        location={loc === "ok" && me?.profile?.hasLocation ? { updating, onUpdate: update } : undefined}
        onClose={closeFilters}
        onApply={(f) => {
        applyFilters(f);
        closeFilters();
      }} />}
    </div>
  );
}

function RangeRow({ label, unit, min, max, onChange, lo, hi }: {
  label: string; unit?: string; min?: number; max?: number; lo: number; hi: number;
  onChange: (min?: number, max?: number) => void;
}) {
  const num = (s: string) => (s === "" ? undefined : Number(s));
  return (
    <fieldset className="field">
      <legend>{label}{unit ? ` (${unit})` : ""}</legend>
      <div className="range">
        <input className="input" type="number" inputMode="numeric" min={lo} max={hi} placeholder={`${lo}`} value={min ?? ""} onChange={(e) => onChange(num(e.target.value), max)} aria-label={`${label} mínimo`} />
        <span className="muted">a</span>
        <input className="input" type="number" inputMode="numeric" min={lo} max={hi} placeholder={`${hi}`} value={max ?? ""} onChange={(e) => onChange(min, num(e.target.value))} aria-label={`${label} máximo`} />
      </div>
    </fieldset>
  );
}

function Chips<T extends string>({ label, options, value, onChange, getLabel = (option) => option }: {
  label: string; options: readonly T[]; value: T[]; onChange: (value: T[]) => void; getLabel?: (option: T) => string;
}) {
  return (
    <fieldset className="field">
      <legend>{label}</legend>
      <div className="chips">
        {options.map((o) => {
          const on = value.includes(o);
          return (
            <button type="button" key={o} className={`chip ${on ? "chip--on" : ""}`} aria-pressed={on} onClick={() => onChange(on ? value.filter((x) => x !== o) : [...value, o])}>
              {getLabel(o)}
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}

/** `distance`: muestra la barrita de distancia máxima (solo en Gente; Mensajes no la usa). */
/**
 * Arriba de los filtros, la ubicación: antes era un botón suelto en la barra, que cambiaba en cada pestaña. Ahora la
 * barra de Gente tiene siempre Filtros (discusión #517).
 */
type LocationControl = { updating: "idle" | "busy" | "done"; onUpdate: () => void };

export function FilterSheet({ initial, onApply, onClose, distance, location, ownBack }: {
  initial: Filters; onApply: (f: Filters) => void; onClose: () => void; distance?: DistanceAvailability; location?: LocationControl;
  /** En Gente, los filtros abiertos ya son un paso del historial. */
  ownBack?: boolean;
}) {
  const [f, setF] = useState<Filters>(initial);
  const set = <K extends keyof Filters>(k: K, v: Filters[K]) => setF({ ...f, [k]: v });
  const { close, backdrop } = useSheetExit(onClose);

  return (
    <div className="sheet-backdrop" {...backdrop}>
      <div className="sheet sheet--tall" role="dialog" aria-modal aria-labelledby="filters-title" onClick={(e) => e.stopPropagation()}>
        <DialogFocus onClose={close} ownBack={ownBack} />
        <div className="sheet__head">
          <h2 id="filters-title">Filtros</h2>
          <button className="linkbtn" onClick={() => setF(EMPTY)}>Limpiar</button>
        </div>
        <div className="sheet__body form">
          {location && (
            <div className="filters-location">
              <span className="filters-location__icon"><PinIcon /></span>
              <p className="filters-location__text small">
                <b>Tu ubicación</b>
                <span className="muted">Se actualiza sola mientras usás la app.</span>
              </p>
              <button
                type="button"
                className="btn btn--small"
                disabled={location.updating === "busy"}
                onClick={location.onUpdate}
                aria-label={location.updating === "idle" ? "Actualizar mi ubicación" : undefined}
              >
                {location.updating === "busy" ? "Buscando…" : location.updating === "done" ? <><CheckIcon /> Actualizada</> : "Actualizar"}
              </button>
            </div>
          )}
          {distance && <DistanceSlider value={f.maxKm} availability={distance} onChange={(km) => set("maxKm", km)} />}
          <label className="check">
            <input type="checkbox" checked={f.online} onChange={(e) => set("online", e.target.checked)} />
            <span>Solo en línea ahora</span>
          </label>
          <label className="check">
            <input type="checkbox" checked={f.favorites} onChange={(e) => set("favorites", e.target.checked)} />
            <span>Solo mis favoritos</span>
          </label>
          <label className="check">
            <input type="checkbox" checked={f.withPhoto} onChange={(e) => set("withPhoto", e.target.checked)} />
            <span>Solo con foto</span>
          </label>
          <RangeRow label="Edad" lo={18} hi={99} min={f.ageMin} max={f.ageMax} onChange={(a, b) => setF({ ...f, ageMin: a, ageMax: b })} />
          <RangeRow label="Altura" unit="cm" lo={120} hi={230} min={f.heightMin} max={f.heightMax} onChange={(a, b) => setF({ ...f, heightMin: a, heightMax: b })} />
          <RangeRow label="Peso" unit="kg" lo={35} hi={250} min={f.weightMin} max={f.weightMax} onChange={(a, b) => setF({ ...f, weightMin: a, weightMax: b })} />
          <Chips label="Contextura" options={BODY_TYPES} value={f.bodyType} onChange={(v) => set("bodyType", v)} />
          <Chips label="Rol" options={POSITIONS} value={f.position} onChange={(v) => set("position", v)} />
          <Chips label="Tribus" options={TRIBES} value={f.tribes} onChange={(v) => set("tribes", v)} />
          <Chips label="Busca" options={LOOKING_FOR} value={f.lookingFor} onChange={(v) => set("lookingFor", v)} />
          <Chips label="Morbos" options={KINKS} value={f.kinks} onChange={(v) => set("kinks", v)} />
          <Chips label="Relación" options={RELATIONSHIP} value={f.relationship} onChange={(v) => set("relationship", v)} />
          <HasPlaceChips value={f.hasPlace} onChange={(v) => set("hasPlace", v)} />
          <Chips label="Signo" options={ZODIAC_SIGNS} getLabel={zodiacLabel} value={f.zodiacSign} onChange={(v) => set("zodiacSign", v)} />
          <p className="muted small">Los filtros de altura, peso y demás dejan afuera a quien no completó ese dato.</p>
        </div>
        <div className="row sheet__foot">
          <button className="btn" onClick={() => close()}>Cancelar</button>
          <button className="btn btn--primary" onClick={() => close(() => onApply(f))}>Aplicar</button>
        </div>
      </div>
    </div>
  );
}
