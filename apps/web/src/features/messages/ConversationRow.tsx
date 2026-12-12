import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { NavLink } from "react-router";
import type { ConversationSummary } from "../../api";
import { BellIcon, BellOffIcon, BlockIcon, CheckIcon, FlagIcon, TrashIcon } from "../../components/Icons";
import type { ConversationAction } from "./ConversationActions";
import { motionMs } from "../../motion";
import { ConversationMenu } from "./ConversationMenu";


const MOVE_TOLERANCE = 10;
/** Ancho de cada botón que aparece al deslizar. */
const BUTTON_W = 72;
/** A cada lado van dos botones. */
const OPEN = BUTTON_W * 2;
/** Fracción del ancho de la fila desde la que, al soltar a la izquierda, se vacía sin tocar el botón. */
const FULL = 0.6;
/** Desde los bordes de la pantalla son los gestos de volver del sistema: ahí no se arranca. */
const EDGE = 24;

/** Qué lado quedó a la vista: "end" (deslizó a la izquierda: Silenciar y Vaciar) o "start" (a la derecha: Bloquear y Reportar). */
export type RowSide = "start" | "end";

type Gesture = {
  pointerId: number;
  x: number;
  y: number;
  touch: boolean;
  timer: number;
  /** Ya se decidió que es un deslizamiento (y no desplazar la lista ni mantener apretado). */
  swiping: boolean;
  /** Dónde estaba la fila al empezar: cerrada (0) o abierta de un lado. */
  base: number;
  offset: number;
  full: boolean;
};

const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * Una fila de Mensajes, con los mismos gestos en iPhone y Android:
 * - tocarla abre el chat; mantenerla apretada la selecciona (y desde ahí se suman más);
 * - deslizarla a la izquierda muestra Silenciar y Vaciar (hasta el fondo, vacía con confirmación);
 * - deslizarla a la derecha muestra Bloquear y Reportar (sin atajo hasta el fondo: son de moderación).
 * Con mouse o teclado, clic derecho o Shift+F10 siguen abriendo el menú de siempre.
 */
