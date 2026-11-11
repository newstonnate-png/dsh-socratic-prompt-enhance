/**
 * Panel-facing contracts that node tests can check, and the limits of what they
 * cannot. Two kinds of check live here:
 *
 *  - BEHAVIOURAL: `parseQuestions` run directly. These prove the parsed data the
 *    panel receives (the fallback `why`, the suggestion bounds, tolerant parsing).
 *  - STRING ASSERTIONS on client.js: these pin the markup classes the panel uses,
 *    because node cannot render CSS. They catch a class being put back on the
 *    wrong line; they do NOT prove the page looks right. Only the manual visual
 *    pass in docs/acceptance.md can do that.
 *
 * Run: node --test test/panel.test.mjs
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { parseQuestions } from '../index.js'

const CLIENT = await readFile(fileURLToPath(new URL('../client.js', import.meta.url)), 'utf8')

/** The line of client.js that renders one needle, or '' when absent. @param {string} needle - text to find. @returns {string} the line. */
function lineWith(needle) {
  return CLIENT.split('\n').find(line => line.includes(needle)) ?? ''
}

// ------------------------------------------- behavioural: the fallback question

test('fallback why does not quote the draft back', () => {
  const phrase = 'Did you guys even did testing on a different prot'
  const [fallback] = parseQuestions('no json here', phrase)
  assert.equal(fallback.why.includes(phrase), false, 'the why line must not repeat the draft')
  assert.equal(fallback.why.includes('Did you guys'), false)
})

test('fallback why does not carry a truncated copy of the draft', () => {
  const draft = 'Distinctive phrase that must not appear, even truncated, in the why line of the fallback question'
  const [fallback] = parseQuestions('garbage', draft)
  assert.equal(fallback.why.includes('Distinctive'), false)
  assert.equal(fallback.why.includes('truncated'), false)
})

test('fallback question still returns exactly one usable question', () => {
  const [fallback] = parseQuestions('garbage', 'anything')
  assert.ok(fallback.question.trim() !== '')
  assert.ok(fallback.why.trim() !== '')
})

// ---------------------------------------------- behavioural: suggestions contract

test('suggestions: at most three kept', () => {
  const [q] = parseQuestions(JSON.stringify([{ question: 'Which?', why: 'x', suggestions: ['a', 'b', 'c', 'd', 'e'] }]), 'd')
  assert.ok(Array.isArray(q.suggestions), 'suggestions present when the model gave them')
  assert.ok(q.suggestions.length <= 3)
})

test('suggestions: each kept suggestion is at most 40 characters', () => {
  const long = 'x'.repeat(60)
  const [q] = parseQuestions(JSON.stringify([{ question: 'Which?', why: 'x', suggestions: ['short', long] }]), 'd')
  for (const s of q.suggestions) assert.ok(s.length <= 40, `suggestion is ${s.length} chars`)
})

test('suggestions: over-long ones are dropped, not truncated into a new answer', () => {
  const long = 'y'.repeat(60)
  const [q] = parseQuestions(JSON.stringify([{ question: 'Which?', why: 'x', suggestions: ['keep me', long] }]), 'd')
  assert.equal(q.suggestions.includes(long.slice(0, 40)), false, 'no truncated fragment appears')
  assert.ok(q.suggestions.includes('keep me'))
})

test('suggestions: a missing field is tolerated and nothing is invented', () => {
  const [q] = parseQuestions(JSON.stringify([{ question: 'Which?', why: 'x' }]), 'd')
  assert.equal(q.question, 'Which?')
  assert.ok(q.suggestions === undefined || (Array.isArray(q.suggestions) && q.suggestions.length === 0),
    'no suggestions are made up when the model omits them')
})

test('tolerance: a lone {...} object without an array parses to the fallback, never throws', () => {
  const out = parseQuestions('{"question":"Which?","why":"x"}', 'draft')
  assert.ok(out.length >= 1)
  assert.ok(out[0].question.trim() !== '')
})

test('tolerance: a truncated array keeps the complete items it can read', () => {
  const truncated = '[{"question":"First?","why":"a"},{"question":"Second?","why":"b"},{"question":"Thi'
  const out = parseQuestions(truncated, 'draft')
  assert.ok(out.length >= 1)
  assert.equal(out[0].question, 'First?')
})

// -------------------------------------------- source assertions: the Owner's defects

test('the question text does not render with the micro-label class', () => {
  const line = lineWith('item.question')
  assert.ok(line !== '', 'the question is rendered somewhere')
  assert.equal(line.includes('dsh-spe-label'), false, 'question must not use the uppercase micro-label class')
})

test('the micro-label class keeps uppercase, and a separate question class exists without it', () => {
  const label = CLIENT.match(/\.dsh-spe-label\{[^}]*\}/u)?.[0] ?? ''
  assert.match(label, /text-transform:uppercase/u, 'micro-labels stay uppercase')
  const question = CLIENT.match(/\.dsh-spe-question\{[^}]*\}/u)?.[0] ?? ''
  assert.ok(question !== '', 'a .dsh-spe-question class exists')
  assert.equal(/text-transform/u.test(question), false, 'question class is not uppercase')
  assert.equal(/letter-spacing/u.test(question), false, 'question class has no letter spacing')
})
