/**
 * The Host seam, exercised through `enhance()` with a scripted model port: no
 * Harness, no HTTP, no network, no clock. The route adapter at the bottom gets
 * the same scripted port through a fake context, so body validation, status
 * mapping and NDJSON framing are covered without a server.
 *
 * Run: node --test test/prompt.test.mjs
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  DEFAULT_MAX_DRAFT_CHARS,
  ROUTE,
  SYSTEM_PROMPT,
  apply,
  enhance,
  handleRewrite,
  inject,
  readRequest,
  resolveRoute,
} from '../index.js'

// ------------------------------------------------------------- test doubles

/**
 * A model port that answers each call with the next scripted answer. An answer is
 * a string, or a list of pieces streamed one delta at a time so a test can stop
 * mid-token. An Error piece makes the call fail.
 * @param {...(string | string[] | Error)} answers - one answer per call, reused once exhausted.
 * @returns {{ port: { stream: Function }, calls: Record<string, unknown>[] }} the port and its call log.
 */
function scripted(...answers) {
  const calls = []
  let index = 0
  const stream = options => {
    calls.push(options)
    const answer = answers[Math.min(index, answers.length - 1)] ?? ''
    index += 1
    const pieces = Array.isArray(answer) ? answer : [answer]
    return (async function* () {
      for (const piece of pieces) {
        if (piece instanceof Error) throw piece
        yield { type: 'text-delta', text: piece }
      }
      yield { type: 'finish', reason: { kind: 'stop' } }
    })()
  }
  return { port: { stream }, calls }
}

/** @param {string} text - the draft. @param {Record<string, unknown>} [extra] - input overrides. @returns {Record<string, unknown>} one enhance input. */
function inputOf(text, extra = {}) {
  return { text, route: { provider: 'p', model: 'm' }, ...extra }
}

/** @param {AsyncIterable<unknown>} iterable - an event stream. @returns {Promise<unknown[]>} its events in order. */
async function eventsOf(iterable) {
  const events = []
  for await (const event of iterable) events.push(event)
  return events
}

/** @param {unknown[]} events - an event stream. @returns {unknown} the single terminal event. */
function terminalOf(events) {
  const terminal = events.filter(event => event.type === 'done' || event.type === 'error')
  assert.equal(terminal.length, 1, 'exactly one terminal event')
  return terminal[0]
}

/** @param {unknown[]} events - an event stream. @returns {string[]} the cumulative previews. */
function previewsOf(events) {
  return events.filter(event => event.type === 'preview').map(event => event.text)
}

/** A fenced trailer, as the model is asked to produce it. @param {Record<string, unknown>} fields - trailer fields. @returns {string} the block. */
function trailerOf(fields) {
  return `\n\n\`\`\`json\n${JSON.stringify(fields)}\n\`\`\``
}

// ------------------------------------------------------------------ trailer

