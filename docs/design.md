# Design

## The problem

A composer draft states a task in the shorthand the writer already has in their
head: `fix the login bug pls`. The agent then has to guess the outcome, the test
that proves it worked, and the boundary of what not to touch. The first attempt
is often wrong for reasons that were never in the message.

dsh-socratic-prompt-enhance closes that gap at the last moment before sending, in
the place the decision is actually made.

## The name

The plugin ships as `dsh-socratic-prompt-enhance`; the words after the prefix are
plain: **Socratic prompt enhance** says what the tool is (prompt enhancement) and
how it works (the Socratic method). Comparable plugins in the ecosystem are named
the same way — `dsh-improve-prompt` being the closest — so a descriptive name is
also how people find it.

The method is the point. The Socratic method — the *elenchus*, or
cross-examination — asks until the person states what they actually mean. A
prompt is a claim about what should happen, so the tool questions it instead of
only polishing it. The artifact is a better prompt; the method is what produces
it, and both words are in the name.

The questioning belongs to the rewrite rather than to a separate dialog: the
model reports how it read the draft and how sure it was, and the panel shows that
beside the message, never inside it. The name states the method, not a promise
that every rewrite opens a conversation.

## What it produces

Not a prettier sentence:

- the goal in one line;
- the outcome that should exist when the work is done;
- the check that shows it worked;
- the boundary of what must not change.

The result is the person's own message: no preamble, no `Assumptions:` line and
no closing offer addressed back to them. A note about the rewrite would be sent
to the agent as if they had written it, so uncertainty is handled beside the
message, in the panel, instead of inside it.

The rubric is the contract between the system prompt and the model, and the unit
tests assert its load-bearing parts:

1. Preserve the goal, and every constraint, name, path, quoted string and
   reference marker already written. Never add a requirement, feature or fact the
   person did not imply.
2. Classify the draft in four words or fewer and follow the guidance for that
   kind: a task states the outcome, the check and the boundary; a question is
   asked precisely and never turned into a task; a bug report keeps its repro and
   gains the expected behaviour; a refactor keeps the boundary and the behaviour
   that must not change.
3. Keep the person's voice and their load-bearing words; fix grammar only where
   it helps the agent act.
4. Add only what the draft leaves unsaid, and only of three kinds: the outcome,
   the check, the boundary. One sentence each. Never restate the draft.
5. Never add generic quality language (`robust`, `well-tested`, `best
   practices`, `clean`, `production-ready`), and never add a feature or a fact.
6. A question never grows. A draft that already states all three does not get
   longer. Safety net, not policy: never twice the draft, never past 220 words.
7. Output the message, then the trailer described below, and nothing else: no
   preamble, no note about what changed, no question back to the person, no
   quotation marks around the result.

## The trailer

The answer is the message as prose, then one fenced JSON block at the end:

```json
{"label": "fix request", "reading": "the login bug is the 401 loop", "confidence": "low"}
```

`label` classifies the draft in four words or fewer (stored up to 80 characters),
`reading` names the interpretation the model chose or is `null` (stored up to 400
characters), and `confidence` is `low` or `high`. The trailer is machine data,
never message text: the Host cuts the last fenced block off the answer before the
normaliser, the preview release or the composer can see it. A fenced block that
does not end the answer, or that names none of the trailer's three fields, is
left alone as message content; an unclosed final fence that already starts with
`{` is cut as well, so a truncated trailer cannot reach the composer.

A missing, unclosed or malformed trailer degrades to `label: null`,
`reading: null`, `confidence: high`. The rewrite still applies, so a formatting
slip can never cost the person their rewrite.

The confidence gate is applied after parsing: `low` is reported only when the
trailer said `low` and the original draft is forty words or fewer (whitespace
separated tokens). A longer draft is reported `high` whatever the trailer says.

## The normaliser

