import { useState } from "react";
import type { Dm } from "../../api";
import { useExplicitBlur } from "../explicit/useExplicitBlur";

/** La historia citada arriba de una respuesta. La miniatura se pide cada vez: si venció o ya no se puede ver, no está. */
export function StoryQuote({ story, authorId, mine }: { story: NonNullable<Dm["story"]>; authorId: string; mine: boolean }) {
  const hide = useExplicitBlur();
  const [failed, setFailed] = useState(false);
  const thumb = failed ? null : story.thumb;
  return (
    <div className="quote story-quote">
      {thumb && (
        <span className="story-quote__photo">
          <img
            src={thumb}
            alt=""
            draggable={false}
            className={hide({ id: authorId, explicit: story.explicit }) ? "story-quote__img--blur" : undefined}
            onError={() => setFailed(true)}
          />
        </span>
      )}
      <span className="story-quote__text">
        <span className="quote__name">{mine ? "Respondiste a su historia" : "Respondió a tu historia"}</span>
        {!thumb && <span className="quote__body">Esa historia ya no está</span>}
      </span>
    </div>
  );
}
