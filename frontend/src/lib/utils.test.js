import assert from 'node:assert/strict'
import test from 'node:test'
import { formatFollowerPercent } from './utils.js'

const nbsp = '\u00a0'

test('Лайки и комментарии делятся на число подписчиков', () => {
  const followers = 10_000
  assert.equal(formatFollowerPercent(200, followers), `2${nbsp}%`)
  assert.equal(formatFollowerPercent(37, followers), `0,37${nbsp}%`)
  assert.equal(formatFollowerPercent(26, 3600), `0,72${nbsp}%`)
})

test('Нулевые и отсутствующие данные различаются', () => {
  assert.equal(formatFollowerPercent(0, 10_000), `0${nbsp}%`)
  assert.equal(formatFollowerPercent(null, 10_000), '—')
  assert.equal(formatFollowerPercent(10, null), '—')
  assert.equal(formatFollowerPercent(10, 0), '—')
  assert.equal(formatFollowerPercent(0, 0), '—')
})

test('Значения меньше сотой доли процента и выше 100% сохраняют смысл', () => {
  assert.equal(formatFollowerPercent(1, 20_000), `<0,01${nbsp}%`)
  assert.equal(formatFollowerPercent(1, 10_000), `0,01${nbsp}%`)
  assert.equal(formatFollowerPercent(120, 100), `120${nbsp}%`)
})