The Host does not rely on the model obeying rule 7. `normalizeRewrite` is
internal, and it removes the recognised wrappers in fixed order — a fence, a
leading label (`Improved prompt:`), an `Assumptions:`-style paragraph, opening
narration (`I've read your draft …`), a closing offer (`Let me know if you'd like
me to …`) and a pair of quotes around the whole answer — repeating until nothing
changes, at most six passes. The patterns require the artifact (`draft`, `prompt`,
`message`, `rewrite`) or a direct address to the person, so real instructions
such as "tell me if the build fails" or "Note: keep the generated files out of
the diff" survive. When nothing but framing was produced, the result is empty and
the seam answers `empty-result`; it never applies agent text to the composer.

## The seam

`enhance(input, deps)` is the only behaviour seam. It is an async generator over
the model port (`deps.stream`, the shape the Harness `llm` service yields), and
the HTTP route is a thin transport around it: the same frames the generator
yields are the NDJSON lines the browser reads. `normalizeRewrite`,
`buildMessages`, the framing patterns and `releaseText` are internal; the route,
the request readers and the route resolver are exported for the transport tests.

The browser posts JSON to `/api/dsh-socratic-prompt-enhance.rewrite`:

```json
{
  "mode": "compose or ask; defaults to compose",
  "text": "Please update src/a.ts before the release.",
  "answers": ["optional answers from the ask round"],
  "intent": "optional one line, kept to 2000 characters",
  "sessionId": "optional, kept to 200 characters",
  "references": [{ "occurrenceId": "12", "start": 14, "end": 22 }],
  "provider": "provider-id",
  "model": "model-id",
  "reasoningEffort": "optional"
}
```

`mode` selects which prompt runs and nothing else: an unrecognised value is a
`400 bad-request`, and the empty-draft, too-long and reference checks behave
identically in both modes.

Each reference entry may carry the client's extra fields (`source`, `ref`,
`label`, `clipboardText`, `appearance`), but the Host reads `occurrenceId` and the
half-open range and echoes the id back unchanged. Duplicate ids, missing offsets,
ranges that fall outside `text`, and overlapping ranges are refused. The draft is
validated on its trimmed length against `maxDraftChars` before any model call.

The response is one stream with the seam's events:

| Event | Shape | Meaning |
|---|---|---|
| `preview` | `{ type: 'preview', text }` | Cumulative text of the message; replace, never append |
| `restart` | `{ type: 'restart' }` | A repair is starting; discard the previewed text |
| `done` | `{ type: 'done', text, references, meta }` | Terminal: the message, the marker map and the trailer data |
| `done` (ask) | `{ type: 'done', text: '', references: [], meta, questions }` | Terminal: the questions, each `{ question, why }`. No `preview` precedes it |
| `error` | `{ type: 'error', code, message }` | Terminal: `invalid-input`, `model-failed`, `empty-result` or `reference-broken` |

`done.text` is the normalised message with the literal `⟦refN⟧` markers still in
place; it is never rebuilt into chip text by the Host. `done.references` is the
marker map, `[{ occurrenceId, marker }]`, in marker order, and `done.meta` is
`{ label, reading, confidence }`. An aborted call yields no terminal event at
all; the caller has already stopped listening.

Failures before the stream are plain JSON with a status: `400 bad-request` for a
body that is not JSON or not an object, `422 empty-draft`, `422 draft-too-long`
or `422 invalid-input` for a bad chip set, and `409 no-model` when no route can
be resolved. A failure after the stream has started arrives as an `error` frame
at status 200.

## The release rule

A preview replaces the panel's text, so it may never contain a byte that would
have to be retracted. The Host decides the longest safe prefix of the accumulated
answer and sends a preview only when that prefix has grown:

- The trailer is cut first, so neither the fenced block nor a partial fence
  opening reaches the panel.
- A trailing line that could still become a fence opener is held back, and so is
  an unfinished marker: a preview never ends with `⟦` or part of `⟦refN⟧`.
- The opening paragraph is held until it can no longer be a framing label. While
  that paragraph is still open, its first fourteen visible characters are always
  held, and a head that is still a prefix of a known label, clause opener
  (`Here is`, `I've`, `Let me know`, …) or first-person narration verb (`I kept`,
  `I read`, …) stays held, including after the colon, until the clause it may
  become has ended. Once a blank line ends the paragraph, the normaliser decides
  it once and the rest of the answer is message text.
