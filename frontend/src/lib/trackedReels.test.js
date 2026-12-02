import assert from 'node:assert/strict'
import test from 'node:test'
import { formatNormRatio, nextReelSort, normLevel, readReelSort } from './trackedReels.js'

test('Новая числовая сортировка начинается с убывания и сбрасывает страницу', () => {
  const current = readReelSort(new URLSearchParams('view=table&author=someone&page=2'))
  assert.deepEqual(current, { sort: 'timestamp', order: 'desc' })
  for (const field of ['views', 'likes', 'comments', 'like_pct', 'comment_pct']) {
    const next = nextReelSort(current, field)
    assert.deepEqual(next, { sort: field, order: 'desc', page: '' })
    assert.deepEqual(nextReelSort(next, field), { sort: field, order: 'asc', page: '' })
  }
  assert.deepEqual(readReelSort(new URLSearchParams('sort=likes&order=asc')), { sort: 'likes', order: 'asc' })
  assert.deepEqual(readReelSort(new URLSearchParams('sort=invalid&order=invalid')), current)
})

test('Старая сортировка по норме автора открывает таблицу от новых к старым', () => {
  for (const order of ['asc', 'desc']) {
    assert.deepEqual(readReelSort(new URLSearchParams(`view=table&sort=performance&order=${order}`)),
      { sort: 'timestamp', order: 'desc' })
  }
  assert.deepEqual(readReelSort(new URLSearchParams('view=table&sort=comments&order=asc')),
    { sort: 'comments', order: 'asc' })
})

test('Залёт требует кратности не меньше трёх и не меньше десяти сравнений', () => {
  assert.equal(normLevel({ ratio: 3, median: 40, n: 10 }), 'viral')
  assert.equal(normLevel({ ratio: 8, median: 40, n: 9 }), 'limited')
  assert.equal(normLevel({ ratio: 8, median: 40, n: 5 }), 'limited')
  assert.equal(normLevel({ ratio: 2.9, median: 40, n: 10 }), 'ready')
  assert.equal(normLevel({ ratio: 0, median: 40, n: 10 }), 'ready')
  assert.equal(normLevel({ ratio: 3, median: 40, n: 4 }), 'unavailable')
  assert.equal(normLevel({ ratio: 3, median: 0, n: 10 }), 'unavailable')
  assert.equal(normLevel(null), 'unavailable')
  assert.equal(formatNormRatio(4.2), '4,2×')
})
