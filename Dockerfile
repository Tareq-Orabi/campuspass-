FROM node:24-bookworm-slim AS frontend
WORKDIR /app
RUN npm install --global --no-audit --no-fund pnpm@11.25.0
COPY . .
RUN pnpm install --frozen-lockfile
RUN pnpm --filter @workspace/campus-pass build

FROM python:3.12-slim-bookworm AS api
WORKDIR /app
COPY --from=frontend /usr/local/bin/node /usr/local/bin/node
COPY requirements-live.txt ./
RUN pip install --no-cache-dir -r requirements-live.txt && useradd --create-home campus
COPY artifacts/api-server/campus ./artifacts/api-server/campus
COPY scripts/v3-engine.mjs ./scripts/v3-engine.mjs
COPY artifacts/campus-pass/src/v3/domain.ts ./artifacts/campus-pass/src/v3/domain.ts
COPY --from=frontend /app/artifacts/campus-pass/dist/public ./artifacts/campus-pass/dist/public
ENV PYTHONPATH=/app/artifacts/api-server PYTHONUNBUFFERED=1 CAMPUS_MODE=live
USER campus
CMD ["python", "-m", "uvicorn", "campus.production:app", "--host", "0.0.0.0", "--port", "8000", "--no-access-log"]

FROM caddy:2-alpine AS web
COPY --from=frontend /app/artifacts/campus-pass/dist/public /srv
COPY deploy/Caddyfile /etc/caddy/Caddyfile

FROM debian:bookworm-slim AS railway-ai
ARG TARGETARCH
RUN mkdir /model-runtime && if [ "$TARGETARCH" = amd64 ]; then \
    apt-get update && apt-get install -y --no-install-recommends ca-certificates curl && \
    curl --fail --location --silent --show-error --retry 3 \
      'https://github.com/ggml-org/llama.cpp/releases/download/b8356/llama-b8356-bin-ubuntu-x64.tar.gz' -o /tmp/llama.tar.gz && \
    echo 'c3a4543e18db062eec106498624ef7ed6ef1e89f8b38a3135eb6175114f1de07  /tmp/llama.tar.gz' | sha256sum -c - && \
    tar -xzf /tmp/llama.tar.gz --strip-components=1 --wildcards -C /model-runtime '*/llama-server' '*/lib*.so*' && \
    curl --fail --location --silent --show-error --retry 3 \
      'https://huggingface.co/bartowski/Qwen_Qwen3-0.6B-GGUF/resolve/main/Qwen_Qwen3-0.6B-Q4_K_M.gguf?download=true' \
      -o /model-runtime/Qwen3-0.6B-Q4_K_M.gguf && \
    echo '9acfc1e001311f34b4252001b626f2e466d592a42065f66571bff3790d4e1b14  /model-runtime/Qwen3-0.6B-Q4_K_M.gguf' | sha256sum -c -; \
  fi

FROM api AS railway
USER root
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates libgomp1 libstdc++6 \
    && rm -rf /var/lib/apt/lists/*
COPY --from=railway-ai /model-runtime /opt/campus-ai
COPY scripts/start-railway.sh ./scripts/start-railway.sh
ENV CAMPUS_MODE=prototype CAMPUS_AI_BINARY=/opt/campus-ai/llama-server
CMD ["sh", "scripts/start-railway.sh"]
