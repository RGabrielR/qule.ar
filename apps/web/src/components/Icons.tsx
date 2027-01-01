const base = {
  width: 22, height: 22, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor",
  strokeWidth: 2, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, "aria-hidden": true,
};

export const GroupIcon = () => (
  <svg {...base}><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20c.8-3.6 3.4-5.5 6.5-5.5s5.7 1.9 6.5 5.5" /><path d="M16 4.6a3.5 3.5 0 0 1 0 6.8M18 14.8c1.9.7 3.1 2.4 3.5 5.2" /></svg>
);
/** Responder un mensaje (aparece al deslizarlo para la derecha). */
export const ReplyIcon = () => (
  <svg {...base}><path d="M9 14 4 9l5-5" /><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11" /></svg>
);
/** Reaccionar (la carita del visor de fotos del grupo). */
export const ReactIcon = () => (
  <svg {...base}><circle cx="12" cy="12" r="9" /><path d="M8 14s1.5 2 4 2 4-2 4-2" /><path d="M9 9.5h.01M15 9.5h.01" /></svg>
);
/** Te mencionaron (la @ de Mis grupos y del chat). */
export const AtIcon = () => (
  <svg {...base}><circle cx="12" cy="12" r="4" /><path d="M16 8v5a3 3 0 0 0 6 0v-1a10 10 0 1 0-3.9 7.9" /></svg>
);
export const ChatIcon = () => (
  <svg {...base}><path d="M21 12a8 8 0 0 1-11.8 7L4 20.5l1.5-4.6A8 8 0 1 1 21 12z" /></svg>
);
export const UserIcon = () => (
  <svg {...base}><circle cx="12" cy="8" r="4" /><path d="M4 21c1-4.2 4-6.5 8-6.5s7 2.3 8 6.5" /></svg>
);
export const BackIcon = () => (
  <svg {...base}><path d="M15 5l-7 7 7 7" /></svg>
);
export const SendIcon = () => (
  <svg {...base}><path d="M4 12l16-8-6 16-2.5-6.5z" /></svg>
);
export const ImageIcon = () => (
  <svg {...base}><rect x="3" y="4" width="18" height="16" rx="3" /><circle cx="9" cy="10" r="2" /><path d="M21 16l-5-5-9 9" /></svg>
);
/** Historias: un círculo con un más, como el botón de sumar una foto. */
export const StoriesIcon = () => (
  <svg {...base}><circle cx="12" cy="12" r="9" /><path d="M12 8v8M8 12h8" /></svg>
);
export const CameraIcon = () => (
  <svg {...base}><path d="M4 8h3l1.5-2h7L17 8h3a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1Z" /><circle cx="12" cy="13" r="3.5" /></svg>
);
/** Cámara con un más: el botón para sacar una historia nueva. */
export const CameraPlusIcon = () => (
  <svg {...base}><path d="M4 8h3l1.5-2h7L17 8h3a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1Z" /><path d="M12 11v5M9.5 13.5h5" /></svg>
);
/** Personas: dos siluetas, para abrir la lista de quién tiene historias. */
export const PeopleIcon = () => (
  <svg {...base}><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M22 21v-2a4 4 0 0 0-3-3.87" /><path d="M16 3.13a4 4 0 0 1 0 7.75" /></svg>
);
export const MicrophoneIcon = () => (
  <svg {...base}><rect x="9" y="3" width="6" height="12" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3m-3 0h6" /></svg>
);
export const PlayIcon = () => (
  <svg {...base}><path d="m8 5 12 7-12 7z" /></svg>
);
export const PauseIcon = () => (
  <svg {...base}><path d="M9 5v14M15 5v14" /></svg>
);
export const ClockIcon = () => (
  <svg {...base} width={14} height={14}><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>
);
export const DotsIcon = () => (
  <svg {...base}><circle cx="5" cy="12" r="1" /><circle cx="12" cy="12" r="1" /><circle cx="19" cy="12" r="1" /></svg>
);
export const GridIcon = () => (
  <svg {...base}><rect x="3" y="3" width="7.5" height="7.5" rx="2" /><rect x="13.5" y="3" width="7.5" height="7.5" rx="2" /><rect x="3" y="13.5" width="7.5" height="7.5" rx="2" /><rect x="13.5" y="13.5" width="7.5" height="7.5" rx="2" /></svg>
);
export const HashIcon = () => (
  <svg {...base}><path d="M5 9h15M4 15h15M11 4l-4 16M17 4l-4 16" /></svg>
);
export const FilterIcon = () => (
  <svg {...base} width={16} height={16}><path d="M4 6h16M7 12h10M10 18h4" /></svg>
);
export const PinIcon = ({ size = 28 }: { size?: number }) => (
  <svg {...base} width={size} height={size}><path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21z" /><circle cx="12" cy="9.5" r="2.5" /></svg>
);
export const StarIcon = ({ filled = false, size = 20 }: { filled?: boolean; size?: number }) => (
  <svg {...base} width={size} height={size} fill={filled ? "currentColor" : "none"}><path d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z" /></svg>
);
export const LockIcon = () => (
  <svg {...base} width={16} height={16}><rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></svg>
);
export const EyeIcon = () => (
  <svg {...base} width={18} height={18}><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" /></svg>
);
export const EyeOffIcon = () => (
  <svg {...base} width={18} height={18}><path d="M3 3l18 18M10.6 5.1A9 9 0 0 1 12 5c6.4 0 10 7 10 7a17 17 0 0 1-2.7 3.5M6.1 6.1A17 17 0 0 0 2 12s3.6 7 10 7a9 9 0 0 0 5.9-2.1M10 10a3 3 0 0 0 4 4" /></svg>
);
export const TimerIcon = () => (
  <svg {...base} width={18} height={18}><circle cx="12" cy="13" r="8" /><path d="M12 9v4l2 2M9 2h6" /></svg>
);
export const WarningIcon = ({ size = 22 }: { size?: number }) => (
  <svg {...base} width={size} height={size}><path d="M10.3 4.2L2.6 17.5a2 2 0 0 0 1.7 3h15.4a2 2 0 0 0 1.7-3L13.7 4.2a2 2 0 0 0-3.4 0z" /><path d="M12 9.5v4M12 17h.01" /></svg>
);
export const InfoIcon = () => (
  <svg {...base}><circle cx="12" cy="12" r="9" /><path d="M12 11v5M12 8h.01" /></svg>
);
export const PlusIcon = () => (
  <svg {...base}><path d="M12 5v14M5 12h14" /></svg>
);
export const TrashIcon = () => (
  <svg {...base}><path d="M3 6h18M9 6V3h6v3M6 6l1 14a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1l1-14M10 10v7m4-7v7" /></svg>
);
export const RefreshIcon = () => (
  <svg {...base}><path d="M20 4v6h-6m6 0a8 8 0 1 0-.7 6" /></svg>
);
export const CheckIcon = () => (
  <svg {...base}><path d="m5 12 4 4L19 6" /></svg>
);
export const EditIcon = () => (
  <svg {...base}><path d="m14 6 4 4M4 20l4.5-1 11-11a2.8 2.8 0 0 0-4-4l-11 11L4 20Z" /></svg>
);
export const ShareIcon = () => (
  <svg {...base}><path d="M12 15V3.5M8 7l4-3.8L16 7M7 11H5.5v9.5h13V11H17" /></svg>
);
export const SettingsIcon = () => (
  <svg {...base}><path d="M9.5 3h5l.7 2.4 2 .9 2.3-.8 2.5 4.3-1.7 1.8v2l1.7 1.8-2.5 4.3-2.3-.8-2 .9-.7 2.2h-5l-.7-2.2-2-.9-2.3.8L2 15.4l1.7-1.8v-2L2 9.8l2.5-4.3 2.3.8 2-.9L9.5 3Z" /><circle cx="12" cy="12.5" r="3" /></svg>
);
export const ChevronLeftIcon = () => (
  <svg {...base}><path d="m15 5-7 7 7 7" /></svg>
);
export const ChevronDownIcon = () => (
  <svg {...base}><path d="m5 9 7 7 7-7" /></svg>
);
export const ChevronRightIcon = () => (
  <svg {...base}><path d="m9 5 7 7-7 7" /></svg>
);
export const CloseIcon = () => (
  <svg {...base} width={18} height={18}><path d="M6 6l12 12M18 6 6 18" /></svg>
);
/**
 * Frases guardadas del chat: un globo rectangular con dos renglones.
 * Rectangular para que los renglones queden centrados y no se confunda con el globo redondo de Mensajes.
 */
