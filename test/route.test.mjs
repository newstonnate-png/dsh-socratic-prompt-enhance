/**
 * The HTTP route, exercised through `handleRewrite` with a stub request and a
 * stub Harness context: no server, no network, no disk. These guard the wiring
 * the unit tests cannot see: a field dropped between `readRequest` and `enhance`
 * would pass every direct-`enhance` test and still break the browser.
 *
 * Run: node --test test/route.test.mjs
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { handleRewrite, resolveRoute } from '../index.js'

const OPTIONS = { config: {}, maxDraftChars: 8000, maxTokens: 1200, currentSelection: () => undefined }

/**
 * A stub Harness context whose LLM service yields the given text once per call.
 * @param {string | Error} answer - the text to stream, or an error to throw mid-stream.
 * @returns {{ ctx: { llm: { stream: Function } }, calls: unknown[] }} context and call log.
 */
function stubCtx(answer) {
  const calls = []
  const ctx = {
    llm: {
      stream(options) {
        calls.push(options)
        return (async function* () {
          if (answer instanceof Error) throw answer
          yield { type: 'text-delta', text: answer }
          yield { type: 'finish', reason: { kind: 'stop' } }
        })()
      },
    },
  }
  return { ctx, calls }
}

/** @param {Record<string, unknown>} body - the request body. @returns {{ json: () => Promise<Record<string, unknown>>, signal: undefined }} a stub request. */
function requestOf(body) {
  return { json: async () => body, signal: undefined }
}

/** @param {Response} response - a route response. @returns {Promise<Record<string, unknown>[]>} its NDJSON frames. */
async function framesOf(response) {
  const text = await response.text()
  return text.split('\n').filter(line => line.trim() !== '').map(line => JSON.parse(line))
}

const ASK_ANSWER = JSON.stringify([
  { question: 'Which file holds the login check?', why: 'Decides where the fix goes.' },
])

// ------------------------------------------------- the wiring regression guard

test('route: ask mode yields exactly one done with empty text and questions', async () => {
  const { ctx, calls } = stubCtx(ASK_ANSWER)
  const response = await handleRewrite(ctx, requestOf({ mode: 'ask', text: 'fix the login bug pls', provider: 'p', model: 'm' }), OPTIONS)
  assert.equal(response.status, 200)
  const frames = await framesOf(response)
  assert.equal(frames.length, 1, 'ask mode emits one frame, no previews')
  assert.equal(frames[0].type, 'done')
  assert.equal(frames[0].text, '')
  assert.ok(Array.isArray(frames[0].questions) && frames[0].questions.length >= 1)
  assert.equal(calls.length, 1, 'the model was called once for the ask')
})

test('route: compose done carries meta and no questions key', async () => {
  const { ctx } = stubCtx('Fix the login bug in the auth check. Done when the login test passes.')
  const response = await handleRewrite(ctx, requestOf({ mode: 'compose', text: 'fix the login bug pls', provider: 'p', model: 'm' }), OPTIONS)
  const frames = await framesOf(response)
  const done = frames.find(frame => frame.type === 'done')
  assert.ok(done, 'a done frame')
  assert.ok(done.meta && typeof done.meta === 'object')
  assert.equal('questions' in done, false)
})

test('route: a request with no mode is compose (compatibility)', async () => {
  const { ctx } = stubCtx('Fix the login bug in the auth check. Done when the login test passes.')
  const response = await handleRewrite(ctx, requestOf({ text: 'fix the login bug pls', provider: 'p', model: 'm' }), OPTIONS)
  const done = (await framesOf(response)).find(frame => frame.type === 'done')
  assert.equal('questions' in done, false)
})

test('route: answers reach the model in compose mode', async () => {
  const { ctx, calls } = stubCtx('Fix the expired-token bypass in src/auth/session.ts. Done when the login test rejects it.')
  await handleRewrite(ctx, requestOf({
    mode: 'compose',
    text: 'fix the login bug pls',
    answers: ['the check lives in src/auth/session.ts'],
    provider: 'p',
    model: 'm',
  }), OPTIONS)
  const sent = JSON.stringify(calls[0].messages)
  assert.match(sent, /src\/auth\/session\.ts/u, 'the answer text is in the model request')
})

// ------------------------------------------------------------ refusals

test('route: ask mode with an empty draft is 422 empty-draft, model never called', async () => {
  const { ctx, calls } = stubCtx(ASK_ANSWER)
  const response = await handleRewrite(ctx, requestOf({ mode: 'ask', text: '   ', provider: 'p', model: 'm' }), OPTIONS)
  assert.equal(response.status, 422)
  const body = await response.json()
  assert.equal(body.code, 'empty-draft')
  assert.equal(calls.length, 0)
})

test('route: an unknown mode is 400 bad-request', async () => {
  const { ctx, calls } = stubCtx('ok')
  const response = await handleRewrite(ctx, requestOf({ mode: 'bogus', text: 'x', provider: 'p', model: 'm' }), OPTIONS)
  assert.equal(response.status, 400)
  const body = await response.json()
  assert.equal(body.code, 'bad-request')
  assert.equal(calls.length, 0)
})

// ----------------------------------------------------- mid-stream failure

test('route: a model failure in ask mode surfaces one error frame at status 200', async () => {
  const { ctx } = stubCtx(new Error('upstream dropped'))
  const response = await handleRewrite(ctx, requestOf({ mode: 'ask', text: 'fix the login bug pls', provider: 'p', model: 'm' }), OPTIONS)
  assert.equal(response.status, 200)
  const frames = await framesOf(response)
  const errors = frames.filter(frame => frame.type === 'error')
  assert.equal(errors.length, 1, 'exactly one error frame')
  assert.equal(errors[0].code, 'model-failed')
  assert.equal(frames.filter(frame => frame.type === 'done').length, 0, 'no done after the error')
})

// ------------------------------------------------ route precedence branches
// A pin counts only when provider and model are both set: a half-filled pin is
// "no pin", so the request or session route wins. Kept beside the route tests
// because they exercise the same resolution the handler performs.

const precedenceSession = () => ({ provider: 'dsh-opencode-go', model: 'deepseek-v4.1-flash' })
const precedencePin = { provider: 'pin-p', model: 'pin-m' }
const precedenceRequested = { provider: 'req-p', model: 'req-m' }

test('a full pin wins over the request and the session', () => {
  assert.deepEqual(resolveRoute(precedencePin, precedenceRequested, precedenceSession), { provider: 'pin-p', model: 'pin-m' })
})

test('an empty pin falls through to the request, then the session', () => {
  assert.deepEqual(resolveRoute({ provider: '', model: '' }, precedenceRequested, precedenceSession), precedenceRequested)
  assert.deepEqual(resolveRoute({ provider: '', model: '' }, undefined, precedenceSession), precedenceSession())
})

test('a half-filled pin is treated as no pin, not as a broken route', () => {
  assert.deepEqual(resolveRoute({ provider: 'pin-p', model: '' }, precedenceRequested, precedenceSession), precedenceRequested)
  assert.deepEqual(resolveRoute({ provider: '', model: 'pin-m' }, undefined, precedenceSession), precedenceSession())
})

test('an empty pin with no request and no session route resolves to nothing', () => {
  assert.equal(resolveRoute({ provider: '', model: '' }, undefined, () => undefined), undefined)
})
