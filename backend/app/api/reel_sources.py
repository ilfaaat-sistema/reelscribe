from __future__ import annotations

from typing import Literal

SourceScope = Literal['personal']
PERSONAL_ACCOUNTS = ('ilfaaat_sistema', 'neyro_set7')
_SOURCE_FIELDS = 'account, kind, name'
_PERSONAL_SOURCE_KINDS = 'kind.eq.folder,and(kind.eq.direct,name.eq.Директ)'


def source_embed(scope: SourceScope | None, account: str | None, folder: str | None) -> str:
    join = '!inner' if scope or account or folder else ''
    return f'reel_sources{join}({_SOURCE_FIELDS})'


def filter_sources(query, scope: SourceScope | None, account: str | None, folder: str | None):
    if scope == 'personal':
        # Оба импорта сохранили переписку с меткой «Директ» под своей учёткой.
        query = query.in_('reel_sources.account', PERSONAL_ACCOUNTS).or_(
            _PERSONAL_SOURCE_KINDS, reference_table='reel_sources',
        )
    if account:
        query = query.eq('reel_sources.account', account)
    if folder:
        query = query.eq('reel_sources.name', folder.strip())
    return query
