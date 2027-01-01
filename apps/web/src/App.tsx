import { seesDevs } from "./staff";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type MouseEvent } from "react";
import { Navigate, NavLink, Outlet, Route, Routes, useLocation, useParams } from "react-router";
import { api, ApiError, closeSocket, getSocket, type Me } from "./api";
import { Login } from "./pages/Login";
import { NotifyBanner } from "./components/NotifyBanner";
import { UpdateBanner } from "./components/UpdateBanner";
import { TermsBanner } from "./components/TermsBanner";
import { useHidePrivateMediaWhenAway } from "./features/photos/Watermark";
import { Logo } from "./components/Logo";
import { TAB_PATHS, useTabSwipe } from "./features/navigation/useTabSwipe";
import { unreadGroups } from "./features/groups/useLiveGroups";
import { useForgetPageIntent } from "./features/navigation/pageTransition";
import { renewPushAfterGoogle } from "./push";
import { TabDataProvider, useTabData } from "./features/navigation/tabData";
import { APP_TITLE } from "./staging";
import { preloadReactions } from "./reactions";
import { useChatViewport } from "./features/messages/useChatViewport";
import { Groups } from "./pages/Groups";
import { authPath, destinationFromPath, destinationFromSearch } from "./features/share/sharedDestination";
import { devAuthPath, devPathFromSearch, isDevPath } from "./features/suggestions/devLink";
import { Inbox } from "./pages/Inbox";
import { MyProfileOverview } from "./pages/MyProfileOverview";
import { ChatIcon, GridIcon, GroupIcon, ShieldIcon, StoriesIcon, UserIcon } from "./components/Icons";
import { Wordmark } from "./components/Wordmark";
import { SplitView, ThreadWithAside } from "./features/desktop/SplitView";
import { useDesktop } from "./features/desktop/useDesktop";
import { Nearby, type GridView } from "./pages/Nearby";
import { Favorites, Views } from "./pages/People";
import { PeopleTabs } from "./features/people/PeopleTabs";
import { useUnseenToques } from "./features/toques/useUnseenToques";
import { forgetSavedGrid } from "./features/nearby/savedGrid";
import { loadSavedMe, saveMe } from "./features/startup/savedMe";
import { WaitForMe } from "./features/startup/WaitForMe";
import { useLocationSync } from "./location";
import { lazyPage } from "./components/lazyPage";

