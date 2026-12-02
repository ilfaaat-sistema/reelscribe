import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import Drawer from '../components/CarouselDrawer'
import CarouselCard from '../components/CarouselCard'
import CarouselNoteEditor from '../components/CarouselNoteEditor'
import useCarouselNotes from '../hooks/useCarouselNotes'
import { CAROUSEL_RANGE_KEYS, carouselPeriod, carouselRangeDraft, validateCarouselRanges, favoriteFilterEnabled, isLiveCarouselPeriod, toggleFavoriteFilter } from '../api/carouselFilters'
import useHiddenAuthors from '../hooks/useHiddenAuthors'
import { FAVORITES_IMPORT_KEY, readFavoriteAuthors, getFavoriteAuthors, addFavoriteAuthor, removeFavoriteAuthor } from '../api/favoriteAuthors'
import useSelectedCarousels from '../hooks/useSelectedCarousels'
import useCarouselFeed from '../hooks/useCarouselFeed'
import CarouselCoverTranslation from '../components/CarouselCoverTranslation'
import './carousels.css'

const numberFormat = new Intl.NumberFormat('ru-RU')
const plural = new Intl.PluralRules('ru-RU')
const carouselNoun = { one: 'карусель', few: 'карусели', many: 'каруселей', other: 'каруселей' }
const dateFormat = new Intl.DateTimeFormat('ru-RU', {
  timeZone: 'Europe/Moscow', day: 'numeric', month: 'short', year: 'numeric',
  hour: '2-digit', minute: '2-digit',
})
const periodDateFormat = new Intl.DateTimeFormat('ru-RU', {
  timeZone: 'Europe/Moscow', day: 'numeric', month: 'long', year: 'numeric',
})
const SORTS = new Set(['timestamp', 'likes', 'comments'])
const ORDER_LABELS = {
  timestamp: { desc: 'Сначала новые', asc: 'Сначала старые' },
  likes: { desc: 'Сначала больше лайков', asc: 'Сначала меньше лайков' },
  comments: { desc: 'Сначала больше комментариев', asc: 'Сначала меньше комментариев' },
}
const CYRILLIC = { а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh', з: 'z', и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'kh', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'shch', ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya' }
const searchName = value => String(value || '').trim().replace(/^@/, '').toLowerCase().replace(/[а-яё]/g, letter => CYRILLIC[letter])
const STATUS_LABELS = {
  running: 'Сбор продолжается', cooldown: 'Ожидание лимита Meta', finished: 'Обход авторов завершён',
  failed: 'Сбор прерван', authentication_required: 'Нужна проверка авторизации Meta',
  permissions_or_request_error: 'Нужна проверка доступа Meta',
}
const FAVORITE_STATUS = { pending: 'Ожидает', queued: 'Ожидает', collecting: 'Собирается', running: 'Собирается', updated: 'Обновлено', finished: 'Обновлено', cooldown: 'Пауза Meta', meta_pause: 'Пауза Meta', meta_paused: 'Пауза Meta', unavailable: 'Недоступен', error: 'Ошибка', failed: 'Ошибка' }
const ACTIVE_STATUSES = new Set(['running', 'cooldown'])

function count(value) {
  return value == null || !Number.isFinite(Number(value)) ? '—' : numberFormat.format(Number(value))
}

function date(value) {
  if (!value) return '—'
  const parsed = new Date(value)
  return Number.isNaN(parsed.valueOf()) ? '—' : dateFormat.format(parsed)
}

function safeAuthorsReturn(value) {
  if (typeof value !== 'string' || !value.startsWith('/') || value.startsWith('//')) return null
  try {
    const url = new URL(value, window.location.origin)
    return url.origin === window.location.origin && url.pathname === '/radar'
      ? url.pathname + url.search
      : null
  } catch { return null }
}


