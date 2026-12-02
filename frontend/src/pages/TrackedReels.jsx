import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { addTrackedReelsAuthor, getTrackedReels, removeTrackedReelsAuthor } from '../api/radar'
import { thumbUrl } from '../api/client'
import InstagramPlayer, { InstagramMedia } from '../components/InstagramPlayer'
import { canEmbedInstagram } from '../lib/utils'
import useReelThumbnail from '../hooks/useReelThumbnail'
import './carousels.css'
import './tracked-reels.css'

const PAGE_SIZE = 24
const number = new Intl.NumberFormat('ru-RU')
const ratioNumber = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 })
const dates = new Intl.DateTimeFormat('ru-RU', {
  timeZone: 'Europe/Moscow', day: 'numeric', month: 'short', year: 'numeric',
})
const checks = new Intl.DateTimeFormat('ru-RU', {
  timeZone: 'Europe/Moscow', dateStyle: 'short', timeStyle: 'short',
})
const metrics = [
  ['views', 'Просмотры', '👁'],
  ['likes', 'Лайки', '♥'],
  ['comments', 'Комментарии', '◌'],
]
const statuses = {
  pending: 'Ожидает проверки',
  collecting: 'Идёт проверка',
  checking: 'Идёт проверка',
  updated: 'Проверено',
  error: 'Ошибка проверки',
  unavailable: 'Профиль недоступен',
  meta_paused: 'Пауза Meta',
}
const historyStatuses = {
  pending: 'История в очереди',
  collecting: 'Загружается история',
  complete: 'История загружена',
  error: 'Ошибка загрузки истории',
  unavailable: 'История недоступна',
}
const count = value => value == null ? '—' : number.format(value)
const date = (value, formatter = dates) =>
  value && Number.isFinite(Date.parse(value)) ? formatter.format(new Date(value)) : '—'

function formatFollowerRatio(followers, reactions) {
  if (!Number.isFinite(followers) || followers < 0 || !Number.isFinite(reactions) || reactions <= 0) return '—'
  const ratio = followers / reactions
  return ratio > 0 && ratio < 0.01 ? '<0,01' : ratioNumber.format(ratio)
}

function FollowerRatios({ item, id }) {
  return (
    <span className="tracked-reel-follower-ratios" id={id}>
      <span><span>Подписчиков на 1 лайк</span> <b>{formatFollowerRatio(item.followers, item.likes)}</b></span>
      <span><span>Подписчиков на 1 комментарий</span> <b>{formatFollowerRatio(item.followers, item.comments)}</b></span>
    </span>
  )
}

function Cover({ item, large }) {
  const fallback = item.shortcode && thumbUrl(item.shortcode, large ? 'm' : 't')
  const { src, onError } = useReelThumbnail(item.thumbnail_url, fallback)
  if (large) return (
    <span className="carousels-cover">
      {src
        ? <img key={src} src={src} alt="" loading="lazy" onError={onError} />
        : <span className="carousels-placeholder">Нет обложки</span>}
    </span>
  )
  return src
    ? <img key={src} className="thumbcell" src={src} alt="" loading="lazy" onError={onError} />
    : <span className="thumbcell-empty" />
}

