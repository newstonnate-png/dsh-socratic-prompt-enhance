# Socratic prompt enhance

**Prompt enhancement by Socratic questioning.** It takes the rough sentence in
your composer and rewrites it into a prompt that states what it actually asks
for: the outcome, the test that proves it worked, and what must not change.

The name is plain on purpose: it says what the tool is and how it works. The
Socratic method is the questioning that makes a person say what they actually
mean instead of what they happened to type; the enhancement is the rewrite that
carries those answers into the prompt. It sits where that gap opens, one control
from Send.

The plugin ships as `dsh-socratic-prompt-enhance`. The questions and the rewrite
ship together: the questions live in the panel above the composer, and nothing
touches the draft until you press Apply. The design is described in
[the design](docs/design.md).

## What it does

- **Asks before it writes.** Up to three questions about what the draft leaves
  unsaid: the outcome, how you would know it worked, what must not change, and
  any ambiguity where a wrong reading would change the result. Each question
  carries the reason it is being asked, so you can see what the answer buys.
  Answer them, or press **Skip** to rewrite without answering, or **Close** to
  walk away with your draft untouched.
- **Rewrites the draft you are typing** — not the transcript, not a new message.
- **Returns the message, not a report.** What you preview is what gets sent,
  apart from the reference markers described below: no preamble, no
  `Assumptions:` note, no closing offer addressed to you. The model's JSON
  trailer is machine data for the panel and is removed before either the preview
  or the draft can contain it.
- **Uses the model you already picked** for that Session; nothing to configure.
- **Shows the rewrite first.** The panel above the composer displays your draft,
  the streamed rewrite, and an optional one-line intent you can add and re-run.
  When the model supplied one, `Read as:` names the kind of draft it classified;
  when it was unsure about a short draft, `I assumed:` names the reading it
  chose.
- **Keeps your reference chips.** A draft with `@file` chips is rewritten with
  one marker per chip (`⟦ref1⟧`, …). The panel shows the markers and, under the
  result, a legend naming the file each one stands for. Apply writes the chips
  back and checks on the next tick that they came back; if the write is
  unavailable or the chips do not return, the original draft is left in place or
  restored, and reference drafts are disabled for that page.
- **Applies only when you say so.** One click replaces the draft; nothing is
  written while the panel is open.
- **Undo and redo** stay available in the composer strip after an apply, until
  that draft is sent or cleared. The undo chip keeps a snapshot of the text and
  its references, so an undo brings back the text and its reference chips
  together.

## Requirements

- The DSH web UI, with a Session open.
- A model route selected for that Session (the composer's model control), or a
  pinned route in the plugin config.

## Install

1. Install the bundle from this directory through the plugin manager
   (`install_bundle`, with the absolute path of this folder as the target).
2. Restart DSH. The Host half of the plugin is loaded at startup; a page refresh
   alone does not reload it.
3. Reload the page. The sparkle appears in the composer, immediately left of
   Send.

If your Harness build does not provide the composer seat this plugin prefers,
the button still works and appears in the right-hand control group instead. See
[the composer seat note](docs/composer-seat.md).

## Use it

1. Type a draft, for example `fix the login bug pls`.
2. Click the sparkle. The panel asks its questions first — up to three, one line
   each, with the reason each is worth answering.
3. Answer as many as you like, then press **Rewrite with these answers**. Press
   **Skip, just rewrite** instead if you would rather not answer; the rewrite
   runs either way.
4. The rewrite streams in. The opening words are held back until they can no
   longer be a framing label, so the first text may arrive a moment late; the
   trailer never appears.
5. Read it. `Read as:` tells you what the model took the draft to be; if it was
   unsure about a short draft, `I assumed:` tells you the reading it chose. Add a
   line of intent if the draft left something unsaid, then press **Refine** to
   fold it in.
6. Press **Apply**. The draft becomes the rewritten prompt, with its reference
   chips rebuilt.
7. Press **Undo** in the strip to get your original text back, or **Redo** to
   reapply the rewrite. Both restore the reference chips that belonged to that
   snapshot.

Keyboard: **Escape** closes the panel, cancels a rewrite in flight, or leaves the
question round with your draft untouched.

## What it will not do

- **It does not keep a quote block as a quote in the message.** The quoted words
  are sent and applied as blockquote text. Undo restores the original draft with
  its quote block intact on a build that publishes its draft snapshot; otherwise
  the blockquote comes back as text.
- **It never sends.** The rewrite is a side call, not a message.
- **It adds nothing to the transcript.** No rows, no turns, no tool calls.
- **It will not interview an empty composer.** The questions are about the draft
  you wrote, so an empty draft leaves the sparkle unavailable. It never invents
  a prompt for you to start from.
- **It never asks you anything you cannot skip.** Every question is optional and
  the rewrite runs without any answer. A question that fails to arrive ends the
  round and leaves you able to rewrite, not stuck.

## Configuration

Edit the plugin's config in your profile patch, or through the plugin manager:

| Key | Default | Meaning |
|---|---|---|
| `provider` | *(empty)* | Pin a provider for the rewrite. Must be set together with `model`. |
| `model` | *(empty)* | Pin a model for the rewrite. |
| `maxTokens` | `1200` | Output cap for one rewrite. |
| `maxDraftChars` | `8000` | Drafts above this are refused before any model call. |

With `provider` and `model` empty, the route is resolved in this order: the
composer's current selection for that Session, then the installation's default
model selection. A route that carries its own reasoning effort is called with
it; otherwise the rewrite asks for reasoning off, and a model that refuses that
control is called again without it, but only if no text was produced yet.

## Privacy

The draft is sent to the model provider your Session already uses — the same
provider that would answer the message. The call is not written to the Session
log, and the plugin stores nothing on disk: the rewrite, the undo entry and the
panel state live in memory until the draft is sent, cleared, or the page reloads.

## Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| Sparkle is greyed out | Empty draft, a send in flight, a rewrite already running, or a draft with references on a page that has lost reference support | Hover it: the tooltip names the reason |
| The button is greyed out for a draft with a reference chip, and its tooltip says the build cannot write reference chips | A reference write or its check failed once on this page | Reload to retry; a draft without references keeps working |
| Apply refuses and names a marker | A marker was edited out of the preview | Put the marker back where the reference belongs, or cancel |
| Panel says the reference chips did not come back | The chip write failed its next-tick check, so the draft was restored | Reload the page before another reference rewrite; drafts without references keep working |
| Panel says no model route is available | No model selected for the Session and none pinned | Pick a model, or set `provider` + `model` in the config |
| Provider rejects the call as missing a Session header | The Host half is older than the client half (the page reloaded but DSH did not restart) | Restart DSH, not just the page |
| Panel says the draft changed | You kept typing after starting the rewrite | Press **Retry**; Apply is disabled to protect your edit |
| Button is not next to Send | Your Harness lacks the composer seat | See [the composer seat note](docs/composer-seat.md) |

## Uninstall

Remove the bundle with the plugin manager and restart DSH. The composer returns
to its shipped controls; no other plugin is affected.

## Documentation

- [Design](docs/design.md) — the problem, the method, the guards, the roadmap.
- [Acceptance checks](docs/acceptance.md) — a manual pass over every guard.
- [Composer seat](docs/composer-seat.md) — the optional placement patch.
- [Contributing](CONTRIBUTING.md) — layout, tests, and how to extend it.