export function ConversationRow({
  chat, avatar, children, className, style, selecting, selected, revealed, pending,
  onSelect, onReveal, positionMenu, onAction,
}: {
  chat: ConversationSummary;
  /** Para la entrada escalonada de la fila (useArrival) */
  className?: string;
  style?: CSSProperties;
  /** La foto va afuera del enlace al chat: abre el perfil. */
  avatar?: ReactNode;
  children: ReactNode;
  /** Hay chats seleccionados: tocar suma o saca en vez de abrir. */
  selecting: boolean;
  selected: boolean;
  /** La fila quedó abierta con los botones de un lado a la vista. */
  revealed: RowSide | null;
  /** Hay una confirmación abierta para este chat: la fila espera corrida hasta que se resuelva. */
  pending: boolean;
  onSelect: () => void;
  onReveal: (side: RowSide | null) => void;
  positionMenu: (menu: HTMLDivElement | null) => void;
  onAction: (action: ConversationAction) => void;
}) {
  const [menu, setMenu] = useState(false);
  const row = useRef<HTMLLIElement>(null);
  const slide = useRef<HTMLDivElement>(null);
  const link = useRef<HTMLAnchorElement>(null);
  const gesture = useRef<Gesture | null>(null);
  const swallowClick = useRef(false);
  const lastPointer = useRef("mouse");
  const menuId = `chat-menu-${chat.id}`;
  // Con una cuenta borrada no hay a quién bloquear ni reportar: a la derecha no se abre
  const canModerate = Boolean(chat.other);
  const restOf = (side: RowSide | null) => side === "end" ? -OPEN : side === "start" ? OPEN : 0;

  /** Mueve la fila. `animate`: con la curva de la marca (al soltar); sin ella, sigue al dedo. */
  function place(offset: number, animate: boolean, full = false) {
    const li = row.current;
    const layer = slide.current;
    if (!li || !layer) return;
    li.classList.toggle("inbox__row--snap", animate && !reducedMotion());
    li.classList.toggle("inbox__row--full", full);
    li.classList.toggle("inbox__row--open", offset !== 0);
    layer.style.translate = offset ? `${offset}px 0` : "";
    // Solo se ve el juego de botones del lado hacia el que se desliza (los dos están apilados detrás). Al volver a 0
    // queda el último, así no desaparecen mientras la fila todavía se está acomodando
    if (offset) li.dataset.side = offset < 0 ? "end" : "start";
  }

  function cancelHold() {
    if (gesture.current) window.clearTimeout(gesture.current.timer);
  }

  // La fila abierta se cierra si se abre otra, se empieza a seleccionar o se toca afuera
  useEffect(() => {
    if (!revealed) {
      if (!pending && !gesture.current?.swiping) place(0, true);
      return;
    }
    place(restOf(revealed), true);
    // Tocar otro chat con una fila abierta solo la cierra: ese toque no abre nada
    function outside(event: PointerEvent) {
      if (!(event.target instanceof Element) || row.current?.contains(event.target)) return;
      onReveal(null);
      if (!event.target.closest(".inbox")) return;
      const swallow = (click: MouseEvent) => { click.preventDefault(); click.stopPropagation(); };
      document.addEventListener("click", swallow, { capture: true, once: true });
      window.setTimeout(() => document.removeEventListener("click", swallow, { capture: true }), 600);
    }
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [revealed]);

  // Cancelaron la confirmación: la fila vuelve a su lugar
  const wasPending = useRef(pending);
  useEffect(() => {
    if (wasPending.current && !pending) place(0, true);
    wasPending.current = pending;
  }, [pending]);

  useEffect(() => () => cancelHold(), []);

  /** Soltó después de deslizar: se queda abierta de un lado, vuelve, o vacía. */
  function release(current: Gesture) {
    const width = row.current?.offsetWidth ?? 375;
    if (current.full) {
      place(-width, true, true);
      onReveal(null);
      window.setTimeout(() => onAction("remove"), reducedMotion() ? 0 : 180);
      return;
    }
    const threshold = BUTTON_W * 0.6;
    const side: RowSide | null = current.offset < -threshold ? "end" : current.offset > threshold ? "start" : null;
    place(restOf(side), true);
    onReveal(side);
  }

  function act(action: ConversationAction) {
    onReveal(null);
    onAction(action);
  }

  const tab = (side: RowSide) => revealed === side ? 0 : -1;

  return (
    <li ref={row} className={`inbox__row ${selected ? "inbox__row--selected" : ""} ${className ?? ""}`}
      style={style}
      // Un toque nuevo (en un botón de atrás, por ejemplo) ya no es el final de un deslizamiento
      onPointerDownCapture={() => { swallowClick.current = false; }}
      onClickCapture={(event) => {
        if (swallowClick.current && event.detail !== 0) {
          swallowClick.current = false;
          event.preventDefault();
          event.stopPropagation();
          return;
        }
        if (!slide.current?.contains(event.target as Node)) return;
        if (selecting) {
          event.preventDefault();
          event.stopPropagation();
          onSelect();
        } else if (revealed) {
          event.preventDefault();
          event.stopPropagation();
          onReveal(null);
        }
      }}>
      {!selecting && canModerate && (
        <div className="inbox__actions inbox__actions--start" aria-hidden={revealed !== "start"}>
          <button type="button" className="inbox__action inbox__action--block" tabIndex={tab("start")} onClick={() => act("block")}>
            <span className="inbox__action-in"><BlockIcon /><span>Bloquear</span></span>
          </button>
          <button type="button" className="inbox__action inbox__action--report" tabIndex={tab("start")} onClick={() => act("report")}>
            <span className="inbox__action-in"><FlagIcon /><span>Reportar</span></span>
          </button>
        </div>
      )}
      {!selecting && (
        <div className="inbox__actions inbox__actions--end" aria-hidden={revealed !== "end"}>
          <button type="button" className="inbox__action inbox__action--mute" tabIndex={tab("end")} onClick={() => act("mute")}>
            <span className="inbox__action-in">{chat.muted ? <BellIcon size={22} /> : <BellOffIcon size={22} />}<span>{chat.muted ? "Avisar" : "Silenciar"}</span></span>
          </button>
          <button type="button" className="inbox__action inbox__action--remove" tabIndex={tab("end")} onClick={() => act("remove")}>
            <span className="inbox__action-in"><TrashIcon /><span>Vaciar</span></span>
          </button>
          {/* Pasando el 60 %, todo el fondo se pone rojo: al soltar, vacía */}
          <span className="inbox__full" aria-hidden><span className="inbox__action-in"><TrashIcon /><span>Vaciar</span></span></span>
        </div>
      )}
      <div ref={slide} className="inbox__slide" data-swipe-row={selecting ? undefined : ""}
        onPointerDown={(event) => {
          if (!event.isPrimary || event.button !== 0) return;
          lastPointer.current = event.pointerType;
          cancelHold();
          swallowClick.current = false;
          const { pointerId, clientX, clientY } = event;
          const touch = event.pointerType !== "mouse";
          const timer = selecting ? 0 : window.setTimeout(() => {
            if (gesture.current?.swiping) return;
            gesture.current = null;
            swallowClick.current = true;
            onReveal(null);
            navigator.vibrate?.(10);
            onSelect();
          }, motionMs("--dur-hold"));
          const base = restOf(revealed);
          gesture.current = { pointerId, x: clientX, y: clientY, touch, timer, swiping: false, base, offset: base, full: false };
        }}
        onPointerMove={(event) => {
          const current = gesture.current;
          if (!current || current.pointerId !== event.pointerId) return;
          const dx = event.clientX - current.x;
          const dy = event.clientY - current.y;
          const width = row.current?.offsetWidth ?? 375;
          if (!current.swiping) {
            if (Math.hypot(dx, dy) <= MOVE_TOLERANCE) return;
            cancelHold();
            // Para arriba o abajo es desplazar la lista; con mouse, seleccionando o desde un borde, no se desliza
            const horizontal = Math.abs(dx) > Math.abs(dy) * 1.5;
            const edge = current.x < EDGE || current.x > window.innerWidth - EDGE;
            if (!horizontal || !current.touch || selecting || edge) {
              gesture.current = null;
              return;
            }
            current.swiping = true;
            swallowClick.current = true;
            event.currentTarget.setPointerCapture(event.pointerId);
          }
          // A la izquierda sigue al dedo hasta el fondo; a la derecha, pasando los botones cuesta (como una goma)
          const raw = current.base + dx;
          const limit = canModerate ? OPEN : 0;
          const offset = raw > limit ? limit + (raw - limit) * 0.2 : Math.max(-width, raw);
          const full = -offset > width * FULL;
          if (full && !current.full) navigator.vibrate?.(10);
          current.offset = offset;
          current.full = full;
          place(offset, false, full);
        }}
        onPointerUp={(event) => {
          const current = gesture.current;
          if (!current || current.pointerId !== event.pointerId) return;
          cancelHold();
          gesture.current = null;
          if (current.swiping) release(current);
        }}
        onPointerCancel={(event) => {
          const current = gesture.current;
          if (!current || current.pointerId !== event.pointerId) return;
          cancelHold();
          gesture.current = null;
          if (current.swiping) place(restOf(revealed), true);
        }}
        onDragStart={(event) => event.preventDefault()}
        onContextMenu={(event) => {
          event.preventDefault();
          // En el celu, mantener apretado ya selecciona: el menú es para el clic derecho
          if (lastPointer.current === "mouse" && !selecting) setMenu(true);
        }}>
        {avatar}
        {selecting && (
          <span className={`inbox__check ${selected ? "inbox__check--on" : ""}`} aria-hidden>{selected && <CheckIcon />}</span>
        )}
        {/* NavLink: en compu la charla abierta queda marcada en la lista (ver features/desktop/SplitView.tsx) */}
        <NavLink
          ref={link}
          to={`/mensajes/${chat.id}`}
          className={`inbox__item ${chat.unread ? "inbox__item--unread" : ""}`}
          aria-haspopup="menu"
          aria-expanded={menu}
          aria-controls={menu ? menuId : undefined}
          aria-keyshortcuts="Shift+F10 ContextMenu"
          onKeyDown={(event) => {
            if (event.key === "ContextMenu" || (event.key === "F10" && event.shiftKey)) {
              event.preventDefault();
              setMenu(true);
            }
          }}
        >
          {children}
        </NavLink>
      </div>
      {menu && <ConversationMenu id={menuId} className="menu--inbox" anchor={link}
        muted={chat.muted} canModerate={canModerate} positionMenu={positionMenu}
        onAction={onAction} onClose={() => setMenu(false)} />}
    </li>
  );
}
