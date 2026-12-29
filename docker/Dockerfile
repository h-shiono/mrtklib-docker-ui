# Multi-stage Dockerfile for MRTKLIB Web UI
# Stage 1: Build MRTKLIB from source
# Stage 1b: Build RNXCMP (crx2rnx / rnx2crx)
# Stage 2: Build frontend
# Stage 3: Build backend with uv
# Stage 4: Runtime

# ================================
# Stage 1: Build MRTKLIB from source
# ================================
FROM debian:bookworm-slim AS mrtklib-builder

# Install build dependencies
RUN apt-get update && apt-get install -y --no-install-recommends \
    build-essential \
    cmake \
    git \
    ca-certificates \
    liblapack-dev \
    libopenblas-dev \
    zlib1g-dev \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /build

# Clone MRTKLIB at the version pinned in .mrtklib-version, unless
# MRTKLIB_BRANCH names another branch or tag
COPY .mrtklib-version /build/.mrtklib-version
ARG MRTKLIB_BRANCH=""
RUN ref="${MRTKLIB_BRANCH:-$(tr -d '[:space:]' < /build/.mrtklib-version)}" && \
    echo "Building MRTKLIB ${ref}" && \
    git clone --depth 1 --branch "${ref}" https://github.com/h-shiono/MRTKLIB.git

# Build MRTKLIB with CMake
WORKDIR /build/MRTKLIB
RUN cmake -B build -DCMAKE_BUILD_TYPE=Release && \
    cmake --build build -j$(nproc)

# Collect unified mrtk binary
RUN mkdir -p /mrtklib-bin && \
    strip build/mrtk && cp build/mrtk /mrtklib-bin/

# Extract correction files from test data archives
RUN mkdir -p /mrtklib-corrections/clas /mrtklib-corrections/madoca && \
    tar xzf tests/data/claslib/claslib_testdata.tar.gz -C /mrtklib-corrections/clas \
      clas_grid.def clas_grid.blq igu00p01.erp igs14_L5copy.atx isb.tbl l2csft.tbl && \
    tar xzf tests/data/madocalib/madocalib_testdata.tar.gz -C /mrtklib-corrections/madoca \
      igs20.atx

# ================================
# Stage 1b: Build RNXCMP (Hatanaka compression tools)
# ================================
# mrtk shells out to `crx2rnx` to read Hatanaka-compressed RINEX inputs
# (.crx, .??d). Source vendored from https://terras.gsi.go.jp/ja/crx2rnx.html
# (Geospatial Information Authority of Japan); see docs/LICENSE.txt in it.
FROM debian:bookworm-slim AS rnxcmp-builder

RUN apt-get update && apt-get install -y --no-install-recommends \
    gcc \
    libc6-dev \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /build