function ReelCard({ item, active, onPlay, onStop, onOpen }) {
  const playRef = useRef(null)
  const stopRef = useRef(null)
  const ratiosId = useId()
  const authorAndDate = `Reel @${item.username} от ${date(item.timestamp)}`
  const canPlay = item.media_url || canEmbedInstagram(item.shortcode)

  function stop() {
    onStop()
    window.requestAnimationFrame(() => playRef.current?.focus({ preventScroll: true }))
  }

  useEffect(() => {
    if (active) stopRef.current?.focus({ preventScroll: true })
  }, [active])

  return (
    <article className="carousels-card tracked-reel-card">
      {active ? (
        <div className="carousels-cover tracked-reel-inline" onKeyDown={event => {
          if (event.key === 'Escape') stop()
        }}>
          <div className="tracked-reel-inline-controls">
            <a href={item.permalink} target="_blank" rel="noopener noreferrer">Instagram ↗</a>
            <button ref={stopRef} type="button" aria-label="Закрыть видео" onClick={stop}>✕</button>
          </div>
          <InstagramMedia shortcode={item.shortcode} username={item.username} mediaUrl={item.media_url} />
        </div>
      ) : (
        <div className="tracked-reel-cover">
          <Cover item={item} large />
          {canPlay && <button ref={playRef} className="play-btn tracked-reel-play" type="button" onClick={onPlay}
            aria-label={`Воспроизвести ${authorAndDate}`} />}
        </div>
      )}
      <button className="carousels-card-info tracked-reel-details" type="button"
        aria-label={`Открыть ${authorAndDate}`} aria-describedby={ratiosId} onClick={event => onOpen(item, event.currentTarget)}>
        {item.caption && <span className="tracked-reels-caption">{item.caption}</span>}
        <strong>@{item.username}</strong>
        <small>{date(item.timestamp)}</small>
        <span className="carousels-card-stats">
          {metrics.map(([key, label, icon]) => <span key={key} title={label} aria-label={`${label} ${count(item[key])}`}>
            <span aria-hidden="true">{icon}</span> {count(item[key])}
          </span>)}
        </span>
        <FollowerRatios item={item} id={ratiosId} />
      </button>
    </article>
  )
}

function ReelCards({ items, onOpen }) {
  const [playingId, setPlayingId] = useState(null)

  return <div className="carousels-grid">
    {items.map(item => (
      <ReelCard key={item.id} item={item} active={playingId === item.id}
        onPlay={() => setPlayingId(item.id)}
        onStop={() => setPlayingId(null)}
        onOpen={(chosen, trigger) => {
          setPlayingId(null)
          onOpen(chosen, trigger)
        }} />
    ))}
  </div>
}

function ReelTable({ items, onOpen }) {
  return <div className="tracked-reels-table">
    <table aria-label="Reels отслеживаемых авторов">
      <thead>
        <tr>
          <th scope="col" className="nos c-thumb">Обложка</th>
          <th scope="col" className="nos">Дата</th>
          <th scope="col" className="nos">Подпись</th>
          <th scope="col" className="nos">Автор</th>
          {metrics.map(([key, label]) => <th scope="col" className="nos" key={key}>{label}</th>)}
        </tr>
      </thead>
      <tbody>
        {items.map(item => (
          <tr key={item.id} className="main" onClick={event => onOpen(item, event.currentTarget.querySelector('button'))}>
            <td>
              <button className="tracked-reels-table-cover" type="button"
                aria-label={`Открыть Reel @${item.username} от ${date(item.timestamp)}`}>
                <Cover item={item} />
              </button>
            </td>
            <td>{date(item.timestamp)}</td>
            <td><span className="tracked-reels-caption">{item.caption || '—'}</span></td>
            <td>@{item.username}</td>
            {metrics.map(([key]) => <td key={key} className="tracked-reels-number">{count(item[key])}</td>)}
          </tr>
        ))}
      </tbody>
    </table>
  </div>
}