export default function Carousels() {
  const location = useLocation()
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const pageRef = useRef(null)
  const authorInputRef = useRef(null)
  const restoreScroll = useRef(null)
  const sentinelRef = useRef(null)
  const hidden = useHiddenAuthors()
  const [favorites, setFavorites] = useState({ authors: [] })
  const selected = useSelectedCarousels()
  const notes = useCarouselNotes(selected)
  const [favoriteRows, setFavoriteRows] = useState([])
  const [favoriteLoading, setFavoriteLoading] = useState(true)
  const [favoriteBusy, setFavoriteBusy] = useState(false)
  const [favoriteError, setFavoriteError] = useState('')
  const [favoriteNotice, setFavoriteNotice] = useState('')
  const [profileDraft, setProfileDraft] = useState('')
  const [favoritesExpanded, setFavoritesExpanded] = useState(false)
  const [filtersExpanded, setFiltersExpanded] = useState(false)
  const [legacy] = useState(() => readFavoriteAuthors())
  const [importDone, setImportDone] = useState(() => { try { return localStorage.getItem(FAVORITES_IMPORT_KEY) === '1' } catch { return false } })
  const applyFavorites = useCallback(rows => {
    setFavoriteRows(rows)
    setFavorites(current => {
      const authors = rows.map(row => row.username)
      return JSON.stringify(current.authors) === JSON.stringify(authors) ? current : { authors }
    })
  }, [])
  const syncFavorites = useCallback(async signal => {
    try {
      const result = await getFavoriteAuthors(signal)
      applyFavorites(result.authors)
      setFavoriteError('')
    } catch (e) { if (e.name !== 'AbortError') setFavoriteError(e.message) }
    finally { if (!signal?.aborted) setFavoriteLoading(false) }
  }, [applyFavorites])
  useEffect(() => {
    const controller = new AbortController()
    syncFavorites(controller.signal)
    const timer = setInterval(() => syncFavorites(controller.signal), 30000)
    const onFocus = () => syncFavorites(controller.signal)
    window.addEventListener('focus', onFocus)
    return () => { controller.abort(); clearInterval(timer); window.removeEventListener('focus', onFocus) }
  }, [syncFavorites])
  const [lastHidden, setLastHidden] = useState(null)
  const [searchDraft, setSearchDraft] = useState('')
  const [searchFocused, setSearchFocused] = useState(false)
  const [searchError, setSearchError] = useState('')
  const excludedAuthors = useMemo(() => hidden.authors.map(item => item.username), [hidden.authors])
  const excluded = useMemo(() => new Set(excludedAuthors), [excludedAuthors])

  const author = searchParams.get('author')?.trim() || ''
  useEffect(() => { setSearchDraft(''); setSearchFocused(false); setSearchError('') }, [author])
  const period = carouselPeriod(searchParams)
  const rangeKey = JSON.stringify(carouselRangeDraft(searchParams))
  const [rangeDraft, setRangeDraft] = useState(() => carouselRangeDraft(searchParams))
  const [rangeError, setRangeError] = useState('')
  useEffect(() => { setRangeDraft(JSON.parse(rangeKey)); setRangeError('') }, [rangeKey])
  const ranges = useMemo(() => {
    const draft = JSON.parse(rangeKey)
    return Object.fromEntries(CAROUSEL_RANGE_KEYS.map(key => [key, key.startsWith('date_') ? (period === 'custom' ? draft[key] || null : null) : draft[key] === '' ? null : Number(draft[key])]))
  }, [rangeKey, period])
  const favoriteOnly = favoriteFilterEnabled(searchParams)
  const sourceAccount = searchParams.get('source') === 'neyro_set7' ? 'neyro_set7' : null
  const sort = SORTS.has(searchParams.get('sort')) ? searchParams.get('sort') : 'likes'
  const order = searchParams.get('order') === 'asc' ? 'asc' : 'desc'
  const limit = searchParams.get('limit') === '100' ? 100 : 50
  const detailId = searchParams.get('id')
  const includeAuthors = !isLiveCarouselPeriod(period) && favoriteOnly ? favorites.authors : null
  const listParams = useMemo(() => ({ ...ranges, period, favorites_only: favoriteOnly, author, sort, order, limit, exclude_authors: excludedAuthors, include_authors: includeAuthors, source_account: sourceAccount }), [ranges, period, favoriteOnly, author, sort, order, limit, excludedAuthors, includeAuthors, sourceAccount])
  const { data, loading, error, loadingMore, moreError, loadMore, refresh, hasMore } = useCarouselFeed(listParams)

  useEffect(() => {
    if (!hasMore || loading || loadingMore || error || moreError || !sentinelRef.current || !('IntersectionObserver' in window)) return undefined
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) loadMore()
    }, { root: pageRef.current, rootMargin: '600px 0px' })
    observer.observe(sentinelRef.current)
    return () => observer.disconnect()
  }, [hasMore, loading, loadingMore, error, moreError, loadMore])

  useEffect(() => {
    if (!loading && data && restoreScroll.current != null) {
      if (pageRef.current) pageRef.current.scrollTop = restoreScroll.current
      restoreScroll.current = null
    }
  }, [data, loading])

  useEffect(() => {
    if (!loading && data && Number.isFinite(location.state?.carouselScrollTop)) {
      if (pageRef.current) pageRef.current.scrollTop = location.state.carouselScrollTop
      navigate(location.pathname + location.search, { replace: true, state: { ...location.state, carouselScrollTop: null } })
    }
  }, [data, loading, location.pathname, location.search, location.state, navigate])

  const updateQuery = useCallback((changes) => {
    const next = new URLSearchParams(location.search)
    if (!next.has('period') && carouselPeriod(next) === '4m') next.set('period', '4m')
    Object.entries(changes).forEach(([key, value]) => {
      if (value == null || value === '') next.delete(key)
      else next.set(key, String(value))
    })
    navigate({ pathname: location.pathname, search: `?${next}` }, { state: location.state })
  }, [location.pathname, location.search, location.state, navigate])

  const changePage = changes => {
    updateQuery(changes)
    pageRef.current?.scrollTo({ top: 0, behavior: 'instant' })
  }

  const applyRanges = event => {
    event.preventDefault()
    const customDates = Boolean(rangeDraft.date_from || rangeDraft.date_to || period === 'custom')
    const result = validateCarouselRanges(rangeDraft, customDates)
    setRangeError(result.error)
    if (result.error) return
    changePage({ ...result.values, ...(customDates ? { period: 'custom' } : {}), id: null, offset: 0 })
  }
  const searchTerm = searchName(searchDraft)
  const profiles = (data?.profiles || []).filter(profile => {
    const name = profile.username?.toLowerCase()
    return name && !excluded.has(name) && (!includeAuthors || includeAuthors.includes(name))
  })
  const exactAuthor = searchTerm && profiles.find(profile => profile.username?.toLowerCase() === searchTerm)
  const searchMatches = searchTerm
    ? [exactAuthor, ...profiles.filter(profile => profile !== exactAuthor && profile.username?.toLowerCase().includes(searchTerm))].filter(Boolean).slice(0, 6)
    : profiles.slice(0, 6)
  const hasAuthorOptions = searchMatches.length > 0 || Boolean(author)
  const chooseAuthor = username => {
    authorInputRef.current?.focus({ preventScroll: true })
    setSearchDraft('')
    setSearchFocused(false)
    setSearchError('')
    changePage({ author: username || null, id: null, offset: 0 })
  }
  const chooseFavoriteAuthor = username => {
    setSearchDraft('')
    setSearchFocused(false)
    setSearchError('')
    restoreScroll.current = pageRef.current?.scrollTop || 0
    updateQuery({ author: username || null, favorite: '1', id: null, offset: 0 })
  }
  const toggleAllFavorites = () => {
    setSearchDraft('')
    setSearchFocused(false)
    setSearchError('')
    restoreScroll.current = pageRef.current?.scrollTop || 0
    updateQuery(toggleFavoriteFilter(searchParams))
  }
  const submitAuthor = event => {
    event.preventDefault()
    if (!searchTerm) { chooseAuthor(null); return }
    if (exactAuthor || searchMatches.length === 1) chooseAuthor((exactAuthor || searchMatches[0]).username)
    else if (searchMatches.length) setSearchFocused(true)
    else setSearchError('Автор не найден в сохранённой истории.')
  }

  const changeHidden = async (username, hide) => {
    const scrollTop = pageRef.current?.scrollTop || 0
    if (await hidden.setHidden(username, hide)) {
      restoreScroll.current = scrollTop
      setLastHidden(hide ? username : null)
      updateQuery({ offset: 0, id: null })
    }
  }

  const changeFavorite = async (username, forceAdd = false) => {
    if (favoriteBusy || favoriteLoading) return false
    setFavoriteBusy(true)
    setFavoriteError('')
    setFavoriteNotice('')
    try {
      if (!forceAdd && favorites.authors.includes(username.toLowerCase())) {
        await removeFavoriteAuthor(username)
        const rows = favoriteRows.filter(row => row.username !== username.toLowerCase())
        applyFavorites(rows)
        setFavoriteNotice(`@${username} убран из общего списка.`)
      } else {
        const row = await addFavoriteAuthor(forceAdd ? username : '@' + username)
        applyFavorites([...favoriteRows.filter(item => item.username !== row.username), row])
        setFavoriteNotice(`@${row.username} сохранён. Статус сбора показан в списке.`)
      }
      refresh()
      return true
    } catch (e) { setFavoriteError(e.message); return false }
    finally { setFavoriteBusy(false) }
  }
  const submitFavorite = async event => {
    event.preventDefault()
    if (await changeFavorite(profileDraft, true)) setProfileDraft('')
  }
  const legacyCandidates = legacy.authors.filter(username => !favorites.authors.includes(username))
  const importLegacy = async () => {
    if (favoriteBusy) return
    setFavoriteBusy(true)
    try {
      for (const username of legacyCandidates) await addFavoriteAuthor('@' + username)
      await syncFavorites()
      localStorage.setItem(FAVORITES_IMPORT_KEY, '1')
      setImportDone(true)
      setFavoriteNotice('Локальное избранное перенесено. Резервная копия в браузере сохранена.')
      refresh()
    } catch (e) { await syncFavorites(); setFavoriteError(e.message) }
    finally { setFavoriteBusy(false) }
  }

  const changeSelected = (item, event) => notes.toggle(item, selectedPeriod || period || '14d', event)

  const backPath = safeAuthorsReturn(location.state?.authorsReturnTo)
  const backToRadar = () => navigate(backPath || '/radar', {
    state: backPath ? { authorsScrollTop: location.state?.authorsScrollTop } : undefined,
  })
  const total = Number.isFinite(Number(data?.total)) && data?.total != null ? Number(data.total) : null
  const selectedPeriod = period || (data?.start_date === '2026-10-06' ? 'archive14d' : data ? '7d' : null)
  const coverage = data?.coverage
  const collection = data?.collection
  const checked = collection?.checked
  const target = collection?.target
  const profile = author && data?.profiles?.find(p => p.username?.toLowerCase() === author.toLowerCase())
  const authorCount = profile?.carousels
  const allAuthorsLabel = favoriteOnly ? 'Все отслеживаемые' : 'Все авторы'
  const archiveMode = selectedPeriod === 'archive14d' && !favoriteOnly && !author && !sourceAccount
  const showCollection = collection && !(isLiveCarouselPeriod(selectedPeriod) && !favoriteOnly)
  const activeFilters = Number(period === 'custom') + Number(Boolean(sourceAccount))
    + Number(ranges.min_likes != null || ranges.max_likes != null)
    + Number(ranges.min_comments != null || ranges.max_comments != null)
    + Number(excludedAuthors.length > 0)
  const isPartial = coverage?.status === 'partial' || (collection && collection.status !== 'finished')
  const authorUnknown = author && authorCount == null
  const items = (hidden.loading ? [] : data?.items || []).filter(item => !excluded.has(item.username?.toLowerCase()))
  const listItem = items.find(item => String(item.id) === detailId)
  const selectedIds = new Set(selected.items.map(item => item.id))

  const selectedPath = `/radar/carousels/selected?${new URLSearchParams({ returnTo: location.pathname + location.search })}`
  const coverageNotice = showCollection && collection.status !== 'finished'
    ? (STATUS_LABELS[collection.status] || 'Статус сбора неизвестен')
    : ((coverage?.status === 'partial' || collection?.review_required > 0) ? 'Неполное покрытие' : '')

  return <main className="carousels-page carousels-compact" ref={pageRef}>
    <div className="carousels-content">
      <button className="carousels-back" type="button" onClick={backToRadar}>← {backPath ? 'К каталогу авторов' : 'Радар'}</button>
      <div className="carousels-heading">
        <div>
          <h1>Карусели</h1>
          <p>{data?.start_date && data?.end_date ? `${periodDateFormat.format(new Date(`${data.start_date}T12:00:00+03:00`))} — ${periodDateFormat.format(new Date(`${data.end_date}T12:00:00+03:00`))} · МСК` : error ? 'Даты периода недоступны' : 'Период загружается…'}</p>
        </div>
        {(author || sourceAccount) && <button type="button" className="carousels-all" onClick={() => changePage({ author: null, source: null, offset: 0 })}>Сбросить автора и источник</button>}
      </div>

      <div className="carousels-summary">
        <div className="carousels-compact-stats" aria-live="polite">
          <strong>{authorUnknown ? '—' : count(total)} {carouselNoun[plural.select(total)]}</strong>
          {authorUnknown && <span>{isPartial ? 'Данные автора ещё не получены' : 'Данные автора недоступны'}</span>}
          {showCollection && checked != null && target != null && <span>Проверено {count(checked)} из {count(target)} авторов</span>}
          {data?.collected_at && <span>Обновлено {date(data.collected_at)} МСК</span>}
          {coverageNotice && <strong className="carousels-coverage-notice">{coverageNotice}</strong>}
        </div>
        {(coverage || showCollection || data?.collected_at) && <details className="carousels-coverage-details">
          <summary>Границы истории</summary>
          <div className="carousels-coverage">
            {coverage && <span>Подтверждено у {count(coverage.complete_authors)} из {count(coverage.total_authors)} авторов. Доступные даты {coverage.available_from || '—'} — {coverage.available_to || '—'}.</span>}
            {coverage?.status === 'partial' && <span>Список может пополняться. За выбранный период могут быть другие публикации.</span>}
            {showCollection && ACTIVE_STATUSES.has(collection.status) && <span>Список и счётчики обновляются по мере сбора.</span>}
            {showCollection && collection.cooldown_until && <span>Продолжение после {date(collection.cooldown_until)} МСК.</span>}
            {showCollection && collection.review_required > 0 && <span>Требуется проверка у {count(collection.review_required)} авторов.</span>}
            {selectedPeriod === 'archive14d' && <span>19 октября — неполный день. Показан найденный минимум.</span>}
            {data?.collected_at && <span>Фильтры используют результаты последнего сбора.</span>}
            {isLiveCarouselPeriod(selectedPeriod) && !favoriteOnly && <span>Показаны уже собранные карусели за текущее окно.</span>}
          </div>
        </details>}
        <button type="button" className="carousels-reload" onClick={() => { refresh(); syncFavorites() }} disabled={loading}>Обновить</button>
      </div>

      <div className="carousels-controls carousels-compact-toolbar">
        <label>Период
          <select aria-label="Период каруселей" value={archiveMode ? 'archive-all' : selectedPeriod || ''} onChange={event => {
            const value = event.target.value
            if (value === 'archive-all') {
              changePage({ period: 'archive14d', favorite: '0', author: null, source: null, id: null, offset: 0, date_from: null, date_to: null })
              return
            }
            if (value === 'custom') {
              changePage({ period: value, date_from: data.start_date, date_to: data.end_date, id: null, offset: 0 })
              setFiltersExpanded(true)
              return
            }
            changePage({ period: value, date_from: null, date_to: null, id: null, offset: 0 })
          }}>
            {!selectedPeriod && <option value="">Автоматически</option>}
            <option value="7d">7 дней · 13–19 октября</option>
            <option value="14d">Последние 14 дней</option>
            <option value="30d">Последние 30 дней</option>
            <option value="4m">Последние 4 месяца</option>
            <option value="custom" disabled={!data?.start_date || !data?.end_date}>Произвольные даты</option>
            {selectedPeriod === 'archive14d' && !archiveMode && <option value="archive14d">Архив · 6–19 октября</option>}
            <option value="archive-all">Архив · {count(selectedPeriod === 'archive14d' ? (collection?.target ?? 586) : 586)} авторов</option>
          </select>
        </label>
        <div className="carousels-compact-author">
          <label id="carousels-author-status" htmlFor="carousels-author-input">{author ? `Автор @${author.replace(/^@/, '')}` : allAuthorsLabel}</label>
          <form className="carousels-author-search" onSubmit={submitAuthor}
            onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setSearchFocused(false) }}
            onKeyDown={event => {
              if (event.key === 'Escape' && searchFocused) { event.stopPropagation(); setSearchFocused(false) }
            }}>
            <input ref={authorInputRef} id="carousels-author-input" aria-label="Поиск автора" aria-describedby="carousels-author-status"
              placeholder="Ник автора" autoComplete="off" value={searchDraft}
              onFocus={() => setSearchFocused(true)} onClick={() => setSearchFocused(true)}
              onKeyDown={event => {
                if (event.key === 'ArrowDown' && hasAuthorOptions) {
                  event.preventDefault()
                  if (searchFocused) event.currentTarget.form?.querySelector('.carousels-author-options button')?.focus()
                  else setSearchFocused(true)
                }
              }}
              onChange={event => { setSearchDraft(event.target.value); setSearchError(''); setSearchFocused(true) }} />
            {(searchDraft || author) && <button type="button" aria-label="Очистить поиск автора" onClick={() => chooseAuthor(null)}>×</button>}
            <button type="submit" aria-label="Найти автора">⌕</button>
            {searchFocused && hasAuthorOptions && <div className="carousels-author-options" role="group" aria-label="Доступные авторы">
              {author && <button type="button" onClick={() => chooseAuthor(null)}>Все авторы</button>}
              {searchMatches.map(profile => <button key={profile.username} type="button"
                aria-pressed={author.toLowerCase().replace(/^@/, '') === profile.username.toLowerCase()}
                onClick={() => chooseAuthor(profile.username)}>@{profile.username}</button>)}
            </div>}
            {searchError && <span className="carousels-author-search-error" role="alert">{searchError}</span>}
          </form>
        </div>
        <label>Сортировка
          <select value={`${sort}:${order}`} onChange={event => {
            const [nextSort, nextOrder] = event.target.value.split(':')
            changePage({ sort: nextSort, order: nextOrder, offset: 0 })
          }}>
            {Object.entries(ORDER_LABELS).flatMap(([key, orders]) => Object.entries(orders).map(([direction, label]) =>
              <option key={`${key}:${direction}`} value={`${key}:${direction}`}>{label}</option>))}
          </select>
        </label>
        <div className="carousels-compact-actions">
          <button type="button" className="carousels-all" aria-expanded={filtersExpanded} aria-controls="carousels-filter-content"
            onClick={() => setFiltersExpanded(value => !value)}>Фильтры{activeFilters > 0 ? ` (${activeFilters})` : ''}</button>
          <button type="button" className="carousels-all" aria-expanded={favoritesExpanded} aria-controls="carousels-favorites-content"
            onClick={() => setFavoritesExpanded(value => !value)}>
            Отслеживаемые авторы ({favoriteLoading ? '…' : count(favorites.authors.length)}){favoriteError && !favoritesExpanded && <span className="carousels-coverage-notice"> · Ошибка</span>}
          </button>
          <Link className="carousels-all" to={selectedPath} onClick={event => {
            if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
            event.preventDefault()
            navigate(selectedPath, { state: { carouselScrollTop: pageRef.current?.scrollTop || 0 } })
          }}>Отобранные ({selected.loading ? '…' : count(selected.items.length)})</Link>
        </div>
      </div>
      {selected.error && <p className="carousels-error" role="alert">{selected.error}<button type="button" onClick={selected.refresh}>Повторить</button></p>}

      <section id="carousels-filter-content" className="carousels-filter-panel" hidden={!filtersExpanded}>
        <div className="carousels-filter-sources">
          <label className="carousels-filter-source">
            <input type="checkbox" checked={favoriteOnly} onChange={event => changePage({ favorite: event.target.checked ? '1' : '0', offset: 0 })} />
            Только отслеживаемые
          </label>
          <label className="carousels-filter-source">
            <input type="checkbox" checked={sourceAccount === 'neyro_set7'} onChange={event => changePage({ source: event.target.checked ? 'neyro_set7' : null, offset: 0 })} />
            Только NEYRO_SET7
          </label>
        </div>
        <form className="carousels-range-form" onSubmit={applyRanges} noValidate>
          <fieldset><legend>Даты публикации · Москва</legend>
            <label>С<input type="date" aria-label="Дата с" value={rangeDraft.date_from} onChange={event => setRangeDraft(value => ({ ...value, date_from: event.target.value }))} /></label>
            <label>По<input type="date" aria-label="Дата по" value={rangeDraft.date_to} onChange={event => setRangeDraft(value => ({ ...value, date_to: event.target.value }))} /></label>
          </fieldset>
          {[['likes', 'Лайки'], ['comments', 'Комментарии']].map(([key, title]) => <fieldset key={key}><legend>{title}</legend>
            {['min', 'max'].map((bound, index) => <label key={bound}>{index ? 'До' : 'От'}<input type="number" min="0" step="1" inputMode="numeric" aria-label={`${title} ${index ? 'до' : 'от'}`} placeholder="Любое" value={rangeDraft[`${bound}_${key}`]} onChange={event => setRangeDraft(value => ({ ...value, [`${bound}_${key}`]: event.target.value }))} /></label>)}
          </fieldset>)}
          <div className="carousels-range-actions"><button type="submit">Применить фильтры</button>
            <button type="button" onClick={() => { setRangeError(''); setRangeDraft(Object.fromEntries(CAROUSEL_RANGE_KEYS.map(key => [key, '']))); changePage({ ...Object.fromEntries(CAROUSEL_RANGE_KEYS.map(key => [key, null])), period: period === 'custom' ? '4m' : period, id: null, offset: 0 }) }}>Сбросить диапазоны</button></div>
          {rangeError && <p className="carousels-range-error" role="alert">{rangeError}</p>}
        </form>
        <details className="carousels-hidden-list">
          <summary>Скрытые авторы ({hidden.authors.length})</summary>
          <p className="carousels-muted">Общий список на всех устройствах.</p>
          {hidden.loading ? <p role="status">Загружаем общий список…</p> : hidden.authors.length ? <ul>{hidden.authors.map(item => <li key={item.username}>
            <span>@{item.username}</span><small>{date(item.hidden_at)}</small>
            <button type="button" disabled={hidden.loading || hidden.busy.has(item.username)} onClick={() => changeHidden(item.username, false)}>Вернуть в сетку</button>
          </li>)}</ul> : <p className="carousels-muted">Скрытых авторов пока нет.</p>}
        </details>
      </section>

      <section id="carousels-favorites-content" className="carousels-favorites-list" aria-label="Отслеживаемые авторы" hidden={!favoritesExpanded}>
        <button type="button" className={`carousels-favorites-reset${favoriteOnly && !author ? ' is-active' : ''}`}
          aria-pressed={favoriteOnly && !author} onClick={toggleAllFavorites}>Все избранные</button>
        <p className="carousels-muted">Общий список на всех устройствах. Сбор новых авторов начинается автоматически; доступны публичные профессиональные профили.</p>
        <form className="carousels-profile-form" onSubmit={submitFavorite}>
          <label htmlFor="favorite-profile">Ссылка на профиль Instagram или @username</label>
          <div><input id="favorite-profile" type="text" inputMode="url" autoCapitalize="none" autoCorrect="off" spellCheck={false} autoComplete="off"
            placeholder="https://www.instagram.com/username/" value={profileDraft} onChange={event => setProfileDraft(event.target.value)} />
          <button type="submit" disabled={favoriteBusy || favoriteLoading || !profileDraft.trim()}>Добавить</button></div>
        </form>
        {favoriteLoading ? <p role="status">Загружаем общий список…</p> : favoriteRows.length ? <ul>{favoriteRows.map(row => <li key={row.username}
          className={author.toLowerCase().replace(/^@/, '') === row.username ? 'is-active' : undefined}>
          <button type="button" className="carousels-favorite-filter"
            aria-pressed={author.toLowerCase().replace(/^@/, '') === row.username}
            aria-label={`Показать карусели @${row.username}`} onClick={() => chooseFavoriteAuthor(row.username)}>
            <span>@{row.username}</span><small>{FAVORITE_STATUS[row.status] || 'Ожидает'}{row.last_checked_at ? ` · ${date(row.last_checked_at)} МСК` : ' · ещё не проверен'}</small>{row.error && <small>{row.error}</small>}{row.history_status && <small>История: {({ pending: 'ожидает загрузки', queued: 'в очереди', running: 'загружается', collecting: 'загружается', complete: 'покрытие подтверждено', partial: 'частично', cooldown: 'пауза API', unavailable: 'профиль недоступен', error: 'ошибка', failed: 'ошибка' })[row.history_status] || 'статус уточняется'}{row.history_from ? ` · ${date(row.history_from)} — ${date(row.history_to)}` : ''}</small>}{row.history_error && <small>{row.history_error}</small>}
          </button>
          <button type="button" disabled={favoriteBusy} onClick={() => changeFavorite(row.username)} aria-label={`Убрать @${row.username} из избранного`}>Убрать</button>
        </li>)}</ul> : <p>Список пуст. Вставьте ссылку на профиль выше.</p>}
        {!favoriteLoading && !importDone && legacyCandidates.length > 0 && <details>
          <summary>Перенести избранное из этого браузера ({legacyCandidates.length})</summary>
          <p>{legacyCandidates.map(username => '@' + username).join(', ')}</p>
          <button type="button" disabled={favoriteBusy} onClick={importLegacy}>Перенести в общий список</button>
          <p>Локальная резервная копия сохранится.</p>
        </details>}
        {legacy.error && <p role="alert">{legacy.error}</p>}
        {favoriteNotice && <p role="status">{favoriteNotice}</p>}
        {favoriteError && <p className="carousels-error" role="alert">{favoriteError}<button type="button" onClick={() => syncFavorites()}>Повторить</button></p>}
      </section>

      {hidden.warning && <p className="carousels-error" role="alert">{hidden.warning}</p>}
      {hidden.error && <p className="carousels-error" role="alert">{hidden.error}<button type="button" onClick={hidden.refresh}>Повторить</button></p>}
      {lastHidden && <div className="carousels-hide-notice" role="status">Автор @{lastHidden} скрыт.
        <button type="button" disabled={hidden.loading || hidden.busy.has(lastHidden.toLowerCase())} onClick={() => changeHidden(lastHidden, false)}>Отменить</button>
      </div>}
      {author && excluded.has(author.toLowerCase().replace(/^@/, '')) && <div className="carousels-hide-notice">
        Автор @{author.replace(/^@/, '')} в списке скрытых.
        <button type="button" disabled={hidden.loading || hidden.busy.has(author.toLowerCase().replace(/^@/, ''))} onClick={() => changeHidden(author, false)}>Вернуть в сетку</button>
      </div>}

      {error && <div className="carousels-error" role="alert">{error}<button type="button" onClick={refresh}>Повторить</button></div>}
      {(hidden.loading || (loading && !data)) && <p className="carousels-loading" role="status">Загружаем карусели…</p>}
      {!hidden.loading && !loading && !error && !items.length && <p className="carousels-empty">{isLiveCarouselPeriod(period) && favoriteOnly ? favoriteLoading ? 'Проверяем общий список избранных…' : !favorites.authors.length ? 'Добавьте профиль в общий список избранных.' : data?.coverage?.status === 'partial' ? 'История загружена не полностью. За выбранные даты и с этими фильтрами пока ничего не найдено; результат может пополниться.' : 'Авторы проверены. За выбранный период и с текущими фильтрами каруселей нет.' : favoriteOnly && !favorites.authors.length ? 'Список избранных авторов пуст. Добавьте авторов звёздой на карточках.' : authorUnknown ? 'Данные каруселей этого автора пока недоступны.' : 'Каруселей по выбранному фильтру пока нет.'}</p>}
      {!!items.length && <div className="carousels-grid">
        {items.map(item => <div className="carousels-tile" key={item.id}><CarouselCard item={item} onOpen={() => updateQuery({ id: item.id, period: selectedPeriod })}
          coverContent={<CarouselCoverTranslation id={item.id} period={selectedPeriod} rootRef={pageRef} />} /><button type="button" className={`carousels-select${selectedIds.has(String(item.id)) ? ' is-selected' : ''}`}
          disabled={selected.loading || selected.busy.has(String(item.id))}
          aria-pressed={selectedIds.has(String(item.id))}
          aria-label={selectedIds.has(String(item.id)) ? `Убрать карусель @${item.username} из отобранных` : `Отобрать карусель @${item.username}`}
          title={selectedIds.has(String(item.id)) ? 'Убрать карусель из отобранных' : 'Отобрать карусель'}
          onClick={event => changeSelected(item, event)}><span aria-hidden="true">{selectedIds.has(String(item.id)) ? '♥' : '♡'}</span>
        </button><button type="button" className="carousels-hide-author"
          aria-label={`Скрыть автора @${item.username}`} title={`Скрыть все карусели @${item.username}`}
          disabled={hidden.loading || hidden.busy.has(item.username?.toLowerCase())} onClick={() => changeHidden(item.username, true)}>
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="M3 3l18 18M10.6 10.6a2 2 0 002.8 2.8M9.2 4.5A10 10 0 0112 4c5.5 0 9.5 8 9.5 8a19 19 0 01-3.1 4.3M6 6a21 21 0 00-3.5 6s4 8 9.5 8a10 10 0 005-1.4" /></svg>
        </button><button type="button" className={`carousels-favorite-author${favorites.authors.includes(item.username?.toLowerCase()) ? ' is-favorite' : ''}`}
          aria-pressed={favorites.authors.includes(item.username?.toLowerCase())}
          aria-label={favorites.authors.includes(item.username?.toLowerCase()) ? `Убрать @${item.username} из избранного` : `Добавить @${item.username} в избранное`}
          title={favorites.authors.includes(item.username?.toLowerCase()) ? 'Убрать из избранного' : 'Добавить в избранное'}
          disabled={favoriteBusy || favoriteLoading} onClick={() => changeFavorite(item.username)}>
          <span aria-hidden="true">{favorites.authors.includes(item.username?.toLowerCase()) ? '★' : '☆'}</span>
        </button>{selectedIds.has(String(item.id)) && <button className={`carousels-note-button${selected.items.find(entry => entry.id === String(item.id))?.note ? ' has-note' : ''}`} type="button"
          aria-label={`Заметка к карусели @${item.username}`} title="Заметка к карусели"
          onClick={event => notes.open(selected.items.find(entry => entry.id === String(item.id)), event)}>✎</button>}</div>)}
      </div>}

      {data && <div className="carousels-feed-end" ref={sentinelRef} aria-live="polite">
        <span>{count(items.length)} / {count(total)}</span>
        <label className="carousels-batch-size">Подгружать по
          <select value={limit} onChange={event => changePage({ limit: event.target.value, offset: 0 })}>
            <option value="50">50</option>
            <option value="100">100</option>
          </select>
        </label>
        {loadingMore && <span role="status">Загружаем следующие карусели…</span>}
        {moreError && <p role="alert">{moreError}</p>}
        {hasMore && <button type="button" onClick={loadMore} disabled={loading || loadingMore}>
          {moreError ? 'Повторить загрузку' : 'Загрузить ещё'}
        </button>}
        {!hasMore && !loading && !error && !moreError && items.length > 0 && <span>Все найденные карусели показаны</span>}
      </div>}
    </div>
    {notes.notice && <p className="carousels-note-notice" role="status">{notes.notice}</p>}
    {notes.editor && <CarouselNoteEditor key={`note-${notes.editor.item.id}`} {...notes.editor} onSave={notes.save} onClose={notes.close} />}
    {detailId && <Drawer period={selectedPeriod} key={`${period || 'auto'}-${detailId}`} id={detailId} listItem={listItem} excluded={excluded} selected={selectedIds.has(String(detailId))} selectionBusy={selected.loading || selected.busy.has(String(detailId))} onToggleSelection={changeSelected} noteItem={selected.items.find(entry => entry.id === String(detailId))} onEditNote={notes.open} onClose={() => updateQuery({ id: null })} />}
  </main>
}
