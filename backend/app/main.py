from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api import (
    chat,
    carousel_favorites,
    carousels,
    carousel_likes,
    carousel_cover_translations,
    carousel_cover_watchdog,
    carousel_translation,
    hidden_authors,
    translation,
    errors,
    export_,
    import_,
    progress,
    radar,
    radar_discovery,
    radar_intel,
    radar_refresh,
    reels,
    sessions,
    thumb,
    tracked_reels,
)
from app.core.config import settings

app = FastAPI(title="ReelScribe", version="0.1.0")

# FRONTEND_URL: "*" или список доменов через запятую (Vercel + Render-статик и т.п.)
if settings.frontend_url == "*":
    origins = ["*"]
else:
    origins = [o.strip() for o in settings.frontend_url.split(",") if o.strip()]
app.add_middleware(
    CORSMiddleware,
    allow_origins=origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(import_.router, prefix="/api")
app.include_router(sessions.router, prefix="/api")
app.include_router(reels.router, prefix="/api")
app.include_router(export_.router, prefix="/api")
app.include_router(progress.router, prefix="/api")
app.include_router(errors.router, prefix="/api")
app.include_router(thumb.router, prefix="/api")
app.include_router(radar.router, prefix="/api")
app.include_router(radar_discovery.router, prefix="/api")
app.include_router(radar_intel.router, prefix="/api")
app.include_router(radar_refresh.router, prefix="/api")
app.include_router(tracked_reels.router, prefix="/api")
app.include_router(chat.router, prefix="/api")
app.include_router(carousel_favorites.router, prefix="/api")
app.include_router(carousels.router, prefix="/api")
app.include_router(carousel_likes.router, prefix="/api")
app.include_router(carousel_cover_translations.router, prefix="/api")
app.include_router(carousel_cover_watchdog.router, prefix="/api")
app.include_router(hidden_authors.router, prefix="/api")
app.include_router(translation.router, prefix="/api")
app.include_router(carousel_translation.router, prefix="/api")


# /api/health — публичный адрес: на Vercel в бэкенд-сервис уходит только префикс /api,
# всё остальное отдаётся фронтом. /health оставлен для локального запуска и совместимости.
@app.get("/health")
@app.get("/api/health")
def health() -> dict:
    return {"status": "ok"}
