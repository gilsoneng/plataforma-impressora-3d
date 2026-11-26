# Serviço de fatiamento. Rode em qualquer VM pequena (2 vCPU, 4 GB) com HTTPS na frente.
FROM python:3.12-slim

# Bibliotecas que o OrcaSlicer (AppImage extraído) precisa para rodar sem tela
RUN apt-get update && apt-get install -y --no-install-recommends \
      curl ca-certificates libgl1 libegl1 libgtk-3-0 libwebkit2gtk-4.1-0 libgstreamer1.0-0 \
      libgstreamer-plugins-base1.0-0 libsoup-3.0-0 libspatialindex-dev xvfb fonts-dejavu-core \
    && rm -rf /var/lib/apt/lists/*

# Informe a URL do AppImage Linux de uma versão estável do OrcaSlicer (página de releases do projeto).
# Sem ela, o serviço sobe em modo de estimativa geométrica.
ARG ORCA_APPIMAGE_URL=""
RUN if [ -n "$ORCA_APPIMAGE_URL" ]; then \
      curl -fsSL "$ORCA_APPIMAGE_URL" -o /tmp/orca.AppImage && chmod +x /tmp/orca.AppImage && \
      cd /opt && /tmp/orca.AppImage --appimage-extract >/dev/null && mv squashfs-root orca && rm /tmp/orca.AppImage && \
      printf '#!/bin/sh\nexec xvfb-run -a /opt/orca/AppRun "$@"\n' > /usr/local/bin/orca-slicer && chmod +x /usr/local/bin/orca-slicer; \
    fi
ENV ORCA_BIN=/usr/local/bin/orca-slicer PROFILES_DIR=/profiles

WORKDIR /srv
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY app ./app
COPY profiles /profiles

EXPOSE 8000
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
