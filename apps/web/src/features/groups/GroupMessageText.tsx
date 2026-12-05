import { Fragment } from "react";
import type { MentionRange } from "@mortero/shared/groupMentions";
import { MessageText } from "../chat/MessageText";

export function GroupMessageText({ text, mentions = [], canOpenLinks }: {
  text: string;
  mentions?: MentionRange[];
  canOpenLinks?: boolean;
}) {
  let start = 0;
  const renderText = (part: string) => canOpenLinks ? <MessageText text={part} /> : part;
  return (
    <>
      {[...mentions].sort((a, b) => a.start - b.start).map((mention) => {
        const before = text.slice(start, mention.start);
        start = mention.end;
        return (
          <Fragment key={mention.start}>
            {renderText(before)}
            <bdi className="group-mention">{text.slice(mention.start, mention.end)}</bdi>
          </Fragment>
        );
      })}
      {renderText(text.slice(start))}
    </>
  );
}
