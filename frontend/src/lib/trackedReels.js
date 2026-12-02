const sortFields = new Set(['timestamp', 'username', 'views', 'likes', 'comments', 'like_pct', 'comment_pct'])

export function readReelSort(params) {
  const field = params.get('sort')
  if (field === 'performance') return { sort: 'timestamp', order: 'desc' }
  return {
    sort: sortFields.has(field) ? field : 'timestamp',
    order: params.get('order') === 'asc' ? 'asc' : 'desc',
  }
}

export function nextReelSort(current, field) {
  const order = current.sort === field
    ? (current.order === 'asc' ? 'desc' : 'asc')
    : (field === 'username' ? 'asc' : 'desc')
  return { sort: field, order, page: '' }
}

const ratioNumber = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 })

export function normLevel(norm) {
  if (!Number.isFinite(norm?.ratio) || norm.ratio < 0 || !(norm.median > 0) || !(norm.n >= 5)) return 'unavailable'
  if (norm.n < 10) return 'limited'
  return norm.ratio >= 3 ? 'viral' : 'ready'
}

export function formatNormRatio(ratio) {
  return ratio > 0 && ratio < 0.01 ? '<0,01×' : `${ratioNumber.format(ratio)}×`
}
