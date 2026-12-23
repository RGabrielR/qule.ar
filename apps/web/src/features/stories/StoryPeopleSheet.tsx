import type { StoryPerson } from "../../api";
import { ChevronRightIcon, CloseIcon } from "../../components/Icons";
import { ModalSheet } from "../../components/ModalSheet";
import { UserName } from "../../components/UserName";
import { useExplicitBlur } from "../explicit/useExplicitBlur";
import { StoryAvatar } from "./StoryAvatar";
import { agoLabel } from "./storyTime";

/** Hoja "Personas" compartida por el índice y el visor de Historias. */
export function StoryPeopleSheet({
  people,
  activeId,
  onPick,
  onClose,
}: {
  people: StoryPerson[];
  activeId?: string;
  onPick: (person: StoryPerson) => void;
  onClose: () => void;
}) {
  const hide = useExplicitBlur();
  return (
    <ModalSheet labelledBy="story-people-title" sheetClassName="sheet--list" onClose={onClose}>
      {(close) => (
        <>
          <div className="sheet__head">
            <h2 id="story-people-title">Personas</h2>
            <button type="button" className="iconbtn" aria-label="Cerrar personas" onClick={() => close()}>
              <CloseIcon />
            </button>
          </div>
          <div className="story-people__list">
            {people.map((person) => {
              const latest = person.stories[person.stories.length - 1];
              const count = person.stories.length;
              return (
                <button
                  type="button"
                  key={person.id}
                  className="story-person"
                  aria-current={activeId === person.id ? "true" : undefined}
                  onClick={() => onPick(person)}
                >
                  <StoryAvatar person={person} blur={hide({ id: person.id, explicit: person.explicit === true })} />
                  <span className="story-person__who">
                    <span className="story-person__name">{person.mine ? "Tu historia" : <UserName name={person.name} />}</span>
                    <span className="story-person__meta">
                      {count ? `${count} ${count === 1 ? "historia" : "historias"} · ${latest ? agoLabel(latest.createdAt) : ""}` : "Todavía no subiste ninguna"}
                    </span>
                  </span>
                  <ChevronRightIcon />
                </button>
              );
            })}
          </div>
        </>
      )}
    </ModalSheet>
  );
}
