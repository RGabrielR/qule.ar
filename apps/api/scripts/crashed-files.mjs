/** Lo que escribe Node cuando se cierra por la falla nodejs/node#67556. */
export const NODE_CRASH = "Check failed: jit_page.has_value()";

/** De los archivos que fallaron, los que fallaron porque Node se cerró solo. `stderr`: lo que escribió cada archivo. */
export const crashedFiles = (failed, stderr) => failed.filter((file) => stderr.get(file)?.includes(NODE_CRASH));
