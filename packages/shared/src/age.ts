/** Edades que se pueden cargar al crear la cuenta. Arriba de MAX_AGE casi seguro es un error al elegir el año. */
export const MIN_AGE = 18;
export const MAX_AGE = 99;
/** La edad es imposible: la cuenta es de antes del tope y se registró con el año mal. Puede corregir la fecha una vez. */
export const isImpossibleAge = (age: number) => age > MAX_AGE;