- A short answer that never passed the threshold while it streamed still gets one
  final cumulative preview before `done`, provided it extends the previous one.

A repair sends `restart` first and then runs the second model call without
previews; the repaired message arrives in `done`. The panel clears the result on
`restart` and shows the running state until that `done`.

## Where the button sits

Immediately left of Send, in the composer's trailing seat. That seat is a `list`
slot rendered after the activity controls and before the send action; the plugin
also registers a fallback in the right-hand control group for builds that do not
provide it, hidden automatically when the real seat renders, so the button is
never present twice.

## The flow

1. Click the button. The draft, its revision, the Session id, the route the
   composer currently shows and the draft's reference chip ranges are captured.
   The panel opens in its question phase.
2. The Host validates an `ask` request, resolves the route (an installer pin,
   then the composer's route, then the installation default) and returns the
   questions as one terminal frame. No message text, no preview, no markers: an
   ask has no output the person could apply.
3. The panel shows up to three questions, each with a line naming what its answer
   changes, and one input per question. **Rewrite with these answers** composes
   with the non-blank answers; **Skip, just rewrite** composes without them. A
   draft edited since the questions arrived makes the round stale rather than
   letting answers apply to text they were not asked about.
4. The Host validates the `compose` request, replaces every chip range with a
   marker and streams NDJSON. The panel replaces its text with each `preview`;
   the trailer is never part of one.
5. The panel shows the original draft, the result as editable text, the
   `Read as:` line when the trailer carried a label, the `I assumed:` line when
   the confidence was low, a legend for the reference markers, and one field that
   carries either an intent or a correction.
6. **Apply** rebuilds the reference chips from the literal markers and performs
   one programmatic `setDraft` write, only when the draft revision is unchanged,
   the text is non-empty, reference writes have not been turned off and every
   chip still matches. **Escape** or **Close** discards everything.
7. A write that carried chips is verified on the next tick; a mismatch restores
   the original snapshot and turns reference drafts off for the page session.
8. An undo chip offers Undo, then Redo, addressed to that exact draft and
   carrying the same reference chips.

## References

A `@file` chip is not text: it is a node with its own identity, and a plain-text
write would delete it. The rewrite therefore carries each chip as a marker, and
the client rebuilds the chip from the marker it gets back.

- The client sends each occurrence's id and half-open range. The Host replaces
  the ranges with `⟦ref1⟧`, `⟦ref2⟧`, … numbered by offset, and tells the model
  that a marker is a file reference to keep exactly once, verbatim, separated
  from the surrounding words. The model may not invent one.
- The message uses the marked draft as its only user content, in the form
  `Draft to improve:\n"""\n…\n"""`, with the marker rule and any explicit intent
  in further paragraphs.
- The answer must contain each marker exactly once and no other. A dropped,
  duplicated or invented marker triggers one `restart`, one repair call naming
  the violation and repeating the marker contract, and then either a repaired
  `done` or a `reference-broken` error. There is no retry loop; the draft is
  never touched on failure.
- `done.text` still contains the literal markers and `done.references` maps each
  marker to the occurrence id it replaced. The Host never replaces markers with
  clipboard text.
- Apply reads the markers out of the editable text. Each one must appear exactly
  once, each must still have a live chip with clipboard text, and the draft must
  still carry every chip the Host returned. The client then rebuilds the message
  by replacing each marker with its chip's clipboard text, records the reference
  range at the rebuilt offset, and writes the whole semantic document,
  `{ text, references }`, through `setDraft`.
- One tick later it compares the live chips with what it wrote: same source, ref,
  label, clipboard text and appearance, and the same offsets when the draft text
  is exactly the expected one. If anything differs, it writes the pre-apply
  snapshot back, reports that the chips did not come back, and never offers a
  reference draft again on that page.
- The panel shows the markers as text while the answer streams, and once the
  rewrite is ready it adds a legend line under the result naming each marker's
  file: the chip's label when it has one, otherwise its clipboard text. The
  legend is display-only; Apply still reads the literal markers from the editable
  result.
- If the build has no object write (`setDraft` missing), a reference rewrite
  writes nothing: the panel reports that this build cannot write reference chips
  back, and reference drafts are disabled for the rest of the page session. A
  lost-chip verification sets the same sticky flag. Drafts without references
  keep rewriting and applying normally.

## Guards

| Situation | Behaviour |
|---|---|
| Draft carries an `@file` chip | Rewritten with one marker per chip; Apply rebuilds the chips and verifies the write |
| Model drops, repeats or invents a marker | One repair call naming the violation, then a `reference-broken` error and an untouched draft |
| Marker edited out of the preview, or a chip has gone | Apply refuses and names the marker; the draft is untouched |
| The object write is unavailable, or the chips do not come back | No write, or the original snapshot restored; reference drafts disabled for the page session, text-only drafts unaffected |
| Trailer missing or malformed | Treated as confident and unlabelled; the message applies normally |
| A send is in flight | Button disabled; the panel's Apply is stale |
| The person kept typing after starting | Apply refuses and the panel offers Retry against the current draft |
| Model error, empty answer, framing-only answer, invalid request | The error is shown and the draft is untouched |
| Draft over the character limit | Refused before the model call |
| Session switch mid-rewrite | The request is aborted and the panel resets |
| The question round fails, or arrives with no questions | The round ends and the composer still rewrites; an error frame is shown rather than skipped silently |
| The draft changed while the questions were open | Both actions are refused; the questions are stale and the person asks again |
| More than three questions, or answers over 800 characters | Refused before the model call |

## Undo semantics

The editor's own undo cannot cover this: a programmatic draft write merges into
the editor history so that seeding a draft is not an undoable step. Undo is
therefore owned by the plugin.

- A snapshot is a semantic document, `{ text, references }`, not just a string.
  The pre-apply snapshot is kept with the draft it belongs to; the applied one
  becomes the chip's other side.
- Undo restores exactly the pre-apply snapshot, chips included; redo restores the
  applied one. Both go through the same object `setDraft`, so the reference chips
  come back with the text.
- The chip is addressed to one exact draft: its action is enabled only while the
  composer still shows the snapshot on the chip's current side — the applied text
  for Undo, the original for Redo — and it disappears when the draft is cleared.
- Nothing is auto-applied, so there is nothing to undo unless Apply was pressed.
- The snapshot carries text, references and, when the shell publishes its draft
  snapshot, quotes — so Undo brings a quote block back as a node. A leading
  command chip is stored as its text.

## State machine

```
idle --click--> asking --answered--> running --done--> ready --Apply--> applied --Undo/Redo--> idle
                   |                    |  ^             |
                   |                    |  +--preview----+
                   |                    |  +--restart----+ (same state, text cleared)
                   |                    +--error--> error --Retry--> running
                   +--skip/answer-------> running
                   +--failed ask/Escape--> idle
```

- `asking` is the question round. The draft is untouched, and the composer's
  revision is recorded with it; a changed draft makes the questions stale, so
  both actions are refused rather than applying answers to text they were not
  asked about. **Skip** leaves `asking` for `running` with no answers.
- A failed ask returns to `idle` without a message, except an error frame, which
  is shown so a silent skip cannot be mistaken for "no questions worth asking".
- `running` covers both model calls. A repair emits `restart`, which keeps the
  phase and clears the preview, before the repair request goes out.
- `ready` is the review state. Typing in the composer, or a send starting, makes
  Apply stale without leaving `ready`. **Refine** or **Retry** starts a new
  `running` phase.
- `applied` renders no panel; the chip renders from its own entry in the same
  composer strip.
- Apply can fail after the write: a chip mismatch moves to `error` with
  `reference-lost`, and the sticky reference flag.
- **Retry** from `error` starts a new `running` phase. Cancel, Escape, Close and
  a Session switch all return to `idle`; a Session switch also aborts the request
  in flight.

## Asking

Asking is a call of its own, before the rewrite.

A rewrite can only sharpen what the draft already says: its instructions forbid
adding a fact, so every specific it could invent would be a guess. Measured
against the person's actual intent, a one-shot rewrite can only re-word the
draft and pad it with the outcome, check and boundary it assumes. A rewrite that
grows without new information is a rewrite that invents.

So the panel asks first, and the answers are the information the rewrite was
missing.

- `mode: "ask"` returns up to three questions, one line each, plus a `why` line
  naming what the answer changes. It is a distinct prompt and a distinct output:
  no message text, no preview frames, no markers and no trailer.
- The questions target what would change what gets built: the outcome, the check
  that shows it worked, the boundary of what must not change, and any ambiguity
  where a wrong reading changes the result. A question the draft already answers
  is a wasted question.
- An over-long question is dropped rather than truncated, because a question cut
  mid-sentence is no longer answerable. If none survive, one fallback question
  derived from the draft is returned, so ask mode never yields zero questions and
  never errors.
- `mode: "compose"` carries the answers as the person's own words to keep, folded
  in after the draft and marked authoritative. They are content, never format
  instruction: an answer that looks like a trailer is still only an answer.
- **Skip** composes without answers and is always available. The question round
  is a help, never a gate, so a failed ask or an unanswered question costs the
  person nothing.
- Answers are bounded (three questions of 300 characters, 800 characters of
  answers in total) and refused before any model call when exceeded, so a stray
  paste cannot become the whole prompt.
- An empty draft is still refused for every mode. The sparkle is unavailable
  there, and building a prompt from answers alone is a different feature with its
  own entry point; the check moves behind that mode when it exists, and is not
  weakened for this one.

The trailer keeps its job as the second, cheaper reading: `Read as:` names the
kind of draft, and `I assumed:` names the reading the model chose when its
confidence was low for a draft of forty words or fewer. The panel's intent field
still carries a correction or a free-form intent, and submitting it re-runs the
rewrite with it folded in as authoritative.

## Limits

- **References need the runtime write path.** When the object form is unavailable
  or its round trip fails, the reference drafts are disabled for the page session
  rather than dropping the chips.
- **Typed `@file` text is still prose.** A reference the editor stores as text
  rather than as a chip is rewritten like any other words.
- **Structured nodes flatten in the message.** A quote block becomes blockquote
  text and a leading command chip becomes its token. Undo restores the quote node
  when the runtime publishes its draft snapshot; the command chip is not rebuilt.
- **One draft, one route.** Drafts over `maxDraftChars` (8000 by default) are
  refused before dispatch; the intent line is kept to 2000 characters; the
  Session's current route or one pinned in config is used. A marker violation
  adds exactly one repair call, never a loop.
- **No auto-send, no transcript row.** The rewrite is a side call.
- **No prompting.** The plugin never opens by itself or suggests an edit.

## Roadmap

### First release (0.1.0): current

Everything in this release is already built.

- **Rewrite the draft.** A sparkle button next to Send rewrites the text in the composer. It never sends the message.
- **Preview first.** The rewrite streams into a panel. Nothing changes in the composer until you press Apply.
- **Know the reading.** The model says what kind of draft it saw, such as a task, a question, a bug report or a refactor. When it is unsure, it says what it assumed.
- **Keep the message clean.** The preview holds only the message, with no preamble, and it starts only once the opening words can no longer be a framing label.
- **Add intent.** Type one line of intent and press Refine to fold it into the rewrite.
- **Keep references.** File chips in the draft come back in the rewrite, and Undo and Redo restore the text and its chips together.
- **Stay safe.** If you keep typing during a rewrite, Apply is refused until you retry.

### Next: version to be decided

- **Ask before it writes.** Up to three questions about what your draft leaves unsaid, each naming what its answer changes, and the rewrite uses whatever you answer. Skipping stays one click away.
- **Rewrite a selection.** Rewrite only the text you select, not the whole draft.
- **Compose from intent.** When the draft is empty, build the first prompt from the intent line.

### Later: version to be decided

- **Agent tool.** The same rewrite becomes a tool an agent can call, sharing one function on the Host.
