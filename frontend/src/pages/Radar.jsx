import { useState, useCallback, useEffect } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { getSavedDiscoveryLists } from '../api/radar'
import Feed from './radarTabs/Feed'
import Sources from './radarTabs/Sources'
import OneOff from './radarTabs/OneOff'
import Discovery, { DEFAULT_USERNAME } from './radarTabs/Discovery'
import RefreshBar from './radarTabs/RefreshBar'
import './radar.css'
import './radar-scout.css'

// Вкладка живёт в адресе (?tab=), дефолт feed в адрес не пишется.
// Старые ссылки без tab, но с ключами разового сбора, открывают «Разовый сбор».

const TABS = [
  ['feed', 'Лента'],
  ['sources', 'Источники'],
  ['oneoff', 'Разовый сбор'],
  ['discovery', 'Поиск авторов'],
]
const LEGACY_KEYS = ['accounts', 'period', 'metric', 'sort', 'view', 'buckets', 'reel']

export default function Radar() {
  const [searchParams, setSearchParams] = useSearchParams()
  // refreshKey — «данные в БД изменились» (Лента и Источники перезагружаются),
  // sourcesKey — «набор источников изменился» (RefreshBar перечитывает оценку)
  const [refreshKey, setRefreshKey] = useState(0)
  const [sourcesKey, setSourcesKey] = useState(0)
  const [savedLists, setSavedLists] = useState([])
  const [savedListsError, setSavedListsError] = useState(false)
  const [listsAttempt, setListsAttempt] = useState(0)

  const tabParam = searchParams.get('tab')
  const donor = searchParams.get('donor')?.trim().toLowerCase() || undefined
  const tab = TABS.some(([id]) => id === tabParam)
    ? tabParam
    : LEGACY_KEYS.some(k => searchParams.has(k))
      ? 'oneoff'
      : 'feed'

  const goTab = id => {
    if (id === tab) return
    setSearchParams(id === 'feed' ? {} : { tab: id })
  }

  const onRefreshDone = useCallback(() => setRefreshKey(k => k + 1), [])
  const onSourcesChanged = useCallback(() => setSourcesKey(k => k + 1), [])

  useEffect(() => {
    if (tab !== 'discovery') return
    const controller = new AbortController()
    getSavedDiscoveryLists(controller.signal)
      .then(usernames => {
        if (controller.signal.aborted) return
        setSavedLists(usernames)
        setSavedListsError(false)
      })
      .catch(() => { if (!controller.signal.aborted) setSavedListsError(true) })
    return () => controller.abort()
  }, [tab, listsAttempt])

  const openSavedList = username => {
    if (username === (donor || DEFAULT_USERNAME)) return
    setSearchParams({ tab: 'discovery', donor: username })
  }

  const rememberSavedList = useCallback(username => {
    setSavedLists(previous => previous.includes(username) ? previous : [...previous, username].sort())
  }, [])

  return (
    <div className={tab === 'oneoff' ? 'radar' : 'radar rs-wide-page'}>
      <div className="topbar">
        <div className="logo">Reels <b>Радар</b></div>
        <div className="meta">
          <span>Аналитик рилсов конкурентов</span>
        </div>
      </div>

      <nav className="rs-tabs" aria-label="Разделы Радара">
        <div className="rs-tab-group" role="tablist" aria-label="Вкладки Радара">
          {TABS.map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              className={`rs-tab${tab === id ? ' on' : ''}`}
              aria-selected={tab === id}
              onClick={() => goTab(id)}
            >
              {label}
            </button>
          ))}
        </div>
        <Link to="/radar/reels" className="rs-tab">Reels авторов</Link>
      </nav>

      {(tab === 'feed' || tab === 'sources') && <RefreshBar sourcesKey={sourcesKey} onDone={onRefreshDone} />}

      {tab === 'feed' && <Feed refreshKey={refreshKey} />}
      {tab === 'sources' && <Sources refreshKey={refreshKey} onChanged={onSourcesChanged} />}
      {tab === 'oneoff' && <OneOff />}
      {tab === 'discovery' && <Discovery
        key={donor}
        donor={donor}
        savedLists={savedLists}
        savedListsError={savedListsError}
        onRetrySavedLists={() => setListsAttempt(attempt => attempt + 1)}
        onOpenSavedList={openSavedList}
        onSavedList={rememberSavedList}
        onSourcesChanged={onSourcesChanged}
      />}
    </div>
  )
}