function TrackedReelDrawer({ item, onClose }) {
  const closeRef = useRef(null)

  useEffect(() => {
    closeRef.current?.focus()
    function escape(event) {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', escape)
    return () => window.removeEventListener('keydown', escape)
  }, [onClose])

  return <>
    <div className="drawer-back on" onClick={onClose} />
    <section className="drawer on tracked-reels-drawer" role="dialog" aria-modal="true" aria-label={`Reel @${item.username}`}>
      <button ref={closeRef} className="dclose" type="button" aria-label="Закрыть" onClick={onClose}>✕</button>
      <InstagramPlayer
        shortcode={item.shortcode}
        permalink={item.permalink}
        username={item.username}
        thumbnail={item.thumbnail_url}
        thumbnailFallback={item.shortcode && thumbUrl(item.shortcode)}
        mediaUrl={item.media_url}
        type="reel"
        viewsLabel={count(item.views)}
      />
      <div className="dbody">
        <div className="author-row">
          <div className="av" aria-hidden="true">{item.username?.[0]?.toUpperCase()}</div>
          <div>
            <div className="an">@{item.username}</div>
            <div className="af">{date(item.timestamp)} · Подписчики {count(item.followers)}</div>
          </div>
        </div>
        <div className="dmetrics">
          {metrics.map(([key, label, icon]) => <div className="dm" key={key}>
            <div className="dm-ic" aria-hidden="true">{icon}</div>
            <div className="v">{count(item[key])}</div>
            <div className="l">{label}</div>
          </div>)}
        </div>
        <FollowerRatios item={item} />
        {item.caption && <p className="postcard">{item.caption}</p>}
      </div>
    </section>
  </>
}

export default function TrackedReels() {
  const [params, setParams] = useSearchParams()
  const author = params.get('author') || ''
  const requestedPage = Number(params.get('page'))
  const page = Number.isSafeInteger(requestedPage) && requestedPage > 0 && requestedPage <= Math.floor(Number.MAX_SAFE_INTEGER / PAGE_SIZE)
    ? requestedPage : 1
  const view = params.get('view') === 'table' ? 'table' : 'grid'
  const [data, setData] = useState(null)
  const [load, setLoad] = useState({ pending: true })
  const [revision, setRevision] = useState(0)
  const [profile, setProfile] = useState('')
  const [saving, setSaving] = useState(false)
  const [mutationError, setMutationError] = useState('')
  const [selected, setSelected] = useState(null)
  const opener = useRef(null)
  const closeDrawer = useCallback(() => {
    setSelected(null)
    window.requestAnimationFrame(() => opener.current?.focus())
  }, [])

  function openDrawer(item, trigger) {
    opener.current = trigger
    setSelected(item)
  }
  const offset = (page - 1) * PAGE_SIZE
  const authors = data?.authors || []
  const items = data?.items || []
  const pages = Math.max(1, Math.ceil((data?.total || 0) / PAGE_SIZE))

  useEffect(() => {
    const controller = new AbortController()
    setLoad({ pending: true })
    async function read(background = false) {
      try {
        const result = await getTrackedReels({ author, offset, limit: PAGE_SIZE, signal: controller.signal })
        if (controller.signal.aborted) return
        setData(result)
        setLoad({ pending: false })
      } catch (error) {
        if (!controller.signal.aborted && !background) setLoad({ pending: false, error: error.message })
      }
    }
    let refresh
    async function schedule(background) {
      if (!background || !document.hidden) await read(background)
      if (!controller.signal.aborted) {
        refresh = window.setTimeout(() => schedule(true), 60_000)
      }
    }
    schedule(false)
    return () => {
      controller.abort()
      window.clearTimeout(refresh)
    }
  }, [author, offset, revision])

  function changeQuery(changes, replace = false) {
    const next = new URLSearchParams(params)
    Object.entries(changes).forEach(([key, value]) => {
      if (value) next.set(key, value)
      else next.delete(key)
    })
    setParams(next, { replace })
  }

  async function changeAuthor(action, username) {
    setMutationError('')
    setSaving(true)
    try {
      await action()
      if (username && username === author) {
        setParams(current => {
          const next = new URLSearchParams(current)
          if (next.get('author') === username) {
            next.delete('author')
            next.delete('page')
          }
          return next
        }, { replace: true })
      }
      setRevision(value => value + 1)
      if (!username) setProfile('')
    } catch (error) {
      setMutationError(error.message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <main className="carousels-page tracked-reels-page">
      <div className="carousels-content" inert={selected ? true : undefined}>
        <Link to="/radar" className="tracked-reels-back">← Радар</Link>
        <div className="carousels-heading"><h1>Reels авторов</h1></div>
        <div className="carousels-controls tracked-reels-controls">
          <label>
            Автор
            <select value={author} onChange={event => changeQuery({ author: event.target.value, page: '' })}>
              <option value="">Все авторы</option>
              {author && !authors.some(entry => entry.username === author) && <option value={author}>@{author}</option>}
              {authors.map(entry => <option key={entry.username} value={entry.username}>@{entry.username}</option>)}
            </select>
          </label>
          <details className="tracked-reels-authors">
            <summary>Отслеживаемые авторы{data && ` (${authors.length})`}</summary>
            <div className="tracked-reels-author-panel">
              <form className="tracked-reels-add" onSubmit={event => {
                event.preventDefault()
                if (profile.trim() && !saving) changeAuthor(() => addTrackedReelsAuthor(profile.trim()))
              }}>
                <input aria-label="Ник или ссылка Instagram" placeholder="Ник или ссылка Instagram" value={profile}
                  onChange={event => setProfile(event.target.value)} disabled={saving} required />
                <button className="btn sm" type="submit" disabled={saving || !profile.trim()}>Добавить</button>
              </form>
              {mutationError && <p role="alert" className="tracked-reels-mutation-error">{mutationError}</p>}
              {authors.length > 0 && <ul>
                {authors.map(entry => <li key={entry.username}>
                  <div>
                    <strong>@{entry.username}</strong>
                    <span>{statuses[entry.status] || 'Статус проверки неизвестен'} · {historyStatuses[entry.history_status] || 'Статус истории неизвестен'}</span>
                    <span>{entry.last_checked_at ? `Последняя проверка ${date(entry.last_checked_at, checks)} МСК` : 'Последней проверки ещё не было'}</span>
                  </div>
                  <button type="button" disabled={saving} className="btn sm ghost"
                    aria-label={`Перестать отслеживать @${entry.username}`}
                    onClick={() => changeAuthor(() => removeTrackedReelsAuthor(entry.username), entry.username)}>
                    Убрать
                  </button>
                </li>)}
              </ul>}
            </div>
          </details>
          <div className="toggle" role="group" aria-label="Режим просмотра">
            <button type="button" aria-pressed={view === 'grid'} className={view === 'grid' ? 'on' : ''}
              onClick={() => changeQuery({ view: '' })}>▦ Сетка</button>
            <button type="button" aria-pressed={view === 'table'} className={view === 'table' ? 'on' : ''}
              onClick={() => changeQuery({ view: 'table' })}>☰ Таблица</button>
          </div>
        </div>
        <div aria-busy={load.pending}>
          {load.pending && <div className="carousels-loading" role="status">Загрузка Reels…</div>}
          {load.error && <div className="carousels-error" role="alert">
            <span>{load.error}</span>
            <button type="button" onClick={() => setRevision(value => value + 1)}>Повторить</button>
          </div>}
          {!load.pending && !load.error && <>
            {items.length === 0 && <div className="carousels-empty">Здесь пока нет Reels.</div>}
            {items.length > 0 && (view === 'grid'
              ? <ReelCards key={`${author}:${page}`} items={items} onOpen={openDrawer} />
              : <ReelTable items={items} onOpen={openDrawer} />)}
            {(pages > 1 || page > 1) && <nav className="carousels-pagination" aria-label="Страницы Reels">
              <button type="button" disabled={page === 1}
                onClick={() => changeQuery({ page: page > 2 ? Math.min(page - 1, pages) : '' })}>← Назад</button>
              <span>{page} / {pages}</span>
              <button type="button" disabled={page >= pages}
                onClick={() => changeQuery({ page: page + 1 })}>Вперёд →</button>
            </nav>}
          </>}
        </div>
      </div>
      {selected && <TrackedReelDrawer item={selected} onClose={closeDrawer} />}
    </main>
  )
}
