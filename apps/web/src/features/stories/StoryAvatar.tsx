import type { Author } from "../../api";

export function StoryAvatar({ person, blur, className = "" }: { person: Pick<Author, "name" | "photo">; blur: boolean; className?: string }) {
  return (
    <span className={`story-avatar${blur ? " story-avatar--blur" : ""}${className ? ` ${className}` : ""}`} aria-hidden="true">
      {person.photo ? <img src={person.photo} alt="" loading="lazy" draggable={false} /> : person.name.slice(0, 1).toUpperCase()}
    </span>
  );
}