// Pantallas que bajan aparte: no hacen falta para entrar ni para Gente, Grupos, Mensajes y Yo.
// El archivo que se baja al abrir tiene un tope (ver scripts/check-size.mjs).
const GroupChat = lazyPage(() => import("./pages/GroupChat").then((m) => m.GroupChat));
const Conversation = lazyPage(() => import("./pages/Conversation").then((m) => m.Conversation));
const ProfilePage = lazyPage(() => import("./pages/Profile").then((m) => m.ProfilePage));
const ParaYa = lazyPage(() => import("./pages/ParaYa").then((m) => m.ParaYa));
const GroupMentionProfile = lazyPage(() => import("./features/groups/GroupMentionProfile").then((m) => m.GroupMentionProfile));
const Suspended = lazyPage(() => import("./pages/Suspended").then((m) => m.Suspended));
const VerifyEmail = lazyPage(() => import("./pages/VerifyEmail").then((m) => m.VerifyEmail));
const Admin = lazyPage(() => import("./pages/Admin").then((m) => m.Admin));
const Metrics = lazyPage(() => import("./pages/Metrics").then((m) => m.Metrics));
const Legal = lazyPage(() => import("./pages/Legal").then((m) => m.Legal));
const Onboarding = lazyPage(() => import("./pages/Onboarding").then((m) => m.Onboarding));
const WelcomeSteps = lazyPage(() => import("./features/welcome/WelcomeSteps").then((m) => m.WelcomeSteps));
const ForgotPassword = lazyPage(() => import("./pages/Password").then((m) => m.ForgotPassword));
const ResetPassword = lazyPage(() => import("./pages/Password").then((m) => m.ResetPassword));
const Stories = lazyPage(() => import("./pages/Stories").then((m) => m.Stories));
const StoryCamera = lazyPage(() => import("./pages/StoryCamera").then((m) => m.StoryCamera));
const GroupInfo = lazyPage(() => import("./pages/GroupInfo").then((m) => m.GroupInfo));
const GroupEdit = lazyPage(() => import("./pages/GroupEdit").then((m) => m.GroupEdit));
const GroupInvitations = lazyPage(() => import("./pages/GroupInvitations").then((m) => m.GroupInvitations));
const GroupRequests = lazyPage(() => import("./pages/GroupRequests").then((m) => m.GroupRequests));
const EditProfile = lazyPage(() => import("./pages/MyProfile").then((m) => m.EditProfile));
const Settings = lazyPage(() => import("./pages/Settings").then((m) => m.Settings));
const BlockedPeople = lazyPage(() => import("./pages/BlockedPeople").then((m) => m.BlockedPeople));
const SuggestionBox = lazyPage(() => import("./pages/SuggestionBox").then((m) => m.SuggestionBox));
const DevSuggestions = lazyPage(() => import("./pages/DevSuggestions").then((m) => m.DevSuggestions));
const DevAuthorize = lazyPage(() => import("./pages/DevAuthorize").then((m) => m.DevAuthorize));
const DevSuggestionPage = lazyPage(() => import("./pages/DevSuggestions").then((m) => m.DevSuggestionPage));
const MyReports = lazyPage(() => import("./pages/MyReports").then((m) => m.MyReports));
const MyReport = lazyPage(() => import("./pages/MyReports").then((m) => m.MyReport));

/** Las de todos los días se bajan un rato después de entrar, así al tocarlas abren al instante. */
const EVERYDAY = [Stories, StoryCamera, GroupInfo, EditProfile, Settings, GroupRequests, GroupInvitations, GroupEdit];
const PRELOAD_AFTER_MS = 4000;
/** Lo primero que se suele tocar: baja apenas se dibujó la pantalla de entrada. */
const FIRST_TAPS = [ProfilePage, Conversation, GroupChat, ParaYa];
const PRELOAD_FIRST_TAPS_MS = 300;

// Si se entra directo a un chat o a un perfil (un aviso, un link), su pantalla baja a la vez que se pide la cuenta
if (/^\/grupos\/[^/]+/.test(window.location.pathname)) GroupChat.preload();
else if (/^\/mensajes\/[^/]+/.test(window.location.pathname)) Conversation.preload();
else if (window.location.pathname.startsWith("/perfil/")) ProfilePage.preload();

type MeState = { me: Me | null; loading: boolean; reload: () => Promise<void> };
const MeContext = createContext<MeState>({ me: null, loading: true, reload: async () => {} });
export const useMe = () => useContext(MeContext);

