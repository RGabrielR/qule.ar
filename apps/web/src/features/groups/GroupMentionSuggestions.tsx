import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { endsGroupMention, GROUP_EVERYONE_MENTION, MAX_GROUP_MENTIONS, startsGroupMention, type GroupMention } from "@mortero/shared/groupMentions";
import { api } from "../../api";
import { Avatar } from "../../components/Avatar";
import { GroupIcon } from "../../components/Icons";

type MemberCandidate = { id: string; name: string; photo: string | null };
type Candidate = MemberCandidate | { id: null; name: typeof GROUP_EVERYONE_MENTION };
type Trigger = { start: number; end: number; query: string };
type Selection = { start: number; end: number };
export type GroupDraft = { text: string; mentions: GroupMention[] };
export const emptyGroupDraft: GroupDraft = { text: "", mentions: [] };

function findTrigger(draft: GroupDraft, selection: Selection | null): Trigger | null {
  if (!selection || selection.start !== selection.end || draft.mentions.length >= MAX_GROUP_MENTIONS) return null;
  const end = selection.end;
  if (!endsGroupMention(draft.text, end)) return null;
  const start = draft.text.lastIndexOf("@", end - 1);
  if (start < 0 || start >= end || !startsGroupMention(draft.text, start)) return null;
  if (draft.mentions.some((mention) => mention.start < end && mention.end > start)) return null;
  const query = draft.text.slice(start + 1, end);
  if (query.length > 40 || /^ |  |[^\S ]/u.test(query)) return null;
  return { start, end, query };
}

function replaceText(draft: GroupDraft, start: number, end: number, insert: string): GroupDraft {
  const shift = insert.length - (end - start);
  return {
    text: draft.text.slice(0, start) + insert + draft.text.slice(end),
    mentions: draft.mentions.flatMap((mention) => {
      if (mention.end <= start) return [mention];
      if (mention.start >= end) return [{ ...mention, start: mention.start + shift, end: mention.end + shift }];
      return [];
    }),
  };
}

/** Ajusta los tramos al escribir o pegar y deshace la mención si se modifica su nombre. */
export function editGroupDraft(draft: GroupDraft, text: string, caret: number): GroupDraft {
  if (!draft.mentions.length) return { text, mentions: [] };
  if (text === draft.text) return draft;
  let start = 0;
  const sharedLength = Math.min(draft.text.length, text.length, caret);
  while (start < sharedLength && draft.text[start] === text[start]) start++;
  let oldEnd = draft.text.length;
  let newEnd = text.length;
  while (oldEnd > start && newEnd > Math.max(start, caret) && draft.text[oldEnd - 1] === text[newEnd - 1]) {
    oldEnd--;
    newEnd--;
  }
  const next = replaceText(draft, start, oldEnd, text.slice(start, newEnd));
  next.mentions = next.mentions.filter((mention) =>
    startsGroupMention(text, mention.start) && endsGroupMention(text, mention.end));
  return next;
}

export function trimGroupDraft(draft: GroupDraft) {
  const leading = draft.text.length - draft.text.trimStart().length;
  return {
    body: draft.text.trim(),
    mentions: draft.mentions.map((mention) => ({ ...mention, start: mention.start - leading, end: mention.end - leading })),
  };
}

