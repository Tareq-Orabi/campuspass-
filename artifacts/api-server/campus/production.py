"""Production API. Static frontend can be served here or by the reverse proxy."""
import asyncio
from contextlib import asynccontextmanager, suppress
import logging
import os
from pathlib import Path
import sqlite3

import psycopg
from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import FileResponse, JSONResponse
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.trustedhost import TrustedHostMiddleware
from . import auth, live, notifications, returns, ai_recommendations, tracking
from .database import backend, connect, setup_schema

ROOT = Path(__file__).resolve().parents[3]
PUBLIC = ROOT / 'artifacts/campus-pass/dist/public'
logger = logging.getLogger('uvicorn.error')


@asynccontextmanager
async def lifespan(app):
    setup_schema()
    from .prototype import bootstrap
    bootstrap()
    from . import local_ai
    ai_process = local_ai.start()
    async def maintain():
        while True:
            try:
                await asyncio.to_thread(live.scheduler_tick)
                await asyncio.to_thread(tracking.purge_positions)
            except Exception:
                logger.exception('Booking maintenance failed')
            await asyncio.sleep(15)
    task = asyncio.create_task(maintain())
    yield
    task.cancel()
    with suppress(asyncio.CancelledError):
        await task
    local_ai.stop(ai_process)


app = FastAPI(title='Campus Pass API', version='4.0.0', lifespan=lifespan, docs_url='/api/docs', openapi_url='/api/openapi.json', redoc_url=None)
app.add_middleware(CORSMiddleware, allow_origins=[auth.public_url(), *filter(None, os.getenv('CAMPUS_ALLOWED_ORIGINS','').split(','))], allow_credentials=True, allow_methods=['GET','POST'], allow_headers=['Content-Type','X-CSRF-Token','X-Campus-Workspace'])
if os.getenv('CAMPUS_ALLOWED_HOSTS'):
    app.add_middleware(TrustedHostMiddleware, allowed_hosts=os.environ['CAMPUS_ALLOWED_HOSTS'].split(','))
app.include_router(auth.router)
app.include_router(live.router)
app.include_router(tracking.router)
app.include_router(returns.router)
app.include_router(ai_recommendations.router)
app.include_router(notifications.router)


@app.middleware('http')
async def headers(request: Request, call_next):
    try:
        size = int(request.headers.get('content-length', '0'))
    except ValueError:
        return JSONResponse(status_code=400, content={'detail': 'Invalid content length.'})
    if size > 65536:
        return JSONResponse(status_code=413, content={'detail': 'Request too large.'})
    response = await call_next(request)
    response.headers['X-Content-Type-Options'] = 'nosniff'
    response.headers['Referrer-Policy'] = 'no-referrer'
    response.headers['X-Frame-Options'] = 'DENY'
    response.headers['Permissions-Policy'] = 'camera=(), microphone=()'
    if request.url.path.startswith('/api/'):
        response.headers['Cache-Control'] = 'no-store'
    if auth.secure_cookie():
        response.headers['Strict-Transport-Security'] = 'max-age=31536000'
    return response


@app.exception_handler(sqlite3.Error)
@app.exception_handler(psycopg.Error)
async def database_error(request, exc):
    logger.error('Database request failed (%s)', type(exc).__name__)
    return JSONResponse(status_code=503, content={'detail': 'Database unavailable. Please retry.'})


@app.get('/api/config')
def configuration():
    from .prototype import enabled, quick_access
    return {'mode': 'prototype' if enabled() else 'live', 'quickAccess': quick_access()}


@app.get('/api/health')
@app.get('/api/healthz')
def health():
    with connect() as conn:
        conn.execute('SELECT 1')
    return {'status': 'ok', 'mode': os.getenv('CAMPUS_MODE', 'live'), 'database': backend()}


@app.api_route('/api/{unknown:path}', methods=['GET','POST','PUT','PATCH','DELETE'])
def unknown(unknown: str):
    raise HTTPException(404, 'Unknown API route.')


@app.get('/{path:path}', include_in_schema=False)
def frontend(path: str):
    candidate = (PUBLIC / path).resolve()
    if candidate.is_relative_to(PUBLIC.resolve()) and candidate.is_file():
        return FileResponse(candidate, headers={'Cache-Control': 'no-cache'} if path in ['sw.js','index.html'] else {})
    if not (PUBLIC / 'index.html').exists():
        raise HTTPException(503, 'Build the static frontend before starting the preview.')
    return FileResponse(PUBLIC / 'index.html', headers={'Cache-Control': 'no-cache'})
