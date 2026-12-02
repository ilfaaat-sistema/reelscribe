"""Облачная очередь живых избранных каруселей без платных провайдеров."""
import os
import sys

import httpx

from app.radar import live_carousel_job, live_reels_job
from app.radar.activity_job import _usage
from app.radar.carousel_job import DETAIL_FIELDS
from app.radar.live_favorites_store import LiveFavoritesStore, LiveReelsStore, WorkerStore

HISTORICAL_WORKFLOWS = ('carousels-week.yml', 'carousels-fortnight.yml')


def historical_collectors_active(client, token):
    """При ошибке проверки закрываем gate: не конкурируем за общую квоту Meta."""
    if not token:
        raise ValueError('Нужен доступ для проверки активных очередей GitHub')
    headers = {'Authorization': f'Bearer {token}', 'Accept': 'application/vnd.github+json'}
    for workflow in HISTORICAL_WORKFLOWS:
        for status in ('in_progress', 'queued'):
            response = client.get(
                f'https://api.github.com/repos/ilfaaat-sistema/reelscribe/actions/workflows/{workflow}/runs',
                headers=headers, params={'status': status, 'per_page': 1}, timeout=30)
            response.raise_for_status()
            if response.json().get('total_count', 0) > 0:
                return True
    return False


class MetaPages:
    """Одна сессия Meta и общие успешные страницы для двух форматов."""

    def __init__(self, client):
        self.client = client
        self.cache = {}
        self.requests = 0
        self.with_views = True

    def get(self, url, *, params, **kwargs):
        fields = params['fields']
        if fields in self.cache:
            return self.cache[fields]
        extended = fields.endswith(live_reels_job.REEL_FIELDS + '}}')
        response = self.fetch(url, params, fields if self.with_views or not extended
                              else fields.removesuffix(',view_count}}') + '}}', **kwargs)
        if not extended or response.status_code not in (200, 400):
            return response
        try:
            payload = response.json()
        except ValueError:
            return response
        if not isinstance(payload, dict):
            return response
        error = payload.get('error')
        # Ошибку конкретного поля отличаем от отказа в доступе к профилю.
        if self.with_views and response.status_code == 400 and isinstance(error, dict):
            message = str(error.get('message', '')).lower()
            if (error.get('code') == 100 and 'view_count' in message
                    and ('nonexisting field' in message or 'unsupported field' in message)):
                if max(_usage(response.headers).values(), default=0) < 85:
                    self.with_views = False
                    return self.get(url, params=params, **kwargs)
        if response.status_code == 200 and isinstance(payload.get('business_discovery'), dict):
            self.cache[fields] = response
            basic_fields = fields.removesuffix(live_reels_job.REEL_FIELDS + '}}') + DETAIL_FIELDS + '}}'
            self.cache[basic_fields] = response
        return response

    def fetch(self, url, params, fields, **kwargs):
        self.requests += 1
        return self.client.get(url, params={**params, 'fields': fields}, **kwargs)


def collect(client, github_token, **meta):
    favorites = WorkerStore(LiveFavoritesStore(client, github_token))
    reels = WorkerStore(LiveReelsStore(client, github_token))
    pages = MetaPages(client)
    if favorites.cooldown():
        print('Meta на паузе по состоянию очереди каруселей')
        return 0
    try:
        if reels.cooldown():
            print('Meta на паузе по состоянию очереди Reels')
            return 0
        result = live_reels_job.run(reels, pages, max_requests=7, **meta)
        print(f"Reels: {result['status']}, запросов Meta: {pages.requests}")
        if result['status'] == 'meta_paused':
            return 0
        reels_failed = False
    except Exception as error:  # noqa: BLE001 — HTTP исключения могут содержать секреты.
        print('Ошибка очереди Reels: ' + type(error).__name__, file=sys.stderr)
        reels_failed = True

    if reels.store.remaining is not None:
        favorites.store.remaining = reels.store.remaining
    before = pages.requests
    result = live_carousel_job.run(favorites, pages, max_requests=30 - before, **meta)
    print(f"Карусели: {result['status']}, запросов Meta: {pages.requests - before}")
    return int(reels_failed)


def main():
    try:
        with httpx.Client(follow_redirects=False) as client:
            github_token = os.environ.get('GH_TOKEN')
            if historical_collectors_active(client, github_token):
                print('Исторический сбор Meta активен. Очереди ждут следующего запуска')
                return 0
            return collect(client, github_token, token=os.environ.get('META_IG_TOKEN'),
                           account_id=os.environ.get('META_IG_USER_ID'),
                           api_version=os.environ.get('META_IG_API_VERSION', 'v23.0'))
    except Exception as error:  # noqa: BLE001 — HTTP исключения могут содержать секреты.
        print('Ошибка очереди избранного: ' + type(error).__name__, file=sys.stderr)
        return 1


if __name__ == '__main__':
    raise SystemExit(main())
