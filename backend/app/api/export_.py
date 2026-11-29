from __future__ import annotations

import csv
import io
import json
from typing import Annotated, Literal, Optional
from uuid import UUID

import openpyxl
from fastapi import APIRouter, HTTPException, Query
from fastapi.responses import Response, StreamingResponse

from app.api.reel_sources import SourceScope, filter_sources, source_embed
from app.core.db import get_db

router = APIRouter(tags=["export"])

_PAGE = 1000              # размер страницы PostgREST — его же дефолтный максимум
_MAX_EXPORT_ROWS = 5000   # предел на один файл: у Vercel жёсткий лимит 4.5 МБ на тело ответа

_RU = {
    'shortcode': 'Код',
    'url': 'Ссылка',
    'type': 'Тип',
    'caption': 'Текст поста',
    'caption_ru': 'Текст поста (рус.)',
    'caption_lang': 'Язык подписи',
    'author_handle': 'Автор',
    'author_followers': 'Подписчики',
    'views': 'Просмотры',
    'likes': 'Лайки',
    'comments': 'Комменты',
    'posted_at': 'Дата',
    'er': 'Залётность',
    'lpf': 'Лайки/подп %',
    'cpf': 'Комм/подп %',
    'eng': 'Вовлечённость %',
    'language': 'Язык',
    'status': 'Статус',
    'transcript': 'Расшифровка',
    'transcript_ru': 'Расшифровка RU',
    'note': 'Заметка',
    'accounts': 'Аккаунт(ы)',
    'folders': 'Папка(и)',
    'source_direct': 'Директ',
}


def _fetch(
    ids: Optional[list[UUID]],
    session: Optional[UUID] = None,
    author: Optional[str] = None,
    account: Optional[str] = None,
    folder: Optional[str] = None,
    min_views: Optional[int] = None,
    min_er: Optional[float] = None,
    filt: str = 'all',
    q: Optional[str] = None,
    sort: str = 'created_at',
    desc: bool = True,
    source_scope: SourceScope | None = None,
) -> list[dict]:
    from app.api.reels import _SORT_MAP, _search_reel_ids

    db = get_db()
    # Явный список рилсов сохраняет все метки источников.
    sources_part = source_embed(None, None, None) if ids else source_embed(source_scope, account, folder)
    query = db.table('reels').select(
        f'*, transcripts(text, text_ru, status, language), reel_notes(note), {sources_part}'
    )
    query = query.order(_SORT_MAP.get(sort, 'created_at'), desc=desc, nullsfirst=False)
    if ids:
        query = query.in_('id', [str(i) for i in ids])
    else:
        if session:
            jobs = db.table('jobs').select('reel_id').eq('session_id', str(session)).execute()
            reel_ids = [j['reel_id'] for j in jobs.data]
            if not reel_ids:
                return []
            query = query.in_('id', reel_ids)
        if author:
            query = query.eq('author_handle', author)
        query = filter_sources(query, source_scope, account, folder)
        if source_scope == 'personal':
            query = query.order('id')
            if q:
                match_ids = _search_reel_ids(db, q)
                if not match_ids:
                    return []
                query = query.in_('id', list(match_ids))
                q = None
        if min_views is not None:
            query = query.gte('views', min_views)
        if min_er is not None:
            query = query.gte('er', min_er)
        if filt == 'viral':
            query = query.gte('er', 5)

    # Постранично: без range() PostgREST молча отдаёт только первую страницу (~1000 строк),
    # и пользователь получал бы обрезанный файл, считая, что выгрузил всё.
    rows: list[dict] = []
    page = 0
    while True:
        chunk = query.range(page * _PAGE, (page + 1) * _PAGE - 1).execute().data
        rows.extend(chunk)
        if len(chunk) < _PAGE:
            break
        page += 1
        if len(rows) > _MAX_EXPORT_ROWS:
            # Молча не режем: у Vercel жёсткий лимит 4.5 МБ на тело ответа, и обрезанная
            # выгрузка хуже честной ошибки — пользователь бы о потере не узнал.
            raise HTTPException(
                status_code=413,
                detail=f'Слишком большая выгрузка: больше {_MAX_EXPORT_ROWS} рилсов. '
                       f'Сузь выборку — выгрузи одну сессию, конкретного автора или '
                       f'отметь нужные рилсы галочками.',
            )

    # пост-фильтры по статусу транскрипта и поиску (как в /api/reels)
    out: list[dict] = []
    for r in rows:
        t = (r.get('transcripts') or [{}])[0]
        st = t.get('status')
        if filt == 'done' and st != 'done':
            continue
        if filt == 'failed' and st != 'failed':
            continue
        if q:
            needle = q.lower()
            hay = ' '.join(str(x or '') for x in (r.get('caption'), t.get('text'), t.get('text_ru'))).lower()
            if needle not in hay:
                continue
        out.append(r)
    return out