export function App() {
  // Al abrir, la cuenta de la última vez, hasta que el servidor confirme la de ahora (ver savedMe.ts)
  const [me, setMe] = useState<Me | null>(loadSavedMe);
  const [loading, setLoading] = useState(!me);
  const [provisional, setProvisional] = useState(!!me);
  const provisionalRef = useRef(provisional);
  const [unreachable, setUnreachable] = useState(false);

  const reload = useCallback(async () => {
    try {
      const fresh = await api<Me>("/me");
      saveMe(fresh);
      provisionalRef.current = false;
      setMe(fresh);
      setProvisional(false);
      setUnreachable(false);
      renewPushAfterGoogle().catch(() => {});
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) {
        provisionalRef.current = false;
        setMe(null);
        setProvisional(false);
        closeSocket();
        forgetSavedGrid();
      } else {
        setUnreachable(true);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  // Si no se pudo confirmar la cuenta (sin señal, por ejemplo), se vuelve a probar, cada vez más espaciado
  useEffect(() => {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const confirm = async (wait: number) => {
      await reload();
      if (stopped || !provisionalRef.current) return;
      timer = setTimeout(() => void confirm(Math.min(wait * 2, 60_000)), wait * (0.75 + Math.random() / 2));
    };
    void confirm(4_000);
    return () => { stopped = true; clearTimeout(timer); };
  }, [reload]);

  // Las fotos privadas se esconden cuando la app pierde el foco (ver features/photos/Watermark.tsx)
  useHidePrivateMediaWhenAway();

  if (loading) return <div className="splash"><Logo className="splash__logo" /></div>;

  return (
    <MeContext.Provider value={{ me, loading, reload }}>
      <WaitForMe waiting={provisional} unreachable={unreachable} onRetry={reload}><Routes>
        <Route path="/entrar" element={<LoginRoute />} />
        <Route path="/recuperar" element={<ForgotPassword />} />
        <Route path="/nueva-clave" element={<ResetPassword />} />
        {/* Públicas: se leen con o sin cuenta (y también si la cuenta está suspendida) */}
        <Route path="/terminos" element={<Legal doc="terminos" />} />
        <Route path="/privacidad" element={<Legal doc="privacidad" />} />
        <Route path="/bienvenida" element={<RequireAuth><Onboarding /></RequireAuth>} />
        {/* Apenas se crea el perfil: foto, ubicación y grupos. Todo se puede saltear */}
        <Route path="/empezar" element={<RequireAuth needProfile><WelcomeSteps /></RequireAuth>} />
        <Route element={<RequireAuth needProfile><Shell /></RequireAuth>}>
          <Route path="/" element={<Navigate to="/cerca" replace />} />
          <Route path="/cerca" element={<PeopleView />} />
          <Route path="/cerca/nuevos" element={<PeopleView view="nuevos" />} />
          <Route path="/cerca/para-ya" element={<PeopleView view="para-ya" />} />
          {/* Toques vive en Mensajes (discusión #517): las direcciones viejas siguen llevando ahí */}
          <Route path="/cerca/toques" element={<Navigate to="/toques" replace />} />
          {/* En compu, la lista queda a la izquierda y lo abierto a la derecha (ver features/desktop/SplitView.tsx) */}
          <Route path="/grupos" element={<SplitView list={<Groups />} empty={GROUPS_EMPTY} />}>
            <Route path=":id" element={<GroupRoute />}>
              <Route path="info" element={<GroupInfo />} />
              <Route path="editar" element={<GroupEdit />} />
              <Route path="invitaciones" element={<GroupInvitations />} />
              <Route path="solicitudes" element={<GroupRequests />} />
            </Route>
          </Route>
          <Route path="/historias" element={<Stories />} />
          <Route path="/historias/nueva" element={<StoryCamera />} />
          <Route path="/mensajes" element={<SplitView list={<Inbox />} empty={MESSAGES_EMPTY} />}>
            <Route path=":id" element={<ConversationRoute />} />
          </Route>
          <Route path="/grupos/:id/menciones/:mid/:start" element={<GroupMentionProfile />} />
          <Route path="/perfil/:id" element={<ProfilePage />} />
          <Route path="/yo" element={<MyProfileOverview />} />
          <Route path="/yo/reportes" element={<MyReports />} />
          <Route path="/yo/reportes/:id" element={<MyReport />} />
          <Route path="/yo/editar" element={<EditProfile />} />
          <Route path="/yo/configuracion" element={<Settings />} />
          <Route path="/yo/configuracion/bloqueadas" element={<BlockedPeople />} />
          <Route path="/yo/sugerencias" element={<SuggestionBox />} />
          <Route path="/visitas" element={<Views />} />
          <Route path="/favoritos" element={<Favorites />} />
          <Route path="/toques" element={<SplitView list={<Inbox view="toques" />} empty={MESSAGES_EMPTY} />} />
          <Route element={<RequirePermission allows={(me) => me.user.isAdmin} />}>
            <Route path="/admin" element={<Admin />} />
          </Route>
          <Route element={<RequirePermission allows={(me) => me.user.access.includes("metrics")} />}>
            <Route path="/yo/numeros" element={<Metrics />} />
          </Route>
          <Route element={<RequirePermission allows={(me) => seesDevs(me.user.access)} />}>
            <Route path="/devs" element={<DevSuggestions />} />
            <Route path="/devs/autorizar/:hash" element={<DevAuthorize />} />
            <Route path="/devs/:id" element={<DevSuggestionPage />} />
          </Route>
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes></WaitForMe>
      <UpdateBanner />
      <PageIntentReset />
    </MeContext.Provider>
  );
}

// Aparte, para que cambiar de pantalla no vuelva a dibujar toda la app (ver pageTransition.ts)
function PageIntentReset() {
  useForgetPageIntent();
  return null;
}

function LoginRoute() {
  const { me } = useMe();
  const { search } = useLocation();
  const destination = devPathFromSearch(search) ?? destinationFromSearch(search) ?? "/";
  return me ? <Navigate to={destination} replace /> : <Login callbackURL={destination} />;
}

function RequireAuth({ children, needProfile }: { children: React.ReactNode; needProfile?: boolean }) {
  const { me, reload } = useMe();
  const loc = useLocation();
  const onboarding = loc.pathname === "/bienvenida";
  const destination = onboarding ? destinationFromSearch(loc.search) : destinationFromPath(loc.pathname);
  if (!me) return <Navigate to={isDevPath(loc.pathname) ? devAuthPath(loc.pathname) : authPath("/entrar", destination)} replace state={{ from: loc.pathname }} />;
  if (!me.user.listed) {
    return <VerifyEmail key={me.user.id} email={me.user.email} callbackURL={destination ?? "/"} reload={reload} />;
  }
  if (me.profile?.suspendedAt) return <Suspended me={me} onReload={reload} />;
  if (needProfile && !me.profile) return <Navigate to={authPath("/bienvenida", destination)} replace />;
  if (onboarding && me.profile) return <Navigate to={destination ?? "/empezar"} replace />;
  return <>{children}</>;
}

function RequirePermission({ allows }: { allows: (me: Me) => boolean }) {
  const { me } = useMe();
  if (!me || !allows(me)) return <Navigate to="/" replace />;
  return <Outlet />;
}

const MESSAGES_EMPTY = { title: "Elegí una charla", text: "Se abre acá, al lado de la lista, y podés pasar de una a otra sin volver." };
const GROUPS_EMPTY = { title: "Elegí un grupo", text: "El chat se abre acá. Los detalles del grupo, a la derecha del chat." };

// Cada charla y cada grupo arrancan de cero: en compu se pasa de uno a otro sin salir de la pantalla
function ConversationRoute() {
  const { id } = useParams();
  return <Conversation key={id} />;
}

function GroupRoute() {
  const { id } = useParams();
  return <ThreadWithAside key={id} thread={<GroupChat />} />;
}

const UnseenToquesContext = createContext(0);
/** Cuántas personas te mandaron un toque que todavía no viste (ver useUnseenToques). */
export const useUnseenToquesCount = () => useContext(UnseenToquesContext);

/** Gente: las pestañas Todos, Nuevos y Para ya. */
function PeopleView({ view = "todos" }: { view?: GridView | "para-ya" }) {
  const tabs = <PeopleTabs />;
  if (view === "para-ya") return <ParaYa tabs={tabs} />;
  // Con key, cada pestaña de la grilla arranca de cero (su propia consulta, posición y caché)
  return <Nearby key={view} view={view} tabs={tabs} />;
}

type Toast = { id: number; text: string; to?: string };

function Shell() {
  const { me, reload } = useMe();
  return <TabDataProvider key={me?.user.id} userId={me?.user.id ?? ""} onUnauthorized={reload}><ShellContent /></TabDataProvider>;
}

function ShellContent() {
  const { start, groups, invites, conversations } = useTabData();
  const { me } = useMe();
  const unread = conversations?.reduce((n, c) => n + c.unread, 0) ?? 0;
  const pending = (groups?.reduce((n, g) => n + g.pendingCount, 0) ?? 0) + (invites?.length ?? 0);
  // Como en los chats: cuántos grupos tienen algo nuevo, no cuántos mensajes. El general no cuenta.
  // Si apagaste los avisos de grupos (Configuración), tampoco aparece el número: es otra forma de avisar.
  const groupsUnread = me?.profile?.notifyPrefs?.grupos === false ? 0 : unreadGroups(groups);
  const [toast, setToast] = useState<Toast | null>(null);
  const loc = useLocation();
  const { main, enabled: canSwipeTabs, ...swipeHandlers } = useTabSwipe();
  const toques = useUnseenToques(!!me?.profile, start);

  // Si compartiste tu ubicación, se mantiene al día mientras usás la app (por si te moviste o te fuiste de viaje)
  useLocationSync(!!me?.profile?.hasLocation);

  useEffect(preloadReactions, []);

  useEffect(() => {
    const first = setTimeout(() => FIRST_TAPS.forEach((page) => page.preload()), PRELOAD_FIRST_TAPS_MS);
    const timer = setTimeout(() => EVERYDAY.forEach((page) => page.preload()), PRELOAD_AFTER_MS);
    return () => {
      clearTimeout(first);
      clearTimeout(timer);
    };
  }, []);

  // Avisos en vivo de grupos. Los contadores y las listas comparten los mismos pedidos.
  useEffect(() => {
    const s = getSocket();
    const show = (text: string, to?: string) => setToast({ id: Date.now(), text, to });
    const accepted = (p: { groupId: string; name: string }) => show(`Te aceptaron en ${p.name}`, `/grupos/${p.groupId}`);
    const rejected = (p: { name: string }) => show(`No te aceptaron en ${p.name}`);
    const removed = (p: { name: string }) => show(`Te sacaron de ${p.name}`);
    const invited = (p: { name?: string }) => {
      if (p.name) show(`Te invitaron a ${p.name}`, "/grupos");
    };
    s.on("group:accepted", accepted);
    s.on("group:rejected", rejected);
    s.on("group:removed", removed);
    s.on("group:invite", invited);
    return () => {
      s.off("group:accepted", accepted);
      s.off("group:rejected", rejected);
      s.off("group:removed", removed);
      s.off("group:invite", invited);
    };
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 6000);
    return () => clearTimeout(t);
  }, [toast]);

  // Contador en la pestaña del navegador y en el ícono de la app instalada
  useEffect(() => {
    const n = unread + groupsUnread + pending;
    document.title = n ? `(${n}) ${APP_TITLE}` : APP_TITLE;
    const nav = navigator as Navigator & { setAppBadge?: (n?: number) => Promise<void>; clearAppBadge?: () => Promise<void> };
    if (n) nav.setAppBadge?.(n).catch(() => {});
    else nav.clearAppBadge?.().catch(() => {});
  }, [unread, groupsUnread, pending]);

  // En una conversación abierta, la barra de abajo se esconde para dejar lugar al teclado.
  // En compu no: la barra va al costado y el chat comparte la pantalla con la lista.
  const desktop = useDesktop();
  const inThread = !desktop && (/^\/mensajes\/.+/.test(loc.pathname) || /^\/grupos\/[^/]+\/?$/.test(loc.pathname));
  // En compu también hay un chat a la vista: el cartel para activar los avisos quedaba encima del botón de las fotos
  const besideThread = desktop && /^\/(?:mensajes|grupos)\/.+/.test(loc.pathname);
  const inCamera = loc.pathname === "/historias/nueva";
  // En Historias el celu usa su propia barra de arriba (cámara + y personas); la de pestañas de abajo no se muestra.
  const inStoriesRoute = /^\/historias\/?$/.test(loc.pathname);
  const inStoriesFeed = !desktop && inStoriesRoute;
  const chatShell = useChatViewport(inThread);
  // Tocar Gente estando en Gente sube al principio, como en las apps nativas
  function onNearbyTab(event: MouseEvent) {
    if (loc.pathname !== TAB_PATHS[0] || event.metaKey || event.ctrlKey || event.shiftKey) return;
    event.preventDefault();
    const smooth = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    document.querySelector(".nearby-page")?.scrollTo({ top: 0, behavior: smooth ? "smooth" : "auto" });
  }
  const inMyProfile = /^\/yo(?:\/|$)/.test(loc.pathname);
  const inProfile = loc.pathname.startsWith("/perfil/");
  const nearbyEntry = inProfile ? loc.state?.nearbyEntry : undefined;

  // Al tocar una pestaña, su ícono rebota (cada toque lo vuelve a montar con otra key); los contadores hacen "pop" al cambiar
  const groupsLabel = groupsUnread > 99 ? "99+" : String(groupsUnread);
  const unreadLabel = unread > 99 ? "99+" : String(unread);

  return (
    <div ref={chatShell} className={`shell${inThread ? " shell--thread" : ""}${canSwipeTabs ? " shell--swipe" : ""}`}>
      <main className="shell__main" ref={main} {...swipeHandlers}>
        <UnseenToquesContext.Provider value={toques}><Outlet /></UnseenToquesContext.Provider>
      </main>
      {!inThread && !inCamera && !inStoriesRoute && <TermsBanner />}
      {/* En un perfil taparía "Mandar mensaje" */}
      {!inThread && !besideThread && !inMyProfile && !inProfile && !inCamera && !inStoriesRoute && <NotifyBanner />}
      {toast && (
        <div className="toast" role="status" key={toast.id}>
          {toast.to ? <NavLink to={toast.to} onClick={() => setToast(null)}>{toast.text} →</NavLink> : <span>{toast.text}</span>}
        </div>
      )}
      {!inThread && !inStoriesFeed && (
        <nav className="tabbar" aria-label="Secciones">
          {desktop && <div className="tabbar__brand"><Logo className="tabbar__logo" /><Wordmark /></div>}
          <NavLink to={TAB_PATHS[0]} state={nearbyEntry ? { nearbyEntry } : undefined} className="tabbar__item" onClick={onNearbyTab}>
            <GridIcon /> <span>Gente</span>
          </NavLink>
          <NavLink to={TAB_PATHS[1]} className="tabbar__item">
            <GroupIcon /> <span>Grupos</span>
            {groupsUnread > 0
              ? <b className="badge" key={groupsLabel} aria-label={groupsUnread === 1 ? "1 grupo con mensajes nuevos" : `${groupsLabel} grupos con mensajes nuevos`}>{groupsLabel}</b>
              : pending > 0 && <b className="badge badge--dot" aria-label="Solicitudes pendientes" />}
          </NavLink>
          <NavLink to={TAB_PATHS[2]} className="tabbar__item">
            <StoriesIcon /> <span>Historias</span>
          </NavLink>
          <NavLink to={TAB_PATHS[3]} className={({ isActive }) => `tabbar__item${isActive || loc.pathname === "/toques" ? " active" : ""}`}>
            <ChatIcon /> <span>Mensajes</span>
            {/* El número es solo de mensajes; los toques nuevos, con un punto (el número está en la solapa Toques) */}
            {unread > 0
              ? <b className="badge" key={unreadLabel}>{unreadLabel}</b>
              : toques > 0 && <b className="badge badge--dot" aria-label={toques === 1 ? "1 toque nuevo" : `${toques > 99 ? "99+" : toques} toques nuevos`} />}
          </NavLink>
          <NavLink to={TAB_PATHS[4]} className="tabbar__item">
            <UserIcon /> <span>Yo</span>
          </NavLink>
          {/* En el celular, Moderación se abre desde Yo; en compu está a mano en la barra */}
          {desktop && me?.user.isAdmin && (
            <NavLink to="/admin" className="tabbar__item tabbar__item--end">
              <ShieldIcon /> <span>Moderación</span>
            </NavLink>
          )}
        </nav>
      )}
    </div>
  );
}