ARG RNXCMP_VERSION=4.2.0
ARG RNXCMP_SHA256=9a452d2908a27c5b3152cc424e048847221c065e97f6b1f1a585c7b0c34fbace
COPY docker/vendor/RNXCMP_${RNXCMP_VERSION}_src.tar.gz ./
RUN echo "${RNXCMP_SHA256}  RNXCMP_${RNXCMP_VERSION}_src.tar.gz" | sha256sum -c - && \
    tar xzf RNXCMP_${RNXCMP_VERSION}_src.tar.gz && \
    cd RNXCMP_${RNXCMP_VERSION}_src && \
    mkdir -p /rnxcmp/bin /rnxcmp/doc && \
    gcc -O2 source/crx2rnx.c -o /rnxcmp/bin/crx2rnx && \
    gcc -O2 source/rnx2crx.c -o /rnxcmp/bin/rnx2crx && \
    strip /rnxcmp/bin/* && \
    cp docs/LICENSE.txt docs/README.txt docs/RNXCMP.txt /rnxcmp/doc/

# ================================
# Stage 2: Build Frontend
# ================================
FROM node:22-slim AS frontend-builder

WORKDIR /app/frontend

# Copy frontend source
COPY frontend/package*.json ./
RUN npm ci

COPY frontend/ ./
RUN npm run build

# ================================
# Stage 3: Build Backend with uv
# ================================
FROM ghcr.io/astral-sh/uv:python3.12-bookworm AS backend-builder

# UI application version injected at build time (from git tag)
ARG APP_VERSION=0.0.0
ENV SETUPTOOLS_SCM_PRETEND_VERSION=${APP_VERSION}

WORKDIR /app

# Copy pyproject.toml, lock file, README, and source
COPY pyproject.toml uv.lock README.md ./
COPY src/ ./src/

# Install exactly the locked dependency versions (no fallback: a stale or
# missing uv.lock must fail the build, not silently resolve fresh versions)
RUN --mount=type=cache,target=/root/.cache/uv \
    uv sync --frozen --no-dev

# ================================
# Stage 4: Runtime
# ================================
FROM python:3.12-slim-bookworm AS runtime

WORKDIR /app

# Install runtime dependencies for MRTKLIB
# gosu: the entrypoint drops root to PUID:PGID
RUN apt-get update && apt-get install -y --no-install-recommends \
    liblapack3 \
    libopenblas0 \
    zlib1g \
    gosu \
    && rm -rf /var/lib/apt/lists/*

# Copy MRTKLIB unified binary from builder
COPY --from=mrtklib-builder /mrtklib-bin/mrtk /usr/local/bin/mrtk
RUN chmod +x /usr/local/bin/mrtk

# Hatanaka compression tools (crx2rnx is called by mrtk for .crx / .??d inputs)
COPY --from=rnxcmp-builder /rnxcmp/bin/ /usr/local/bin/
COPY --from=rnxcmp-builder /rnxcmp/doc/ /usr/share/doc/rnxcmp/

# Copy MRTKLIB correction files (extracted in build stage)
COPY --from=mrtklib-builder /mrtklib-corrections/ /opt/mrtklib/corrections/

# Ensure read-only permissions (system files, not user-writable)
RUN chmod -R 444 /opt/mrtklib/corrections/ && \
    chmod 555 /opt/mrtklib/corrections/ \
              /opt/mrtklib/corrections/clas/ \
              /opt/mrtklib/corrections/madoca/

# CLAS pipeline per-receiver cssr2rtcm3 configs (TOML).
# Passed to `mrtk cssr2rtcm3 -k <file>` by clas_pipeline_service.
COPY docker/clas-presets/ /opt/mrtklib/clas-presets/
RUN chmod -R 444 /opt/mrtklib/clas-presets/ && \
    chmod 555 /opt/mrtklib/clas-presets/

# Bundled read-only UI presets (per mode: realtime/, ...).
# Merged into GET /api/presets/{mode} alongside user presets in /workspace.
COPY docker/bundled-presets/ /opt/mrtklib/presets/
RUN chmod -R 444 /opt/mrtklib/presets/ && \
    find /opt/mrtklib/presets -type d -exec chmod 555 {} +

# Verify mrtk and the RNXCMP tools are installed
RUN mrtk --version && command -v crx2rnx rnx2crx

# Copy virtual environment from backend builder
COPY --from=backend-builder /app/.venv /app/.venv

# Copy backend source
COPY --from=backend-builder /app/src /app/src

# Copy built frontend
COPY --from=frontend-builder /app/frontend/dist /app/static

# Set PATH to use venv
ENV PATH="/app/.venv/bin:$PATH"
ENV PYTHONPATH="/app/src"

# Create workspace directory for bind mount
RUN mkdir -p /workspace

# Expose port
EXPOSE 8000

# Health check
HEALTHCHECK --interval=30s --timeout=10s --start-period=10s --retries=3 \
    CMD python -c "import urllib.request; urllib.request.urlopen('http://localhost:8000/api/health')" || exit 1

# Run the application as PUID:PGID (see docker/entrypoint.sh)
COPY docker/entrypoint.sh /usr/local/bin/entrypoint.sh
RUN chmod 755 /usr/local/bin/entrypoint.sh
ENTRYPOINT ["/usr/local/bin/entrypoint.sh"]
CMD ["uvicorn", "mrtklib_web_ui.main:app", "--host", "0.0.0.0", "--port", "8000"]
