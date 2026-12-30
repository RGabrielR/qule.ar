/** Cuántos pedidos salen a la vez al actuar sobre varias filas seleccionadas (chats o grupos). */
const BATCH = 4;

/**
 * Hace `run` con cada uno, pero de a BATCH a la vez: con "Seleccionar todos" pueden ser más de cien, y mandarlos
 * todos juntos le pega de golpe al servidor (y lo frena el límite de pedidos). Si alguno falla, falla todo.
 */
export async function inBatches<T>(items: T[], run: (item: T) => Promise<unknown>) {
  for (let i = 0; i < items.length; i += BATCH) {
    await Promise.all(items.slice(i, i + BATCH).map(run));
  }
}
