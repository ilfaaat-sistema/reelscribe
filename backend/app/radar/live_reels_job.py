"""Сбор Reels профессиональных профилей через Business Discovery."""
from app.radar import live_carousel_job
from app.radar.activity_job import _stamp
from app.radar.carousel_job import DETAIL_FIELDS, _caption, _count, _media_url, _permalink

REEL_FIELDS = DETAIL_FIELDS + ',media_product_type,view_count'


def reel_item(raw, username, _followers, collected_at, start, end):
    if (not isinstance(raw, dict) or raw.get('media_type') != 'VIDEO'
            or raw.get('media_product_type') != 'REELS'):
        return None
    identity = raw.get('id')
    stamp = _stamp(raw.get('timestamp'))
    if not isinstance(identity, str) or not identity or not stamp or not start <= stamp < end:
        return None
    permalink, shortcode = _permalink(raw.get('permalink'))
    caption, _ = _caption(raw.get('caption'))
    return {
        'id': identity, 'username': username, 'timestamp': stamp.isoformat(),
        'shortcode': shortcode, 'caption': caption, 'permalink': permalink,
        'media_type': 'VIDEO', 'media_product_type': 'REELS',
        'thumbnail_url': _media_url(raw.get('thumbnail_url')),
        'media_url': _media_url(raw.get('media_url')),
        'likes': _count(raw.get('like_count')), 'comments': _count(raw.get('comments_count')),
        'views': _count(raw.get('view_count')), 'collected_at': collected_at,
    }


def run(store, client, **kwargs):
    return live_carousel_job.run(store, client, media_fields=REEL_FIELDS, parse_item=reel_item,
                                 track_followers=True, **kwargs)
