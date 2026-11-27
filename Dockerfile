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

FROM api AS railway
COPY scripts/start-railway.sh ./scripts/start-railway.sh
ENV CAMPUS_MODE=prototype CAMPUS_AI_AUTOSTART=0
CMD ["sh", "scripts/start-railway.sh"]
