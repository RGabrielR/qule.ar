# Imagen de producción de qule.ar: un solo contenedor sirve el API, el chat en vivo y la web.
FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY packages/brand/package.json packages/brand/
COPY packages/shared/package.json packages/shared/
# Sin los binarios de onnxruntime para placas NVIDIA (CUDA): son 245 MB de descarga y el modelo corre en el procesador
ENV ONNXRUNTIME_NODE_INSTALL=skip
RUN npm ci --no-audit --no-fund
# onnxruntime (para el modelo de fotos explícitas) trae binarios para todas las plataformas: quedan solo los de esta
RUN cd node_modules/onnxruntime-node/bin/napi-v6 && rm -rf darwin win32 \
 && find linux -mindepth 1 -maxdepth 1 ! -name "$(node -p process.arch)" -exec rm -rf {} +
COPY . .
# Modelo de NudeNet para las fotos explícitas (12 MB), verificado por hash. Ver apps/api/scripts/nudenet-model.mjs
RUN node apps/api/scripts/nudenet-model.mjs
# URL pública para og:url, canonical y og:image (ver --build-arg en docs/DEPLOY.md)
ARG APP_URL=https://qule.ar
ENV APP_URL=$APP_URL
RUN npm run build --workspace web

FROM node:24-bookworm-slim
# ffmpeg (el paquete oficial de Debian) procesa los videos del álbum: los corta, los achica y les borra los metadatos.
# fonts-dejavu-core: la letra de la marca de agua que el servidor escribe en las fotos privadas (viewerMark.ts)
# libjemalloc2: maneja la memoria de la app y le devuelve al servidor la que ya no usa (ver docs/DEPLOY.md, "Memoria")
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg fonts-dejavu-core libjemalloc2 && rm -rf /var/lib/apt/lists/*
ENV NODE_ENV=production \
    PORT=3001 \
    DATA_DIR=/data
# VIPS_CONCURRENCY=1: con jemalloc, sharp pasa a usar todos los núcleos por foto. Ya hay varios procesos: queda en uno
ENV LD_PRELOAD=libjemalloc.so.2 \
    MALLOC_CONF=background_thread:true \
    VIPS_CONCURRENCY=1
WORKDIR /app
COPY --from=build /app/package.json ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/apps/api ./apps/api
# Paquetes compartidos que usa el API
COPY --from=build /app/packages ./packages
COPY --from=build /app/apps/web/dist ./apps/web/dist
# Corre sin privilegios de root
RUN mkdir -p /data && chown -R node:node /data
USER node
WORKDIR /app/apps/api
VOLUME ["/data"]
EXPOSE 3001
CMD ["node", "--import", "tsx", "src/index.ts"]
