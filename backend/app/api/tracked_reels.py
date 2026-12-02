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
from app.radar.activity_job import _stamp
from app.radar.carousel_job import _count, _media_url, _permalink
from app.radar.live_favorites_store import LiveReelsStore

router = APIRouter(prefix='/radar/tracked-reels', tags=['radar'])
ITEM_FIELDS = ('id', 'shortcode', 'username', 'timestamp', 'caption', 'views', 'likes', 'comments')
# Замеры Business Discovery для состояния, созданного до сохранения числа подписчиков.
INITIAL_FOLLOWERS = {
    'alex_magnier': (34_058, '2026-12-02T06:08:26.943875+00:00'),
    'artemiy.miller': (1_091_936, '2026-12-02T06:08:28.155720+00:00'),
    'ilia.paliy': (296_971, '2026-12-02T06:08:29.356214+00:00'),
    'romarayt': (5_380, '2026-12-02T06:08:30.567574+00:00'),
}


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


def _author_followers(author):
    current = _count(author.get('followers'))
    initial = INITIAL_FOLLOWERS.get(author['username'])
    if initial is None:
        return current
    count, observed_at = initial
    checked_at = _stamp(author.get('followers_checked_at'))
    if current is not None and checked_at and checked_at >= _stamp(observed_at):
        return current
    return count


def _item(row, author_followers):
    return {
        **{key: row.get(key) for key in ITEM_FIELDS},
        'followers': author_followers,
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
    followers_by_author = {row['username']: _author_followers(row) for row in authors}
    selected = set(followers_by_author)
    if username is not None:
        selected &= {username}
    items = _sorted_items([row for row in state['items'] if row['username'] in selected], 'timestamp', 'desc')
    return {
        'items': [_item(row, followers_by_author[row['username']]) for row in items[offset:offset + limit]],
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
