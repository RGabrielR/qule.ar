export const MAX_GROUP_MENTIONS = 5;
export const GROUP_EVERYONE_MENTION = "@todos";

export type MentionRange = { start: number; end: number };
export type GroupMention = MentionRange & ({ userId: string } | { everyone: true });
export type VisibleGroupMention = MentionRange & { everyone?: true };

export function startsGroupMention(text: string, start: number) {
  return start === 0 || /[\s([{<"'“‘¿¡]/u.test(text[start - 1]);
}

export function endsGroupMention(text: string, end: number) {
  return !/^[\p{L}\p{M}\p{N}_]/u.test(text.slice(end));
}
