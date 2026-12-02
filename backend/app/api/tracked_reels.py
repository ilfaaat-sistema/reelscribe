"""Лента Reels и управление источниками её облачного сбора."""
from __future__ import annotations

from urllib.parse import urlsplit

import httpx
from fastapi import APIRouter, HTTPException, Query, Response

from app.api.carousel_favorites import (
    AddFavorite,
    _public,
    _read_state,
    _sorted_items,
    mutate_author,
    username_from_profile,
)
from app.core.config import settings
from app.radar.carousel_job import _media_url, _permalink
from app.radar.live_favorites_store import LiveReelsStore

router = APIRouter(prefix='/radar/tracked-reels', tags=['radar'])
ITEM_FIELDS = ('id', 'shortcode', 'username', 'timestamp', 'caption', 'views', 'likes', 'comments')


def _store(client):
    if not settings.github_dispatch_token:
        raise HTTPException(503, 'Список авторов Reels пока не настроен на сервере')
    return LiveReelsStore(client, settings.github_dispatch_token)


def _username(profile: str) -> str:
    try:
        return username_from_profile(profile)
    except ValueError:
        raise HTTPException(422, 'Вставьте ссылку на профиль Instagram или @имя') from None


def _public_url(value, validate):
    if not isinstance(value, str) or any(ord(char) < 33 or ord(char) == 127 for char in value):
        return None
    try:
        url = urlsplit(value)
        if url.netloc.lower() != url.hostname:
            return None
        return validate(value)
    except ValueError:
        return None


def _item(row):
    return {
        **{key: row.get(key) for key in ITEM_FIELDS},
        'permalink': _public_url(row.get('permalink'), lambda value: _permalink(value)[0]),
        'thumbnail_url': _public_url(row.get('thumbnail_url'), _media_url),
        'media_url': _public_url(row.get('media_url'), _media_url),
    }


@router.get('')
def list_tracked_reels(
    author: str = Query(default='', max_length=300),
    offset: int = Query(default=0, ge=0),
    limit: int = Query(default=50, ge=1, le=200),
):
    username = _username(author) if author else None
    with httpx.Client(timeout=20, follow_redirects=False) as client:
        state = _read_state(_store(client))
    authors = [row for row in state['authors'] if row.get('active', True)]
    selected = {row['username'] for row in authors}
    if username is not None:
        selected &= {username}
    items = _sorted_items([row for row in state['items'] if row['username'] in selected], 'timestamp', 'desc')
    return {
        'items': [_item(row) for row in items[offset:offset + limit]],
        'total': len(items),
        'authors': [_public(row) for row in authors],
    }


@router.post('/authors', status_code=201)
def add_tracked_author(body: AddFavorite):
    return mutate_author(_username(body.profile), add=True, store_factory=_store, history_pending=True)


@router.delete('/authors/{username}', status_code=204)
def remove_tracked_author(username: str):
    mutate_author(_username(username), add=False, store_factory=_store)
    return Response(status_code=204)
