import { useState } from 'react'
import useReelThumbnail from '../hooks/useReelThumbnail'
import { canEmbedInstagram } from '../lib/utils'

export function InstagramMedia({ shortcode, username, mediaUrl, loading }) {
  const [failedMedia, setFailedMedia] = useState(null)

  if (mediaUrl && mediaUrl !== failedMedia) return (
    <video
      className="vembed"
      src={mediaUrl}
      aria-label={`Видео @${username}`}
      controls
      autoPlay
      playsInline
      onError={() => setFailedMedia(mediaUrl)}
    />
  )

  if (!canEmbedInstagram(shortcode)) return null

  return (
    <iframe
      className="vembed"
      src={`https://www.instagram.com/p/${shortcode}/embed/`}
      title={`Публикация @${username}`}
      loading={loading}
      allow="autoplay; encrypted-media; picture-in-picture"
      allowFullScreen
      scrolling="no"
    />
  )
}

export default function InstagramPlayer({ shortcode, permalink, username, thumbnail, thumbnailFallback, type, viewsLabel, mediaUrl }) {
  const [playing, setPlaying] = useState(false)
  const preview = useReelThumbnail(thumbnail, thumbnailFallback)
  const canPlay = mediaUrl || canEmbedInstagram(shortcode)

  if (playing && canPlay) return (
    <div className="vembed-wrap">
      <div className="vbar">
        <button className="vcollapse" type="button" onClick={() => setPlaying(false)}>↩ свернуть</button>
        <a href={permalink} target="_blank" rel="noopener noreferrer">открыть в Instagram ↗</a>
      </div>
      <InstagramMedia shortcode={shortcode} username={username} mediaUrl={mediaUrl} loading="lazy" />
    </div>
  )

  return (
    <div className="vpreview">
      <div className="vprev">
        {preview.src && (
          <img key={preview.src} className="vprev-thumb" src={preview.src} alt="" onError={preview.onError} />
        )}
        {type && <span className="vtag">
          <span className={`tag ${type === 'reel' ? 't-reel' : type === 'tv' ? 't-tv' : 't-post'}`}>{type}</span>
        </span>}
        {canPlay && (
          <button className="vplay" type="button" onClick={() => setPlaying(true)} aria-label="Смотреть здесь">
            <span className="play-btn" />
          </button>
        )}
        <span className="vlabel">
          @{username} · {viewsLabel === '—' ? 'просмотры —' : `${viewsLabel} просмотров`}
        </span>
      </div>
      <a className="vopen" href={permalink} target="_blank" rel="noopener noreferrer">открыть ↗</a>
    </div>
  )
}
