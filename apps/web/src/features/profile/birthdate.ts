/** La fecha de hace `years` años, para los topes del campo de fecha de nacimiento. */
export function yearsAgo(years: number) {
  const d = new Date();
  d.setFullYear(d.getFullYear() - years);
  return d.toISOString().slice(0, 10);
}
