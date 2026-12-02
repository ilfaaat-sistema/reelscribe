import { useState } from 'react'
import { Link } from 'react-router-dom'
import './watch-overview.css'

const collections = [
  {
    title: 'Карусели отслеживаемых авторов',
    period: 'Последние 4 месяца',
    href: '/radar/carousels?period=4m&favorite=1&sort=timestamp&order=desc',
    image: '/watch/carousels.webp',
  },
  {
    title: 'Reels отслеживаемых авторов',
    href: '/radar/reels?sort=timestamp&order=desc',
    image: '/watch/reels.webp',
  },
  {
    title: 'YouTube Радар · Новые видео',
    href: 'http://127.0.0.1:5176/scout/sources',
    caption: 'Открыть на рабочем Mac',
    webHref: 'https://radar-youtube.vercel.app/scout/sources',
    image: '/watch/youtube-new-videos.webp',
  },
]

function CollectionCard({ collection }) {
  const [imageFailed, setImageFailed] = useState(false)
  const internal = collection.href.startsWith('/')
  const content = <>
    <div className="watch-tile-preview" title="Снимок страницы для навигации">
      {imageFailed
        ? <span className="watch-preview-empty">Снимок недоступен</span>
        : <img src={collection.image} alt="" loading="lazy" decoding="async" onError={() => setImageFailed(true)} />}
    </div>
    <div className="watch-tile-caption">
      <div>
        <h2>{collection.title}</h2>
        {(collection.period || collection.caption) && <p>{collection.period || collection.caption}</p>}
      </div>
      <span className="watch-tile-arrow" aria-hidden="true">{internal ? '→' : '↗'}</span>
    </div>
  </>

  if (collection.webHref) {
    return (
      <article className="watch-tile watch-tile-with-web">
        <a className="watch-tile-primary" href={collection.href}>{content}</a>
        <a className="watch-tile-web" href={collection.webHref}>Веб-версия</a>
      </article>
    )
  }

  return internal
    ? <Link className="watch-tile" to={collection.href}>{content}</Link>
    : <a className="watch-tile" href={collection.href}>{content}</a>
}

export default function WatchOverview() {
  return (
    <main className="watch-overview">
      <div className="watch-content">
        <h1>Мои подборки</h1>
        <div className="watch-grid">
          {collections.map(collection => <CollectionCard key={collection.href} collection={collection} />)}
        </div>
      </div>
    </main>
  )
}