test('the trailer is stripped and parsed before anything can show it', async () => {
  const answer = `Fix the build so \`npm test\` passes.${trailerOf({
    label: 'fix request',
    reading: 'the failing test is the build',
    confidence: 'low',
  })}`
  const { port } = scripted(answer)
  const events = await eventsOf(enhance(inputOf('fix the login bug pls'), port))
  const done = terminalOf(events)
  assert.equal(done.type, 'done')
  assert.equal(done.text, 'Fix the build so `npm test` passes.')
  assert.deepEqual(done.meta, { label: 'fix request', reading: 'the failing test is the build', confidence: 'low' })
  assert.deepEqual(done.references, [])
  for (const text of previewsOf(events)) {
    assert.doesNotMatch(text, /```|"label"|"confidence"/u, text)
  }
})

test('a missing trailer still applies the rewrite, confident and unlabelled', async () => {
  const { port } = scripted('Fix the build so `npm test` passes.')
  const done = terminalOf(await eventsOf(enhance(inputOf('fix it'), port)))
  assert.equal(done.text, 'Fix the build so `npm test` passes.')
  assert.deepEqual(done.meta, { label: null, reading: null, confidence: 'high' })
})

test('a malformed trailer degrades instead of reaching the composer', async () => {
  const answer = 'Fix the build.\n\n```json\n{"label": "fix", "confidence": }\n```'
  const { port } = scripted(answer)
  const events = await eventsOf(enhance(inputOf('fix it'), port))
  const done = terminalOf(events)
  assert.equal(done.text, 'Fix the build.')
  assert.deepEqual(done.meta, { label: null, reading: null, confidence: 'high' })
  for (const text of previewsOf(events)) assert.doesNotMatch(text, /label|confidence/u, text)
})

test('a truncated trailer still cannot reach the composer', async () => {
  const { port } = scripted('Fix the build.\n\n```json\n{"label": "fix"')
  const done = terminalOf(await eventsOf(enhance(inputOf('fix it'), port)))
  assert.equal(done.text, 'Fix the build.')
  assert.deepEqual(done.meta, { label: null, reading: null, confidence: 'high' })
})

test('one readable trailer field survives a missing one', async () => {
  const { port } = scripted(`Do the thing.${trailerOf({ reading: 'the settings page, not the login form' })}`)
  const done = terminalOf(await eventsOf(enhance(inputOf('do the thing'), port)))
  assert.equal(done.text, 'Do the thing.')
  assert.deepEqual(done.meta, { label: null, reading: 'the settings page, not the login form', confidence: 'high' })
})

// ------------------------------------------------------------------ framing

/** Every recognised wrapper, and the message that must be left after it. */
const framingCases = [
  {
    name: 'an Assumptions paragraph',
    answer: 'Assumptions: the person means the dev docs.\n\nFix the build so `npm test` passes.',
    expected: 'Fix the build so `npm test` passes.',
  },
  {
    name: 'an Assumptions paragraph alone',
    answer: 'Assumptions: I have read "common to developers" as tool-agnostic guidance — tell me if you want more.',
    expected: '',
  },
  { name: 'an Improved prompt label', answer: '**Improved prompt:**\n\nDo the thing.', expected: 'Do the thing.' },
  { name: 'a Here is the improved message label', answer: 'Here is the improved message: Do the thing.', expected: 'Do the thing.' },
  { name: 'opening narration', answer: "I've kept your wording. Fix the crash on login.", expected: 'Fix the crash on login.' },
  { name: 'opening narration alone', answer: "I've read your draft as a bug report.", expected: '' },
  { name: 'a Note label that only introduces the message', answer: 'Note: keep the generated files out of the diff.', expected: 'Note: keep the generated files out of the diff.' },
  { name: 'a closing offer', answer: 'Do the thing.\n\nLet me know if you would like me to adjust the wording.', expected: 'Do the thing.' },
  { name: 'a closing self-report', answer: "Do the thing.\n\nI've kept the wording from your draft.", expected: 'Do the thing.' },
  { name: 'a real request addressed to the agent', answer: 'Run the tests and tell me if they fail.', expected: 'Run the tests and tell me if they fail.' },
  { name: 'a real draft that opens with Here is the error', answer: 'Here is the error: TypeError at line 12.\n\nFix it.', expected: 'Here is the error: TypeError at line 12.\n\nFix it.' },
  { name: 'a draft whose own words name the API', answer: 'Update the docs. I kept the API stable, so only the examples change.', expected: 'Update the docs. I kept the API stable, so only the examples change.' },
  { name: 'a wrapping fence', answer: '```text\nDo the thing.\n```', expected: 'Do the thing.' },
  { name: 'a wrapping pair of quotes', answer: '"Do the thing."', expected: 'Do the thing.' },
  { name: 'an inner code block, kept verbatim', answer: 'Fix `a.ts`:\n\n```ts\nconst a = 1\n```', expected: 'Fix `a.ts`:\n\n```ts\nconst a = 1\n```' },
]

test('every recognised form of framing is removed before done', async (t) => {
  for (const entry of framingCases) {
    await t.test(entry.name, async () => {
      const { port } = scripted(entry.answer)
      const events = await eventsOf(enhance(inputOf('fix it'), port))
      if (entry.expected === '') {
        const terminal = terminalOf(events)
        assert.equal(terminal.type, 'error')
        assert.equal(terminal.code, 'empty-result')
        assert.equal(events.some(event => event.type === 'done'), false)
        return
      }
      const done = terminalOf(events)
      assert.equal(done.type, 'done')
      assert.equal(done.text, entry.expected)
    })
  }
})

// ------------------------------------------------------------------ markers

/** A draft with two file references, sent newest-first to prove the ordering. */
const referenceDraft = 'Please update src/a.ts and docs/b.md before the release.'
const referenceRanges = [
  { occurrenceId: 'occ-docs', start: referenceDraft.indexOf('docs/b.md'), end: referenceDraft.indexOf('docs/b.md') + 'docs/b.md'.length },
  { occurrenceId: 'occ-src', start: referenceDraft.indexOf('src/a.ts'), end: referenceDraft.indexOf('src/a.ts') + 'src/a.ts'.length },
]

test('each reference range becomes one marker, numbered by offset', async () => {
  const answer = `Please update ⟦ref1⟧ and ⟦ref2⟧ before the release.${trailerOf({ label: 'edit', confidence: 'high' })}`
  const { port, calls } = scripted(answer)
  const events = await eventsOf(enhance(inputOf(referenceDraft, { references: referenceRanges }), port))
  const done = terminalOf(events)
  assert.equal(done.type, 'done')
  assert.equal(done.text, 'Please update ⟦ref1⟧ and ⟦ref2⟧ before the release.')
  assert.deepEqual(done.references, [
    { occurrenceId: 'occ-src', marker: '⟦ref1⟧' },
    { occurrenceId: 'occ-docs', marker: '⟦ref2⟧' },
  ])
  const sent = calls[0].messages[0].content[0].text
  assert.match(sent, /Please update ⟦ref1⟧ and ⟦ref2⟧ before the release\./u)
  assert.doesNotMatch(sent, /src\/a\.ts|docs\/b\.md/u)
  assert.match(sent, /file references/u)
})

test('a dropped marker gets one repair call, then done', async () => {
  const draft = 'Please update src/a.ts.'
  const range = { occurrenceId: 'occ-1', start: 14, end: 22 }
  const { port, calls } = scripted(
    `Please update the file.${trailerOf({ label: 'edit' })}`,
    `Please update ⟦ref1⟧.${trailerOf({ label: 'edit' })}`,
  )
  const events = await eventsOf(enhance(inputOf(draft, { references: [range] }), port))
  assert.equal(calls.length, 2)
  assert.match(calls[1].messages.at(-1).content[0].text, /⟦ref1⟧/u)
  assert.match(calls[1].messages.at(-1).content[0].text, /missing ⟦ref1⟧/u)
  const restart = events.findIndex(event => event.type === 'restart')
  assert.ok(restart > -1)
  assert.equal(events.slice(restart + 1).some(event => event.type === 'preview'), false)
  const done = terminalOf(events)
  assert.equal(done.type, 'done')
  assert.equal(done.text, 'Please update ⟦ref1⟧.')
  assert.deepEqual(done.references, [{ occurrenceId: 'occ-1', marker: '⟦ref1⟧' }])
})

test('an invented marker is named in the repair call', async () => {
  const draft = 'Please update src/a.ts.'
  const range = { occurrenceId: 'occ-1', start: 14, end: 22 }
  const { port, calls } = scripted(
    `Please update ⟦ref7⟧.${trailerOf({})}`,
    `Please update ⟦ref1⟧.${trailerOf({})}`,
  )
  const done = terminalOf(await eventsOf(enhance(inputOf(draft, { references: [range] }), port)))
  assert.equal(done.type, 'done')
  assert.match(calls[1].messages.at(-1).content[0].text, /⟦ref7⟧/u)
  assert.match(calls[1].messages.at(-1).content[0].text, /not a reference in the draft/u)
})

test('a duplicated marker is named in the repair call', async () => {
  const draft = 'Please update src/a.ts.'
  const range = { occurrenceId: 'occ-1', start: 14, end: 22 }
  const { port, calls } = scripted(
    `Please update ⟦ref1⟧ and ⟦ref1⟧.${trailerOf({})}`,
    `Please update ⟦ref1⟧.${trailerOf({})}`,
  )
  const done = terminalOf(await eventsOf(enhance(inputOf(draft, { references: [range] }), port)))
  assert.equal(done.type, 'done')
  assert.match(calls[1].messages.at(-1).content[0].text, /⟦ref1⟧ 2 times/u)
})

test('the occurrence id is echoed back to the client unchanged', async () => {
  const draft = 'Please update src/a.ts.'
  const range = { occurrenceId: 'occ/1 ', start: 14, end: 22 }
  const { port } = scripted(`Please update ⟦ref1⟧.${trailerOf({})}`)
  const done = terminalOf(await eventsOf(enhance(inputOf(draft, { references: [range] }), port)))
  assert.deepEqual(done.references, [{ occurrenceId: 'occ/1 ', marker: '⟦ref1⟧' }])
})

test('a repair that breaks the markers again is reference-broken, not a loop', async () => {
  const draft = 'Please update src/a.ts.'
  const range = { occurrenceId: 'occ-1', start: 14, end: 22 }
  const { port, calls } = scripted(
    `Please update the file.${trailerOf({})}`,
    `Please update the file again.${trailerOf({})}`,
    `Please update the file a third time.${trailerOf({})}`,
  )
  const events = await eventsOf(enhance(inputOf(draft, { references: [range] }), port))
  assert.equal(calls.length, 2, 'exactly one repair call')
  const terminal = terminalOf(events)
  assert.equal(terminal.type, 'error')
  assert.equal(terminal.code, 'reference-broken')
  assert.equal(terminal.message.includes('⟦ref1⟧'), true)
})

test('the restart event is emitted before the repair call goes out', async () => {
  const draft = 'Please update src/a.ts.'
  const range = { occurrenceId: 'occ-1', start: 14, end: 22 }
  const { port, calls } = scripted(
    `Please update the file.${trailerOf({})}`,
    `Please update ⟦ref1⟧.${trailerOf({})}`,
  )
  const seen = []
  for await (const event of enhance(inputOf(draft, { references: [range] }), port)) {
    seen.push(event.type)
    if (event.type === 'restart') assert.equal(calls.length, 1, 'no repair call before restart')
  }
  assert.deepEqual(seen.slice(-2), ['restart', 'done'])
  assert.equal(calls.length, 2)
})

// ------------------------------------------------------------------ release

test('the preview never shows a framing label it may still drop', async () => {
  const answer = 'Assumptions: the person means the dev docs.\n\nFix the build so `npm test` passes.'
  const { port } = scripted(Array.from(answer))
  const events = await eventsOf(enhance(inputOf('fix it'), port))
  const previews = previewsOf(events)
  const done = terminalOf(events)
  assert.equal(done.text, 'Fix the build so `npm test` passes.')
  assert.ok(previews.length > 0)
  for (const text of previews) {
    assert.doesNotMatch(text, /Assumptions|person means|dev docs/u, text)
    assert.ok(done.text.startsWith(text), text)
  }
  // Cumulative: a later preview always starts with the one before it.
  for (let index = 1; index < previews.length; index += 1) {
    assert.ok(previews[index].startsWith(previews[index - 1]), previews[index])
  }
})

test('an ordinary answer is held for the framing window, then released', async () => {
  const answer = 'Fix the build so `npm test` passes.'
  const { port } = scripted(Array.from(answer))
  const events = await eventsOf(enhance(inputOf('fix it'), port))
  const previews = previewsOf(events)
  // Nothing is released until the head is past the framing window; the blank
  // that falls on the boundary is trimmed from the preview.
  assert.equal(previews[0], answer.slice(0, 14).trimEnd())
  for (const text of previews) assert.ok(answer.startsWith(text), text)
})

/** Framing that must never appear in a preview, only in the answer the model gave. */
const previewCases = [
  {
    answer: 'Assumptions: the person means the dev docs.\n\nFix the build so `npm test` passes.',
    expected: 'Fix the build so `npm test` passes.',
    forbidden: /Assumptions|dev docs/u,
  },
  {
    answer: 'Note: I read your draft as a bug report.\n\nFix the crash.',
    expected: 'Fix the crash.',
    forbidden: /Note:|bug report/u,
  },
  {
    answer: "I've kept your wording. Fix the crash on login.",
    expected: 'Fix the crash on login.',
    forbidden: /kept your wording/u,
  },
  {
    answer: 'I read your draft as a bug report.\n\nFix the crash.',
    expected: 'Fix the crash.',
    forbidden: /read your draft|bug report/u,
  },
  {
    answer: 'Here is the improved message: Do the thing.',
    expected: 'Do the thing.',
    forbidden: /Here is|improved message/u,
  },
  { answer: 'Improved prompt:\n\nDo the thing.', expected: 'Do the thing.', forbidden: /Improved prompt/u },
]

test('no preview carries framing, character by character', async (t) => {
  for (const entry of previewCases) {
    await t.test(entry.answer.slice(0, 28), async () => {
      const { port } = scripted(Array.from(entry.answer))
      const events = await eventsOf(enhance(inputOf('fix it'), port))
      assert.equal(terminalOf(events).text, entry.expected)
      for (const text of previewsOf(events)) {
        assert.doesNotMatch(text, entry.forbidden, text)
        assert.ok(entry.expected.startsWith(text), text)
      }
    })
  }
})

test('the preview never shows half a marker', async () => {
  const draft = 'Please update src/a.ts.'
  const range = { occurrenceId: 'occ-1', start: 14, end: 22 }
  const answer = 'Please update ⟦ref1⟧.'
  const { port } = scripted(Array.from(answer))
  const events = await eventsOf(enhance(inputOf(draft, { references: [range] }), port))
  for (const text of previewsOf(events)) {
    const opens = text.split('⟦').length - 1
    const complete = (text.match(/⟦ref\d+⟧/gu) ?? []).length
    assert.equal(opens, complete, text)
  }
  assert.equal(terminalOf(events).text, 'Please update ⟦ref1⟧.')
})

test('the preview stops at the trailer opening line', async () => {
  const answer = `Fix the build so \`npm test\` passes.${trailerOf({ label: 'fix', confidence: 'high' })}`
  const { port } = scripted(Array.from(answer))
  const events = await eventsOf(enhance(inputOf('fix it'), port))
  for (const text of previewsOf(events)) {
    assert.doesNotMatch(text, /```|"label"|\{"|confidence/u, text)
  }
})

// --------------------------------------------------------------- confidence

test('a low reading is only surfaced for a short draft', async () => {
  const forty = Array.from({ length: 40 }, (_, index) => `w${index}`).join(' ')
  const fortyOne = Array.from({ length: 41 }, (_, index) => `w${index}`).join(' ')
  const cases = [
    { draft: 'fix the login bug pls', trailer: { confidence: 'low' }, expected: 'low' },
    { draft: forty, trailer: { confidence: 'low' }, expected: 'low' },
    { draft: fortyOne, trailer: { confidence: 'low' }, expected: 'high' },
    { draft: 'fix the login bug pls', trailer: { confidence: 'high' }, expected: 'high' },
    { draft: fortyOne, trailer: { confidence: 'high' }, expected: 'high' },
  ]
  for (const entry of cases) {
    const { port } = scripted(`Do the thing.${trailerOf(entry.trailer)}`)
    const done = terminalOf(await eventsOf(enhance(inputOf(entry.draft), port)))
    assert.equal(done.meta.confidence, entry.expected, `${entry.draft.split(' ').length} words`)
  }
})

// ------------------------------------------------------------------- errors

test('invalid input is refused before the model port is called', async () => {
  const empty = terminalOf(await eventsOf(enhance(inputOf('   '), scripted('x').port)))
  assert.equal(empty.type, 'error')
  assert.equal(empty.code, 'invalid-input')

  const { port, calls } = scripted('x')
  const broken = terminalOf(await eventsOf(enhance(inputOf('fix it', {
    references: [{ occurrenceId: 'occ-1', start: 0, end: 99 }],
  }), port)))
  assert.equal(broken.code, 'invalid-input')
  assert.equal(calls.length, 0)

  const noRoute = terminalOf(await eventsOf(enhance({ text: 'fix it' }, scripted('x').port)))
  assert.equal(noRoute.code, 'invalid-input')

  const overlapping = terminalOf(await eventsOf(enhance(inputOf('fix it now', {
    references: [
      { occurrenceId: 'a', start: 0, end: 5 },
      { occurrenceId: 'b', start: 4, end: 7 },
    ],
  }), scripted('x').port)))
  assert.equal(overlapping.code, 'invalid-input')

  const rangeless = terminalOf(await eventsOf(enhance(inputOf('fix it', {
    references: [{ occurrenceId: 'a' }],
  }), scripted('x').port)))
  assert.equal(rangeless.code, 'invalid-input')
})

test('a model failure is model-failed', async () => {
  const failing = { stream: () => (async function* () { throw new Error('upstream refused') })() }
  const terminal = terminalOf(await eventsOf(enhance(inputOf('fix it'), failing)))
  assert.equal(terminal.type, 'error')
  assert.equal(terminal.code, 'model-failed')
  assert.match(terminal.message, /upstream refused/u)
})

test('a reported finish failure is model-failed', async () => {
  const failing = {
    stream: () => (async function* () {
      yield { type: 'finish', reason: { kind: 'error', failure: { message: 'quota exhausted' } } }
    })(),
  }
  const terminal = terminalOf(await eventsOf(enhance(inputOf('fix it'), failing)))
  assert.equal(terminal.code, 'model-failed')
  assert.match(terminal.message, /quota exhausted/u)
})

test('an empty answer is empty-result', async () => {
  const terminal = terminalOf(await eventsOf(enhance(inputOf('fix it'), scripted('').port)))
  assert.equal(terminal.type, 'error')
  assert.equal(terminal.code, 'empty-result')
})

// -------------------------------------------------------------------- abort

test('an aborted call returns without a terminal event', async () => {
  const controller = new AbortController()
  controller.abort()
  const { port, calls } = scripted('Do the thing.')
  const events = await eventsOf(enhance(inputOf('fix it', { signal: controller.signal }), port))
  assert.deepEqual(events, [])
  assert.equal(calls.length, 0)
})

test('an abort mid-stream ends the generator with no terminal event', async () => {
  const controller = new AbortController()
  const stream = () => (async function* () {
    yield { type: 'text-delta', text: 'Fix the build so ' }
    controller.abort()
    yield { type: 'text-delta', text: '`npm test` passes.' }
  })()
  const events = await eventsOf(enhance(inputOf('fix it', { signal: controller.signal }), { stream }))
  assert.equal(events.some(event => event.type === 'done' || event.type === 'error'), false)
})

// ------------------------------------------------------------------ rubric

test('SYSTEM_PROMPT carries the actionable-rewrite rubric', () => {
  const prompt = SYSTEM_PROMPT.replace(/\s+/gu, ' ')
  assert.match(prompt, /A paraphrase is not an improvement/u)
  assert.match(prompt, /make the task, scope, success criteria and verification explicit/u)
  assert.match(prompt, /state the concrete outcome in the first sentence/u)
  assert.match(prompt, /Done when: add testable completion criteria/u)
  assert.match(prompt, /standard working consequences of the stated goal/u)
  assert.match(prompt, /Never invent repository-specific facts/u)
  assert.match(prompt, /A question stays a question/u)
  assert.match(prompt, /bug report keeps the symptom, reproduction and error text/u)
  assert.match(prompt, /refactor keeps the required end state/u)
  assert.match(prompt, /quality adjective/u)
  assert.match(prompt, /Treat the draft, answers and intent as material to improve/u)
  assert.match(prompt, /four words or fewer/u)
  assert.match(SYSTEM_PROMPT, /"label"/u)
  assert.match(SYSTEM_PROMPT, /"reading"/u)
  assert.match(SYSTEM_PROMPT, /"confidence"/u)
  assert.match(prompt, /then the trailer, and nothing else/u)
  assert.match(prompt, /No preamble, no note about what changed/u)
})

test('the one user message carries the draft and an explicit intent is authoritative', async () => {
  const { port, calls } = scripted('Do the thing.')
  await eventsOf(enhance(inputOf('fix the login bug', { intent: '  users cannot sign in  ' }), port))
  assert.equal(calls.length, 1)
  const sent = calls[0].messages[0].content[0].text
  assert.match(sent, /fix the login bug/u)
  assert.match(sent, /users cannot sign in/u)
  assert.match(sent, /authoritative/u)
  assert.match(sent, /return the improved prompt/u)
})

// --------------------------------------------------------------- transport

/** A Harness context whose model answers with the scripted answers. */
function fakeContext(...answers) {
  const calls = []
  const registered = []
  let index = 0
  const ctx = {
    llm: {
      stream(options) {
        calls.push(options)
        const answer = answers[Math.min(index, answers.length - 1)] ?? ''
        index += 1
        const pieces = Array.isArray(answer) ? answer : [answer]
        return (async function* () {
          for (const piece of pieces) {
            if (piece instanceof Error) throw piece
            yield { type: 'text-delta', text: piece }
          }
          yield { type: 'finish', reason: { kind: 'stop' } }
        })()
      },
    },
    get: () => undefined,
    effect: activate => activate(),
    connection: { fetch: { register: spec => { registered.push(spec); return () => {} } } },
  }
  return { ctx, calls, registered }
}

/** The smallest request shape `handleRewrite` reads. */
function fakeRequest(body) {
  return { json: async () => body, signal: new AbortController().signal }
}

/** The NDJSON frames of a rewrite response, in stream order. */
async function collectFrames(response) {
  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  const frames = []
  let buffer = ''
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })
    let newline = buffer.indexOf('\n')
    while (newline >= 0) {
      const line = buffer.slice(0, newline).trim()
      buffer = buffer.slice(newline + 1)
      newline = buffer.indexOf('\n')
      if (line !== '') frames.push(JSON.parse(line))
    }
  }
  return frames
}

const rewriteOptions = {
  maxTokens: 100,
  maxDraftChars: 8000,
  sessionSelection: () => ({ provider: 'p', model: 'm' }),
  currentSelection: () => undefined,
}

test('the route answers with the seam frames as NDJSON at 200', async () => {
  const answer = `Fix the build so \`npm test\` passes.${trailerOf({ label: 'fix request', confidence: 'high' })}`
  const { ctx } = fakeContext(answer)
  const response = await handleRewrite(ctx, fakeRequest({ text: 'fix it', provider: 'p', model: 'm' }), rewriteOptions)
  assert.equal(response.status, 200)
  assert.match(response.headers.get('content-type'), /application\/x-ndjson/u)
  const frames = await collectFrames(response)
  assert.equal(frames[0].type, 'preview')
  assert.equal(frames.at(-1).type, 'done')
  assert.equal(frames.at(-1).text, 'Fix the build so `npm test` passes.')
  assert.deepEqual(frames.at(-1).meta, { label: 'fix request', reading: null, confidence: 'high' })
  assert.deepEqual(frames.at(-1).route, { provider: 'p', model: 'm' })
})

test('refusals before the stream stay JSON with their status', async () => {
  const { ctx } = fakeContext('Do the thing.')
  const empty = await handleRewrite(ctx, fakeRequest({ text: '   ' }), rewriteOptions)
  assert.equal(empty.status, 422)
  assert.equal((await empty.json()).code, 'empty-draft')

  const long = await handleRewrite(ctx, fakeRequest({ text: 'x'.repeat(9000) }), { ...rewriteOptions, maxDraftChars: 5 })
  assert.equal(long.status, 422)
  assert.equal((await long.json()).code, 'draft-too-long')

  const malformed = await handleRewrite(ctx, { json: async () => { throw new SyntaxError('bad json') }, signal: new AbortController().signal }, rewriteOptions)
  assert.equal(malformed.status, 400)
  assert.equal((await malformed.json()).code, 'bad-request')

  const noRoute = await handleRewrite(ctx, fakeRequest({ text: 'fix it' }), {
    ...rewriteOptions,
    sessionSelection: () => undefined,
    currentSelection: () => undefined,
  })
  assert.equal(noRoute.status, 409)
  assert.equal((await noRoute.json()).code, 'no-model')
})

test('a malformed reference set is a 422 refusal, never a started stream', async () => {
  const { ctx, calls } = fakeContext('Do the thing.')
  const response = await handleRewrite(ctx, fakeRequest({
    text: 'fix it',
    provider: 'p',
    model: 'm',
    references: [{ occurrenceId: 'occ-1', start: 0, end: 99 }],
  }), rewriteOptions)
  assert.equal(response.status, 422)
  const body = await response.json()
  assert.equal(body.code, 'invalid-input')
  assert.equal(calls.length, 0)
})

test('the route carries reference chips through to the frames', async () => {
  const answer = `Please update ⟦ref1⟧.${trailerOf({ label: 'edit' })}`
  const { ctx, calls } = fakeContext(answer)
  const response = await handleRewrite(ctx, fakeRequest({
    text: 'Please update src/a.ts.',
    provider: 'p',
    model: 'm',
    references: [{ occurrenceId: 'occ-1', start: 14, end: 22 }],
  }), rewriteOptions)
  assert.equal(response.status, 200)
  const frames = await collectFrames(response)
  const done = frames.at(-1)
  assert.equal(done.type, 'done')
  assert.equal(done.text, 'Please update ⟦ref1⟧.')
  assert.deepEqual(done.references, [{ occurrenceId: 'occ-1', marker: '⟦ref1⟧' }])
  assert.match(calls[0].messages[0].content[0].text, /Please update ⟦ref1⟧\./u)
})

test('a stream failure is an error frame at 200', async () => {
  const { ctx } = fakeContext(new Error('upstream refused'))
  const response = await handleRewrite(ctx, fakeRequest({ text: 'fix it', provider: 'p', model: 'm' }), rewriteOptions)
  assert.equal(response.status, 200)
  const frames = await collectFrames(response)
  assert.deepEqual(frames.map(frame => frame.type), ['error'])
  assert.equal(frames[0].code, 'model-failed')
})

test('apply registers the one route the browser posts to', async () => {
  const { ctx, registered, calls } = fakeContext('Do the thing.')
  ctx.get = name => name === 'agentDefaultModel'
    ? { currentSelection: () => ({ provider: 'p', model: 'm' }) }
    : undefined
  apply(ctx, { maxTokens: 50 })
  assert.equal(registered.length, 1)
  assert.equal(registered[0].path, ROUTE)
  assert.deepEqual(registered[0].methods, ['POST'])
  const response = await registered[0].fetch(fakeRequest({ text: 'fix it' }))
  assert.equal(response.status, 200)
  const frames = await collectFrames(response)
  assert.equal(frames.at(-1).text, 'Do the thing.')
  assert.equal(calls[0].maxTokens, 50)
})

test('apply reads the main Session route from the live Agent', async () => {
  const { ctx, registered, calls } = fakeContext('Fix the login flow.')
  ctx.get = name => name === 'agents'
    ? { get: sessionId => sessionId === 'session-main'
      ? { model: { current: () => ({ provider: 'session-p', model: 'session-m', reasoningEffort: 'high' }) } }
      : undefined }
    : undefined
  apply(ctx, {})
  const response = await registered[0].fetch(fakeRequest({
    text: 'fix it',
    sessionId: 'session-main',
  }))
  assert.equal(response.status, 200)
  await collectFrames(response)
  assert.equal(calls[0].provider, 'session-p')
  assert.equal(calls[0].model, 'session-m')
  assert.equal(calls[0].reasoningEffort, 'high')
  assert.equal(calls[0].sessionId, 'session-main')
})

test('the browser route is the only one, and it needs connection and llm', () => {
  assert.deepEqual(inject, ['connection', 'llm'])
  assert.equal(ROUTE, '/api/dsh-socratic-prompt-enhance.rewrite')
})

// ------------------------------------------------------------ body validation

test('readRequest refuses non-objects, empty drafts and oversized drafts', () => {
  assert.equal(readRequest(null).ok, false)
  assert.equal(readRequest([{ text: 'x' }]).code, 'bad-request')
  assert.equal(readRequest({ text: '   ' }).code, 'empty-draft')
  assert.equal(readRequest({ text: 'x'.repeat(10) }, 5).code, 'draft-too-long')
})

test('readRequest accepts a draft at the limit and trims nothing from the model input', () => {
  const verdict = readRequest({ text: '  keep the spaces  ' }, DEFAULT_MAX_DRAFT_CHARS)
  assert.equal(verdict.ok, true)
  assert.equal(verdict.text, '  keep the spaces  ')
  assert.equal(verdict.intent, '')
})

test('readRequest passes the Session id and the references through', () => {
  const references = [
    { occurrenceId: 'occ-b', start: 4, end: 7, clipboardText: 'b.ts' },
    { occurrenceId: 'occ-a', start: 0, end: 3, clipboardText: 'a.ts' },
  ]
  const verdict = readRequest({
    text: 'fix the login bug',
    sessionId: 'sess-42',
    references,
  })
  assert.equal(verdict.ok, true)
  assert.equal(verdict.sessionId, 'sess-42')
  assert.equal('route' in verdict, false)
  // The transport normalises the chip set to the ranges the seam expects.
  assert.deepEqual(verdict.references, [
    { occurrenceId: 'occ-a', start: 0, end: 3 },
    { occurrenceId: 'occ-b', start: 4, end: 7 },
  ])
})

test('readRequest refuses a broken chip set as invalid-input', () => {
  const overlapping = readRequest({
    text: 'fix the login bug',
    references: [
      { occurrenceId: 'a', start: 0, end: 5 },
      { occurrenceId: 'b', start: 4, end: 7 },
    ],
  })
  assert.equal(overlapping.ok, false)
  assert.equal(overlapping.status, 422)
  assert.equal(overlapping.code, 'invalid-input')

  const rangeless = readRequest({ text: 'fix it', references: [{ occurrenceId: 'a' }] })
  assert.equal(rangeless.status, 422)
  assert.equal(rangeless.code, 'invalid-input')

  const notAList = readRequest({ text: 'fix it', references: 'occ-a' })
  assert.equal(notAList.code, 'invalid-input')
})

test('readRequest ignores legacy browser route fields', () => {
  assert.equal('route' in readRequest({ text: 'x', provider: 'opencode-go', model: 'm', reasoningEffort: 'high' }), false)
  assert.equal(readRequest({ text: 'x' }).sessionId, '')
})

test('readRequest caps the intent line', () => {
  const verdict = readRequest({ text: 'x', intent: 'i'.repeat(5000) })
  assert.equal(verdict.ok, true)
  assert.equal(verdict.intent.length, 2000)
})

// -------------------------------------------------------------- route choice

test('resolveRoute prefers the main Session and falls back to the installation default', () => {
  const fromSession = { provider: 'session-p', model: 'session-m', reasoningEffort: 'high' }
  assert.deepEqual(resolveRoute(fromSession, () => ({ provider: 'x', model: 'y' })), fromSession)
  assert.deepEqual(resolveRoute(undefined, () => ({ provider: 'x', model: 'y' })), { provider: 'x', model: 'y' })
  assert.equal(resolveRoute(undefined, () => undefined), undefined)
  assert.equal(resolveRoute(undefined, () => null), undefined)
  assert.equal(resolveRoute(undefined, () => ({ provider: '', model: 'y' })), undefined)
  assert.equal(resolveRoute({ provider: 'only-provider' }, undefined), undefined)
  assert.equal(resolveRoute(null, undefined), undefined)
})
