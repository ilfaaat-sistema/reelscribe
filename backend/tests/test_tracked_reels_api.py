from copy import deepcopy

import pytest
from fastapi.testclient import TestClient

from app.api import carousel_favorites, tracked_reels
from app.main import app
from app.radar.live_favorites_store import Conflict, initial_state

URL = '/api/radar/tracked-reels'


class FakeStore:
    def __init__(self):
        self.state = initial_state()
        self.conflict = False
        self.writes = 0

    def load(self):
        return self.read_state(), self.writes

    def read_state(self):
        return deepcopy(self.state)

    def save(self, state, expected_sha):
        assert expected_sha == self.writes
        if self.conflict:
            self.conflict = False
            self.state['authors'][0]['status'] = 'updated'
            raise Conflict()
        self.writes += 1
        self.state = deepcopy(state)


@pytest.fixture
def api(monkeypatch):
    reels, carousels = FakeStore(), FakeStore()
    monkeypatch.setattr(tracked_reels, '_store', lambda client: reels)
    monkeypatch.setattr(carousel_favorites, '_store', lambda client: carousels)
    return TestClient(app), reels, carousels


def test_feed_filters_active_authors_sorts_before_pagination_and_projects_public_fields(api):
    client, reels, _ = api
    alice, bob, inactive, other = reels.state['authors']
    alice.update(history_status='collecting', history_checkpoint={'cursor': 'private'},
                 last_checked_at='2026-12-02T12:00:00Z')
    inactive['active'] = False
    reels.state['items'] = [
        dict(id='1', username=alice['username'], timestamp='2026-11-30T23:00:00Z'),
        dict(id='2', username=bob['username'], timestamp='2026-12-01T06:00:00+03:00'),
        dict(id='3', username=alice['username'], timestamp='2026-12-01T02:00:00Z', views=0, likes=42,
             shortcode='short', permalink='https://www.instagram.com/reel/short/?igsh=share', checkpoint='private',
             media_url='https://scontent.cdninstagram.com/clip.mp4?expires=123',
             thumbnail_url='https://cdninstagram.com.attacker.test/cover.jpg'),
        dict(id='4', username=inactive['username'], timestamp='2026-12-02T10:00:00Z'),
    ]
    response = client.get(URL)
    assert response.status_code == 200
    assert [item['id'] for item in response.json()['items']] == ['2', '3', '1']

    page = client.get(URL, params={'author': '@' + alice['username'].upper(), 'offset': 0, 'limit': 1}).json()
    assert page['total'] == 2
    assert page['items'] == [{
        'id': '3', 'username': alice['username'], 'timestamp': '2026-12-01T02:00:00Z',
        'shortcode': 'short', 'caption': None, 'permalink': 'https://www.instagram.com/reel/short/',
        'media_url': 'https://scontent.cdninstagram.com/clip.mp4?expires=123',
        'thumbnail_url': None, 'views': 0, 'likes': 42, 'comments': None, 'followers': 34_058,
    }]
    assert [row['username'] for row in page['authors']] == [alice['username'], bob['username'], other['username']]
    assert page['authors'][0]['last_checked_at'] == '2026-12-02T12:00:00Z'
    assert page['authors'][0]['history_status'] == 'collecting'
    assert 'history_checkpoint' not in page['authors'][0]
    assert client.get(URL, params={'author': alice['username'], 'offset': 1}).json()['items'][0]['id'] == '1'
    assert client.get(URL, params={'author': inactive['username']}).json()['total'] == 0


def test_followers_use_latest_author_count_for_every_reel_in_old_state(api):
    client, reels, _ = api
    first, second, third, fourth = reels.state['authors']
    reels.state['authors'].append(dict(first, username='unknown'))
    common = {'timestamp': '2026-12-02T00:00:00Z'}
    reels.state['items'] = [
        dict(common, id='1', username=first['username']),
        dict(common, id='2', username=first['username'], followers=314),
        dict(common, id='3', username=second['username']),
        dict(common, id='4', username=third['username']),
        dict(common, id='5', username=fourth['username']),
        dict(common, id='6', username='unknown'),
    ]
    items = client.get(URL).json()['items']
    assert [row['followers'] for row in items] == [34_058, 34_058, 1_091_936, 296_971, 5_380, None]

    first.update(followers=35_000, followers_checked_at='2026-12-02T07:00:00Z')
    second.update(followers=1_000_000, followers_checked_at='2026-12-02T06:08:28.000000+00:00')
    items = client.get(URL).json()['items']
    assert [row['followers'] for row in items] == [35_000, 35_000, 1_091_936, 296_971, 5_380, None]


def test_add_remove_reactivate_preserves_history_and_keeps_carousels_separate(api):
    client, reels, carousels = api
    reels.conflict = True
    added = client.post(URL + '/authors', json={'profile': 'https://www.instagram.com/New.Author/?igsh=share'})
    assert added.status_code == 201
    assert added.json()['username'] == 'new.author'
    assert added.json()['history_status'] == 'pending'
    assert reels.state['authors'][0]['status'] == 'updated'
    assert client.post(URL + '/authors', json={'profile': '@new.author'}).status_code == 201
    assert reels.writes == 1
    generation = reels.state['authors'][-1]['tracking_generation']
    reels.state['items'].append({'id': '1', 'username': 'new.author', 'timestamp': '2026-12-02T00:00:00Z'})

    assert client.delete(URL + '/authors/NEW.AUTHOR').status_code == 204
    assert client.delete(URL + '/authors/new.author').status_code == 204
    assert client.get(URL).json()['total'] == 0
    assert len(reels.state['items']) == 1 and reels.writes == 2
    assert client.post(URL + '/authors', json={'profile': 'new.author'}).json()['status'] == 'pending'
    assert reels.state['authors'][-1]['tracking_generation'] != generation
    assert client.get(URL).json()['total'] == 1
    assert carousels.writes == 0 and len(carousels.state['authors']) == 4
    favorites = client.get('/api/radar/carousels/favorites').json()['authors']
    assert [row['username'] for row in favorites] == [row['username'] for row in initial_state()['authors']]


def test_invalid_profile_and_pagination_leave_state_untouched(api):
    client, reels, _ = api
    for profile in ('https://instagram.com.evil.test/alice', 'https://@instagram.com/alice',
                    'https://instagram.com:/alice', 'https://instagram.com/reel/abc'):
        assert client.post(URL + '/authors', json={'profile': profile}).status_code == 422
    assert client.get(URL, params={'offset': -1}).status_code == 422
    assert client.get(URL, params={'limit': 201}).status_code == 422
    assert client.delete(URL + '/authors/reel').status_code == 422
    assert reels.writes == 0
