import { useState } from 'react'

export default function useReelThumbnail(primary, fallback) {
  const [failed, setFailed] = useState([])
  const src = [primary, fallback].find(url => url && !failed.includes(url))

  function onError() {
    setFailed(current => current.includes(src) ? current : [...current, src])
  }

  return { src, onError }
}
