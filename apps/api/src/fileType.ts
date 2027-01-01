/**
 * Las fotos se guardan en WebP, salvo las de historias, que van en JPEG (ver saveImage). El formato sale de la extensión
 * de la clave: si se suma otro, va acá, así lo conocen el borrado, el cifrado y el pase a S3.
 */
export const IMAGE_KEY = /^[0-9a-f-]{36}\.(webp|jpg)$/;
/** Fotos y videos guardados en la carpeta principal. */
export const MEDIA_KEY = /^[0-9a-f-]{36}\.(webp|jpg|mp4)$/;

export const contentType = (key: string) =>
  key.endsWith(".mp4") ? "video/mp4" : key.endsWith(".jpg") ? "image/jpeg" : "image/webp";
