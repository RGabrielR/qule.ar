import { useEffect, useId, useState, type KeyboardEvent } from "react";
import { endsGroupMention, MAX_GROUP_MENTIONS, startsGroupMention, type GroupMention } from "@mortero/shared/groupMentions";
import { api } from "../../api";
import { Avatar } from "../../components/Avatar";

type Candidate = { id: string; name: string; photo: string | null };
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
    mentions: draft.mentions.map(({ start, end, userId }) => ({ start: start - leading, end: end - leading, userId })),
  };
}

export function useGroupMentionSuggestions(
  groupId: string, draft: GroupDraft, onPick: (draft: GroupDraft, caret: number) => void,
) {
  const id = useId();
  const [selection, setSelection] = useState<Selection | null>(null);
  const [dismissed, setDismissed] = useState<string | null>(null);
  const [active, setActive] = useState<{ key: string; index: number } | null>(null);
  const [result, setResult] = useState<{ query: string; members: Candidate[] } | null>(null);
  const trigger = findTrigger(draft, selection);
  const triggerKey = trigger ? JSON.stringify(trigger) : null;
  const query = triggerKey !== dismissed ? trigger?.query : undefined;

  useEffect(() => {
    if (query === undefined) return;
    const request = new AbortController();
    const timer = window.setTimeout(() => {
      const params = new URLSearchParams({ q: query });
      api<{ members: Candidate[] }>(`/groups/${groupId}/mention-candidates?${params}`, { signal: request.signal })
        .then(({ members }) => {
          if (!request.signal.aborted) setResult({ query, members });
        })
        .catch(() => {
          if (!request.signal.aborted) setResult({ query, members: [] });
        });
    }, 180);
    return () => {
      window.clearTimeout(timer);
      request.abort();
    };
  }, [groupId, query]);

  const members = query !== undefined && result?.query === query ? result.members : [];
  const activeIndex = active && active.key === triggerKey && active.index < members.length ? active.index : 0;

  useEffect(() => {
    if (active && active.key === triggerKey) {
      document.getElementById(`${id}-${activeIndex}`)?.scrollIntoView({ block: "nearest" });
    }
  }, [active, activeIndex, id, triggerKey]);

  function pick(member: Candidate) {
    if (!trigger) return;
    const { start, end } = trigger;
    const label = `@${member.name}`;
    const space = /^\s/u.test(draft.text.slice(end)) ? "" : " ";
    if (draft.text.length - (end - start) + label.length + space.length > 1000) return;
    const next = replaceText(draft, start, end, label + space);
    next.mentions.push({ start, end: start + label.length, userId: member.id });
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
    close: () => {
      setSelection(null);
      setDismissed(null);
      setActive(null);
    },
    controls: members.length ? id : undefined,
    activeOption: members.length ? `${id}-${activeIndex}` : undefined,
    suggestions: members.length > 0 && (
      <ul className="group-mentions" id={id} role="listbox" aria-label="Integrantes para mencionar">
        {members.map((member, index) => (
          <li
            key={member.id}
            id={`${id}-${index}`}
            role="option"
            aria-selected={index === activeIndex}
            onPointerDown={(event) => event.preventDefault()}
            onClick={() => pick(member)}
          >
            <Avatar src={member.photo} name={member.name} size={28} />
            <bdi>{member.name}</bdi>
          </li>
        ))}
      </ul>
    ),
  };
}
