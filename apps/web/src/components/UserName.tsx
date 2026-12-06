/** Aísla la dirección del nombre del texto que lo rodea. */
export function UserName({ name, className }: { name: string; className?: string }) {
  return <bdi className={className}>{name}</bdi>;
}