def _to_flat(r: dict, lang: str) -> dict:
    t = (r.get('transcripts') or [{}])[0]
    note_list = r.get('reel_notes') or []
    note = note_list[0].get('note', '') if note_list else ''
    sources = r.get('reel_sources') or []
    accounts = sorted({s['account'] for s in sources if s.get('account')})
    folders = sorted({s['name'] for s in sources if s.get('kind') == 'folder' and s.get('name')})
    from_direct = any(s.get('kind') == 'direct' for s in sources)
    row = {
        'shortcode': r.get('shortcode', ''),
        'url': r.get('url', ''),
        'type': r.get('type', ''),
        'caption': r.get('caption', ''),
        'caption_ru': r.get('caption_ru', ''),
        'caption_lang': r.get('caption_lang', ''),
        'author_handle': r.get('author_handle', ''),
        'author_followers': r.get('author_followers', ''),
        'views': r.get('views', ''),
        'likes': r.get('likes', ''),
        'comments': r.get('comments', ''),
        'posted_at': str(r.get('posted_at') or ''),
        'er': r.get('er', ''),
        'lpf': r.get('lpf', ''),
        'cpf': r.get('cpf', ''),
        'eng': r.get('eng', ''),
        'language': t.get('language', ''),
        'status': t.get('status', ''),
        'note': note,
        'accounts': ', '.join(accounts),
        'folders': ', '.join(folders),
        'source_direct': 'Директ' if from_direct else '',
    }
    if lang == 'orig':
        row['transcript'] = t.get('text', '')
    elif lang == 'ru':
        row['transcript'] = t.get('text_ru') or t.get('text', '')
    else:
        row['transcript'] = t.get('text', '')
        row['transcript_ru'] = t.get('text_ru', '')
    return row


@router.get("/export")
async def export_reels(
    format: Annotated[Literal["csv", "xlsx", "json", "md"], Query()] = "csv",  # noqa: A002
    lang: Annotated[Literal["orig", "ru", "both"], Query()] = "ru",
    scope: Annotated[Literal["all", "selected"], Query()] = "all",
    ids: Optional[list[UUID]] = Query(None),
    session: Optional[UUID] = Query(None),
    q: Optional[str] = Query(None),
    filter: Annotated[str, Query()] = "all",  # noqa: A002
    author: Optional[str] = Query(None),
    account: Optional[str] = Query(None),
    folder: Optional[str] = Query(None),
    source_scope: Annotated[SourceScope | None, Query()] = None,
    min_views: Optional[int] = Query(None),
    min_er: Optional[float] = Query(None),
    sort: Annotated[str, Query()] = "created_at",
    direction: Annotated[str, Query(alias="dir")] = "desc",
) -> Response:
    rows = _fetch(
        ids if scope == 'selected' else None,
        session=session, author=author, account=account, folder=folder,
        min_views=min_views, min_er=min_er,
        filt=filter, q=q,
        sort=sort, desc=direction.lower() != 'asc',
        source_scope=source_scope,
    )

    if format == 'csv':
        return _as_csv(rows, lang)
    if format == 'xlsx':
        return _as_xlsx(rows, lang)
    if format == 'json':
        return _as_json(rows, lang)
    raise HTTPException(501, f"формат {format} ещё не реализован")


def _as_csv(rows: list[dict], lang: str) -> StreamingResponse:
    fields = list(_to_flat({}, lang).keys())
    buf = io.StringIO()
    writer = csv.DictWriter(buf, fieldnames=fields)
    writer.writerow({f: _RU.get(f, f) for f in fields})
    for r in rows:
        writer.writerow(_to_flat(r, lang))
    return StreamingResponse(
        iter([buf.getvalue()]),
        media_type='text/csv; charset=utf-8',
        headers={'Content-Disposition': 'attachment; filename="reelscribe.csv"'},
    )


def _as_xlsx(rows: list[dict], lang: str) -> Response:
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = 'ReelScribe'
    fields = list(_to_flat({}, lang).keys())
    header_fill = openpyxl.styles.PatternFill('solid', fgColor='1a1a2e')
    header_font = openpyxl.styles.Font(bold=True, color='FFFFFF')
    ws.append([_RU.get(f, f) for f in fields])
    for cell in ws[1]:
        cell.fill = header_fill
        cell.font = header_font
    for r in rows:
        flat = _to_flat(r, lang)
        ws.append([flat.get(f, '') for f in fields])
    # авто-ширина колонок
    for col in ws.columns:
        max_len = max((len(str(c.value or '')) for c in col), default=10)
        ws.column_dimensions[col[0].column_letter].width = min(max_len + 2, 60)
    buf = io.BytesIO()
    wb.save(buf)
    buf.seek(0)
    return Response(
        content=buf.getvalue(),
        media_type='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        headers={'Content-Disposition': 'attachment; filename="reelscribe.xlsx"'},
    )


def _as_json(rows: list[dict], lang: str) -> Response:
    data = [_to_flat(r, lang) for r in rows]
    return Response(
        content=json.dumps(data, ensure_ascii=False, indent=2),
        media_type='application/json',
        headers={'Content-Disposition': 'attachment; filename="reelscribe.json"'},
    )