export const PollIcon = () => (
  <svg {...base}><path d="M4 4v16" /><path d="M8 7h9M8 12h12M8 17h5" /></svg>
);
export const PhraseIcon = () => (
  <svg {...base}><path d="M4 6.5A2.5 2.5 0 0 1 6.5 4h11A2.5 2.5 0 0 1 20 6.5v8a2.5 2.5 0 0 1-2.5 2.5H9l-5 4z" /><path d="M8 8.5h8M8 12.5h5" /></svg>
);
/** Avisos (notificaciones): una campana. */
export const BellIcon = ({ size = 18 }: { size?: number }) => (
  <svg {...base} width={size} height={size}><path d="M6 9a6 6 0 0 1 12 0c0 5 2 6.5 2 6.5H4S6 14 6 9Z" /><path d="M10 19.5a2.2 2.2 0 0 0 4 0" /></svg>
);
export const BellOffIcon = ({ size = 16 }: { size?: number }) => (
  <svg {...base} width={size} height={size}><path d="m3 3 18 18M6 7a7 7 0 0 0-.5 2c0 5-2 6.5-2 6.5H15m4.5-1A13 13 0 0 1 18 9a6 6 0 0 0-8.3-5.5M10 19.5a2.2 2.2 0 0 0 4 0" /></svg>
);
/** Seleccionar todos: dos tildes. */
export const CheckAllIcon = () => (
  <svg {...base}><path d="m2 12.5 4.5 4.5L15 8" /><path d="m11 16 1 1 9-9" /></svg>
);
/** Salir de un grupo (una puerta con una flecha hacia afuera). */
export const LeaveIcon = () => (
  <svg {...base}><path d="M14 4h4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4" /><path d="M9 16l-4-4 4-4" /><path d="M5 12h11" /></svg>
);
/** Bloquear: círculo tachado. */
export const BlockIcon = () => (
  <svg {...base}><circle cx="12" cy="12" r="9" /><path d="M5.6 5.6l12.8 12.8" /></svg>
);
/** Reportar: banderita. */
export const FlagIcon = () => (
  <svg {...base}><path d="M5 21V4" /><path d="M5 4h11l-2 4 2 4H5" /></svg>
);
export const ShieldIcon = () => (
  <svg {...base}><path d="M12 3l7.5 3v5.5c0 4.6-3.1 8.2-7.5 9.5-4.4-1.3-7.5-4.9-7.5-9.5V6z" /><path d="M9 12l2 2 4-4" /></svg>
);
/** "Para ya": una brasa prendida. */
export const FlameIcon = ({ size = 22 }: { size?: number }) => (
  <svg {...base} width={size} height={size}><path d="M12 3c.6 3.4 5.5 5.6 5.5 11a5.5 5.5 0 0 1-11 0c0-2.2 1-3.8 2.2-5 .3 1.6 1 2.5 1.9 3C10 9 10.3 5.5 12 3Z" /></svg>
);
