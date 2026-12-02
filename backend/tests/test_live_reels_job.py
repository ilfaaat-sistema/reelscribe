import json
from datetime import timedelta

import httpx
import pytest

from app.radar.live_carousel_job import run as collect_carousels
from app.radar.live_favorites_store import Conflict, DEFAULT_AUTHORS, LiveFavoritesStore, LiveReelsStore, WorkerStore
from app.radar.live_reels_job import run as collect_reels
from app.workers.carousel_favorites import MetaPages
from tests.test_carousel_job import Client, Response, detail, item, page
from tests.test_live_carousel_job import MemoryStore, NOW
from tests.test_live_favorites_store import MemoryGit


def reel(identity, stamp='2026-10-20T12:00:00+0000', **fields):
    return item(identity, stamp, kind='VIDEO', media_product_type='REELS',
                permalink=f'https://www.instagram.com/reel/code{identity}/', **fields)


def test_reels_history_resumes_while_recent_updates_and_only_explicit_reels_are_saved():
    store = MemoryStore()
    clock = lambda: NOW
    client = Client(page([reel(1)], after='new_cursor'),
                    page([reel(1), reel(2, '2026-08-01T12:00:00+0000',
                                      like_count=0, view_count=57,
                                      thumbnail_url='https://scontent.cdninstagram.com/cover.jpg'),
                          item(3, kind='VIDEO'), item(4, kind='VIDEO', media_product_type='FEED'),
                          detail(5), reel(6, '2026-05-01T12:00:00+0000')], after='history_cursor'))
    collect_reels(store, client, token='test', account_id='123', max_requests=2, clock=clock)
    assert set(store.items) == {'1', '2'}
    assert store.rows[0]['checkpoint']['after'] == 'new_cursor'
    assert store.rows[0]['history_checkpoint']['after'] == 'history_cursor'
    assert store.items['1']['views'] is None
    assert store.items['2']['views'] == 57
    assert store.items['2']['likes'] == 0 and store.items['2']['comments'] is None
    assert store.items['2']['thumbnail_url'] == 'https://scontent.cdninstagram.com/cover.jpg'

    client = Client(page([]), page([reel(7, '2026-07-20T12:00:00+0000')]))
    collect_reels(store, client, token='test', account_id='123', max_requests=2, clock=clock)
    assert '.after(new_cursor)' in client.calls[0][2]['fields']
    assert '.after(history_cursor)' in client.calls[1][2]['fields']
    assert store.rows[0]['history_status'] == 'complete'
    assert store.rows[0]['last_checked_at'] == NOW.isoformat()
    assert store.rows[0]['next_check_at'] == (NOW + timedelta(hours=1)).isoformat()
    assert set(store.items) == {'1', '2', '7'}


def test_live_reels_and_carousel_share_one_graph_page_for_same_author_and_cursor():
    client = Client(page([reel(1), detail(2)]))
    requests = MetaPages(client)
    reels, carousels = MemoryStore(), MemoryStore()
    options = {'token': 'test', 'account_id': '123', 'max_requests': 2, 'clock': lambda: NOW}
    collect_reels(reels, requests, **options)
    collect_carousels(carousels, requests, **options)
    assert requests.requests == len(client.calls) == 1
    assert set(reels.items) == {'1'}
    assert set(carousels.items) == {'2'}
    assert reels.rows[0]['followers'] == 321 and 'followers' not in reels.items['1']
    assert 'followers' not in carousels.rows[0] and carousels.items['2']['followers'] == 321
    assert 'media_product_type,view_count' in client.calls[0][2]['fields']


def test_empty_reels_page_updates_author_and_retry_preserves_known_followers():
    class ConcurrentGit(MemoryGit):
        def save(self, state, sha):
            if self.conflicts:
                self.conflicts = 0
                self.state['authors'][0].update(followers=999, followers_checked_at=(NOW + timedelta(hours=2)).isoformat())
                raise Conflict()
            return super().save(state, sha)

    git = ConcurrentGit()
    git.state['authors'] = git.state['authors'][:1]
    options = {'token': 'test', 'account_id': '123', 'max_requests': 1}
    collect_reels(WorkerStore(git), Client(page([reel(1)], followers=120)), clock=lambda: NOW, **options)
    assert git.state['authors'][0]['followers'] == 120
    assert 'followers' not in git.state['items'][0]

    later = NOW + timedelta(hours=1)
    collect_reels(WorkerStore(git), Client(page([], followers=450)), clock=lambda: later, **options)
    assert git.state['authors'][0]['followers'] == 450

    git.conflicts = 1
    git.state['authors'][0]['next_check_at'] = None
    collect_reels(WorkerStore(git), Client(page([], followers=460)), clock=lambda: later, **options)
    assert git.state['authors'][0]['followers'] == 999

    git.state['authors'][0]['next_check_at'] = None
    collect_reels(WorkerStore(git), Client(page([reel(1)], followers=None)), clock=lambda: later, **options)
    assert git.state['authors'][0]['followers'] == 999
    assert 'followers' not in git.state['items'][0]