export function useGroupMentionSuggestions(
  groupId: string, draft: GroupDraft, onPick: (draft: GroupDraft, caret: number) => void,
) {
  const id = useId();
  const [selection, setSelection] = useState<Selection | null>(null);
  const [dismissed, setDismissed] = useState<string | null>(null);
  const [active, setActive] = useState<{ key: string; index: number } | null>(null);
  const [result, setResult] = useState<{ query: string; members: MemberCandidate[]; everyone: boolean } | null>(null);
  const closeTimer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(closeTimer.current), []);
  const trigger = findTrigger(draft, selection);
  const triggerKey = trigger ? JSON.stringify(trigger) : null;
  const query = triggerKey !== dismissed ? trigger?.query : undefined;

  useEffect(() => {
    if (query === undefined) return;
    const request = new AbortController();
    const timer = window.setTimeout(() => {
      const params = new URLSearchParams({ q: query });
      api<{ members: MemberCandidate[]; everyone: boolean }>(`/groups/${groupId}/mention-candidates?${params}`, { signal: request.signal })
        .then((response) => {
          if (!request.signal.aborted) setResult({ query, ...response });
        })
        .catch(() => {
          if (!request.signal.aborted) setResult({ query, members: [], everyone: false });
        });
    }, 180);
    return () => {
      window.clearTimeout(timer);
      request.abort();
    };
  }, [groupId, query]);

  const matches = query !== undefined && result?.query === query ? result : null;
  const members: Candidate[] = matches ? [...matches.members] : [];
  if (matches?.everyone && !draft.mentions.some((mention) => "everyone" in mention)) {
    const name = GROUP_EVERYONE_MENTION.slice(1);
    const prefix = matches.query.toLowerCase();
    const everyone = { id: null, name: GROUP_EVERYONE_MENTION } as const;
    if (prefix === name) members.unshift(everyone);
    else if (name.startsWith(prefix)) members.push(everyone);
  }
  const activeIndex = active && active.key === triggerKey && active.index < members.length ? active.index : 0;

  useEffect(() => {
    if (active && active.key === triggerKey) {
      document.getElementById(`${id}-${activeIndex}`)?.scrollIntoView({ block: "nearest" });
    }
  }, [active, activeIndex, id, triggerKey]);

  function pick(member: Candidate) {
    window.clearTimeout(closeTimer.current);
    if (!trigger) return;
    const { start, end } = trigger;
    const label = member.id === null ? GROUP_EVERYONE_MENTION : `@${member.name}`;
    const space = /^\s/u.test(draft.text.slice(end)) ? "" : " ";
    if (draft.text.length - (end - start) + label.length + space.length > 1000) return;
    const next = replaceText(draft, start, end, label + space);
    const range = { start, end: start + label.length };
    next.mentions.push(member.id === null ? { ...range, everyone: true } : { ...range, userId: member.id });
    setSelection(null);
    onPick(next, start + label.length + 1);
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.nativeEvent.isComposing || !triggerKey) return false;
    if (event.key === "Escape" && query !== undefined) {
      setDismissed(triggerKey);
    } else if (members.length && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
      const direction = event.key === "ArrowDown" ? 1 : -1;
      setActive({ key: triggerKey, index: (activeIndex + direction + members.length) % members.length });
    } else if (members.length && event.key === "Enter" && !event.shiftKey) {
      pick(members[activeIndex]);
    } else {
      return false;
    }
    event.preventDefault();
    return true;
  }

  function close() {
    window.clearTimeout(closeTimer.current);
    setSelection(null);
    setDismissed(null);
    setActive(null);
  }

  function trackSelection(input: HTMLTextAreaElement) {
    setSelection({ start: input.selectionStart, end: input.selectionEnd });
  }

  return {
    trackSelection,
    onKeyDown,
    onChange: (input: HTMLTextAreaElement) => {
      setDismissed(null);
      trackSelection(input);
    },
    close,
    // En iPhone, tocar una sugerencia le saca el foco al campo antes del click. Si cerramos en el acto, la lista
    // desaparece y el toque no llega: esperamos un momento y cancelamos si se eligió alguien o volvió el foco.
    onBlur: () => {
      window.clearTimeout(closeTimer.current);
      closeTimer.current = window.setTimeout(close, 300);
    },
    onFocus: () => window.clearTimeout(closeTimer.current),
    controls: members.length ? id : undefined,
    activeOption: members.length ? `${id}-${activeIndex}` : undefined,
    suggestions: members.length > 0 && (
      <ul className="group-mentions" id={id} role="listbox" aria-label="Integrantes para mencionar">
        {members.map((member, index) => (
          <li
            key={member.id ?? GROUP_EVERYONE_MENTION}
            id={`${id}-${index}`}
            role="option"
            aria-selected={index === activeIndex}
            onPointerDown={(event) => event.preventDefault()}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => pick(member)}
          >
            {member.id === null ? <GroupIcon /> : <Avatar src={member.photo} name={member.name} size={28} />}
            <bdi>{member.name}</bdi>
          </li>
        ))}
      </ul>
    ),
  };
}
