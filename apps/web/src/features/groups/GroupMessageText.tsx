import { Fragment } from "react";
import { Link } from "react-router";
import type { VisibleGroupMention } from "@mortero/shared/groupMentions";
import { MessageText } from "../chat/MessageText";

export function GroupMessageText({ text, mentions = [], canOpenLinks, mentionPath }: {
  text: string;
  mentions?: VisibleGroupMention[];
  canOpenLinks?: boolean;
  mentionPath?: string;
}) {
  let start = 0;
  const renderText = (part: string) => canOpenLinks ? <MessageText text={part} /> : part;
  return (
    <>
      {[...mentions].sort((a, b) => a.start - b.start).map((mention) => {
        const before = text.slice(start, mention.start);
        start = mention.end;
        const label = <bdi>{text.slice(mention.start, mention.end)}</bdi>;
        return (
          <Fragment key={mention.start}>
            {renderText(before)}
            {mentionPath && !mention.everyone ? (
              <Link className="group-mention message-link" to={`${mentionPath}/${mention.start}`}>{label}</Link>
            ) : (
              <span className="group-mention">{label}</span>
            )}
          </Fragment>
        );
      })}
      {renderText(text.slice(start))}
    </>
  );
}