def test_extended_error_does_not_pollute_carousel_response():
    client = Client(Response({'error': {'code': 100}}, 400), page([detail(2)]), page([detail(2)]))
    requests = MetaPages(client)
    reels, carousels = MemoryStore(), MemoryStore()
    options = {'token': 'test', 'account_id': '123', 'max_requests': 1, 'clock': lambda: NOW}
    collect_reels(reels, requests, **options)
    collect_carousels(carousels, requests, **options)
    assert requests.requests == len(client.calls) == 2
    assert reels.rows[0]['status'] == 'unavailable'
    assert set(carousels.items) == {'2'}
    assert 'media_product_type' not in client.calls[-1][2]['fields']


def test_reels_store_isolates_data_branch_and_rejects_carousels():
    calls = []

    def handle(request):
        calls.append(request)
        if request.method == 'GET':
            assert LiveReelsStore.branch in str(request.url)
            return httpx.Response(404)
        payload = json.loads(request.content)
        if request.url.path.endswith('/git/trees'):
            assert {entry['path'] for entry in payload['tree']} == {'state.json', 'vercel.json', '.live-reels-data'}
            assert json.loads(payload['tree'][1]['content']) == {'git': {'deploymentEnabled': False}}
            return httpx.Response(201, json={'sha': 'tree'})
        if request.url.path.endswith('/git/commits'):
            return httpx.Response(201, json={'sha': 'new'})
        assert payload['ref'] == 'refs/heads/' + LiveReelsStore.branch
        return httpx.Response(201, json={})

    with httpx.Client(transport=httpx.MockTransport(handle)) as client:
        store = LiveReelsStore(client, 'dummy')
        state, sha = store.load()
        assert [row['username'] for row in state['authors']] == list(DEFAULT_AUTHORS)
        assert store.read_state()['items'] == []
        raw = detail(1)
        state['items'] = [dict(raw, username=DEFAULT_AUTHORS[0])]
        with pytest.raises(ValueError, match='тип карточки'):
            store.save(state, sha)
        state['items'][0]['media_type'] = 'VIDEO'
        state['items'][0]['media_product_type'] = 'REELS'
        with pytest.raises(ValueError, match='тип карточки'):
            LiveFavoritesStore(client, 'dummy').save(state, sha)
        assert store.save(state, sha) == 'new'


def test_non_json_throttle_pauses_other_queue_and_next_session(monkeypatch):
    from app.workers import carousel_favorites
    from tests.test_live_favorites_store import MemoryGit

    class RateLimitedResponse(Response):
        def json(self):
            raise ValueError('Ответ прокси без JSON')

    favorites, reels = MemoryGit(), MemoryGit()
    favorites.remaining = reels.remaining = None
    monkeypatch.setattr(carousel_favorites, 'LiveFavoritesStore', lambda *args: favorites)
    monkeypatch.setattr(carousel_favorites, 'LiveReelsStore', lambda *args: reels)
    client = Client(RateLimitedResponse(None, status=429, headers={'retry-after': '1800'}))
    options = {'token': 'test', 'account_id': '123'}
    assert carousel_favorites.collect(client, 'dummy', **options) == 0
    assert reels.state['meta_cooldown_reason'] == 'meta_rate_limit'
    assert len(client.calls) == 1
    assert favorites.writes == 0

    client = Client()
    assert carousel_favorites.collect(client, 'dummy', **options) == 0
    assert not client.calls


def test_unsupported_view_count_retries_without_losing_reels_or_request_reuse():
    fields_error = Response({'error': {'code': 100,
        'message': 'Tried accessing nonexisting field (view_count) on node type (IGMedia)'}}, 400)
    client = Client(fields_error, page([reel(1), detail(2)]))
    requests = MetaPages(client)
    reels, carousels = MemoryStore(), MemoryStore()
    options = {'token': 'test', 'account_id': '123', 'max_requests': 2, 'clock': lambda: NOW}
    collect_reels(reels, requests, **options)
    collect_carousels(carousels, requests, **options)
    assert requests.requests == len(client.calls) == 2
    assert 'view_count' in client.calls[0][2]['fields']
    assert 'view_count' not in client.calls[1][2]['fields']
    assert 'media_product_type' in client.calls[1][2]['fields']
    assert reels.items['1']['views'] is None
    assert set(carousels.items) == {'2'}
