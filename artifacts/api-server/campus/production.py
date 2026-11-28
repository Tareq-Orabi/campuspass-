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
from . import auth, demo_sessions, live, notifications, returns, ai_recommendations, tracking
from .campus_location import campus_location
from .database import at_sqlite_path, backend, connect, setup_schema

ROOT = Path(__file__).resolve().parents[3]
PUBLIC = ROOT / 'artifacts/campus-pass/dist/public'
logger = logging.getLogger('uvicorn.error')


@asynccontextmanager
async def lifespan(app):
    isolated = demo_sessions.directory()
    if isolated and backend() != 'sqlite':
        raise RuntimeError('Isolated public demo sessions require SQLite.')
    setup_schema()
    if not isolated:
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
    # Isolated databases advance on state reads and writes. The public demo
    # has no outbound messages or live tracking jobs to run in the background.
    task = None if isolated else asyncio.create_task(maintain())
    try:
        yield
    finally:
        if task:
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
    response = await workspace_response(request, call_next)
    response.headers['X-Content-Type-Options'] = 'nosniff'
    response.headers['Referrer-Policy'] = 'no-referrer'
    response.headers['X-Frame-Options'] = 'DENY'
    response.headers['Permissions-Policy'] = 'camera=(), microphone=()'
    if request.url.path.startswith('/api/'):
        response.headers['Cache-Control'] = 'no-store'
    if auth.secure_cookie():
        response.headers['Strict-Transport-Security'] = 'max-age=31536000'
    return response


async def workspace_response(request, call_next):
    root = demo_sessions.directory()
    path = request.url.path
    if not root or not path.startswith('/api/') or path in {'/api/health', '/api/healthz', '/api/docs', '/api/openapi.json'} or request.method == 'OPTIONS':
        return await call_next(request)
    if path.startswith('/api/auth/') and path != '/api/auth/me':
        return JSONResponse(status_code=404, content={'detail': 'Account changes are unavailable in the public demo.'})
    token = request.cookies.get(demo_sessions.COOKIE, '')
    database = demo_sessions.existing(root, token)
    if request.method == 'GET' and path == '/api/config':
        if database:
            return await call_next(request)
        if request.headers.get('sec-fetch-site') == 'cross-site':
            return JSONResponse(status_code=403, content={'detail': 'Open the demo directly to start a workspace.'})
        token = await asyncio.to_thread(demo_sessions.create, root)
        if not token:
            return JSONResponse(status_code=503, content={'detail': 'All demo workspaces are in use. Try again later.'})
        response = await call_next(request)
        response.set_cookie(demo_sessions.COOKIE, token, max_age=demo_sessions.LIFETIME,
                            httponly=True, secure=auth.secure_cookie(), samesite='lax', path='/api')
        return response
    if not database:
        return JSONResponse(status_code=409, content={'detail': 'Open or reload Campus Pass to start your demo workspace.'})
    with at_sqlite_path(database):
        return await call_next(request)


@app.exception_handler(sqlite3.Error)
@app.exception_handler(psycopg.Error)
async def database_error(request, exc):
    logger.error('Database request failed (%s)', type(exc).__name__)
    return JSONResponse(status_code=503, content={'detail': 'Database unavailable. Please retry.'})


@app.get('/api/config')
def configuration():
    from .prototype import enabled, quick_access
    return {'mode': 'prototype' if enabled() else 'live', 'campus': campus_location(),
            'quickAccess': [] if demo_sessions.directory() else quick_access()}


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
    if path.startswith('assets/') or Path(path).suffix:
        raise HTTPException(404, 'Static file not found.')
    if not (PUBLIC / 'index.html').exists():
        raise HTTPException(503, 'Build the static frontend before starting the preview.')
    return FileResponse(PUBLIC / 'index.html', headers={'Cache-Control': 'no-cache'})
