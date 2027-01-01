import { TERMS_VERSION } from "./version";

/**
 * Resumen corto de lo que cambió en la última versión de los términos y la política de privacidad. Se muestra en el
 * cartel que pide aceptarlos, para que nadie tenga que comparar los textos enteros.
 * Al subir TERMS_VERSION, actualizá también este resumen: si la versión no coincide, el cartel no lo muestra.
 */
const LAST_CHANGES = {
  version: "2027-01-06",
  items: [
    "Los reclamos van a los tribunales de la Ciudad de Buenos Aires.",
    "Al reportar a alguien podés adjuntar una captura. La guardamos cifrada, solo la ve quien tiene permiso para eso en moderación, y se borra si el reporte se descarta.",
    "Tapar fotos explícitas ahora también sirve en los grupos. Para eso, el mismo modelo que revisa las fotos de perfil, en nuestro servidor, revisa las de los grupos y las que se mandan ahí. Las de los mensajes privados y los álbumes no se revisan.",
    "Si suspendemos una cuenta por algo grave, no se puede crear otra con el mismo mail ni, por 7 días, desde la misma conexión. Para eso guardamos una huella del mail y de la IP, no los datos en sí.",
    "Morbos: podés elegir algunos de una lista en tu perfil. Es opcional, los ve cualquiera que entre a tu perfil y los borrás cuando quieras.",
    "Números de la app: para saber qué mejorar, contamos cuánta gente entra, con qué tropieza y cuánto tardan las pantallas. Guardamos solo los totales, sin ningún dato que diga quién es quién.",
    "Historias: fotos que sacás con la cámara o elegís del dispositivo, visibles para la comunidad habilitada durante 24 horas y después se borran. Se pueden reportar y moderación puede revisarlas.",
    "Si reaccionás a una historia, quien la publicó ve tu nombre y tu reacción. Si la respondés, le llega por mensaje privado.",
  ],
};

export const TERMS_CHANGES: string[] = LAST_CHANGES.version === TERMS_VERSION ? LAST_CHANGES.items : [];
