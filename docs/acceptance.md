# Acceptance checks

Use this checklist after installing the plugin or changing either half. Restart
DSH after Host changes; reload the page after client changes.

Automated tests check Host logic and parsed panel data, but they do not render
the page. Check the visual and interactive behavior at three widths (narrow,
about 390 px; medium, about 760 px; wide, about 1280 px) and in both light and
dark themes. Look for:

- Question text is in normal case, not uppercase, and not letter-spaced.
- Informational text (intro, loading line, *Why:* line) is in a muted colour, not
  the warning colour. Warning colour appears only for a stale draft or an error.
- The answer field is readable: its placeholder is not cut off, and it is not a
  pill-shaped tag.
- *Rewrite with these answers* is absent until at least one question has arrived.
  *Skip, just rewrite* and *Close* are there from the start.
- Suggestion chips appear under an answer field where the model offered them, and
  clicking a chip fills that field without overwriting text the person already
  typed.
- The *Why:* line is visibly subordinate to its question.

1. **Seat.** With a Session open and a non-empty draft, a sparkle sits immediately
   left of Send. Hovering it reads *Improve this prompt*.
2. **Preview.** Click it: the panel opens above the composer and the rewrite
   streams in. Once a terminal frame arrives, the panel names the route the Host
   actually used (`provider · model`). The draft in the composer is unchanged.
3. **Preview release.** Watch the result from the first frame. It stays empty
   until the opening words can no longer be a framing label, then grows one
   cumulative preview at a time; each preview extends the last. No preview ever
   contains `Assumptions:`, `Improved prompt:`, `Here is …`, `I've …`, a fence,
   the JSON trailer, or half a marker (`⟦` without its closing `⟧`).
4. **Intent.** Type a line into the intent field and press Enter, or press
   **Refine**: the rewrite runs again with the intent folded in as authoritative.
5. **Apply.** Press Apply: the composer text becomes the rewritten prompt, and the
   strip shows *Prompt rewritten · Undo*.
6. **Undo / redo.** Press Undo: the original text returns. Press Redo: the rewrite
   returns. Type in the composer: the chip's buttons are disabled while the draft
   differs. Clear or send the draft: the chip disappears.
7. **References survive.** Put a `@file` reference in the draft and click the
   sparkle. The rewrite streams with the reference shown as `⟦ref1⟧`; once it is
   ready, a legend line under the result names the file (`⟦ref1⟧ = <label or
   clipboard text>`). Apply writes it back and the chip is still in the message.
   Undo restores the original text together with its chip.
8. **Revision guard.** Start a rewrite, then type in the composer before it
   finishes. Apply is disabled and the panel says the draft changed; Retry
   re-runs against the current text.
9. **Session switch.** Start a rewrite, then switch Sessions. The request is
   aborted, the panel resets, and nothing appears in the other Session.
10. **Empty draft.** With an empty composer the button is disabled and says so.
11. **Busy composer.** While a message is being sent, the button is disabled.
12. **No route.** With no live Session route and no installation default, the
    panel reports that no route is available and leaves the draft alone.
13. **Streaming shape.** The rewrite endpoint answers with
    `content-type: application/x-ndjson` and one JSON frame per line:
    cumulative `preview` frames, a `restart` before a marker repair when one is
    needed, and one terminating `done` or `error`.
14. **The message alone, and actually improved.** Apply a rewrite of a
    deliberately vague draft such as `fix the login bug pls`. The result
    contains the message and nothing else: no `Assumptions:` line, no "Here is
    the improved message:" preamble, no closing "Let me know if…" offer. It is
    more actionable than a paraphrase: it states a concrete outcome, observable
    requirements, testable done criteria and relevant verification without
    inventing file names, APIs or product rules. If the model answers with
    framing only, the panel reports a failed rewrite and the draft is untouched.
15. **A broken marker fails safe.** In the preview, delete `⟦ref1⟧` and press
    Apply. Apply refuses and names the missing marker; Cancel leaves the draft
    untouched. A re-run repairs a dropped marker with one repair call and only
    errors when the repair also breaks the marker contract.
16. **The label and the reading.** Rewrite a short, vague draft such as
    `make it better`. When the model's trailer carried a label, the panel shows
    `Read as: …` above the result; when its confidence was low, it also shows
    `I assumed: …`. Rewrite a long, fully specified draft: no `I assumed:` line
    appears, because a low reading is only reported for drafts of forty words or
    fewer.
17. **The trailer is invisible.** No JSON, braces or confidence text appears in
    the panel at any point, including while the rewrite streams.
18. **A quote flattens, and comes back on Undo.** Put a quote block in the draft,
    rewrite and Apply: the quoted text is sent as blockquote text. Press Undo:
    the original draft returns with its quote block intact.
19. **Reference fallback.** On a Harness build whose `setDraft` has no object
    form, press Apply on a reference rewrite: nothing is written, the panel
    reports that this build cannot write reference chips back, and the sparkle is
    then disabled for drafts that carry references, with an explanatory tooltip,
    until the page reloads. On a build whose object write drops the chips, the
    original snapshot is restored instead and the panel says the chips did not
    come back; the same disable follows. In both cases a draft without references
    still rewrites and applies.
20. **Themes.** Repeat steps 1–5 in light and dark, and at a narrow window width
    where the composer's control row wraps.
21. **Model inheritance and the settings flow.** Open the plugin's settings page
    in Plugins: it has no provider or model picker. Select a non-default model
    with the composer's model control or `/model`, then click the sparkle. The
    rewrite succeeds on that Session's model and the panel echoes the actual
    route. Repeat in a new Session before any selection has been recorded: it
    uses the route the composer shows. Changing the model again in the composer
    and pressing Refine or Retry uses the new route. **Settings → Models**
    changes available providers/models, not a hidden plugin override.

## Automated and manual coverage

Automated tests cover the Host: request validation, prompt assembly, trailer
parsing, normalisation, marker handling, preview release, seam events, route
resolution and NDJSON framing. Rendering, focus, theming, composer guards and the
reference rebuild round trip are verified with this checklist.

## The interview: ask, answer, compose, apply, undo

Run this after a change to the question round. Each step says what must hold for
the draft. Restart DSH after a Host change; a client change needs a page reload.
Use a short draft such as `fix the login bug pls`.

A. **Ask opens without touching the draft.** Click the sparkle. The panel shows
   *A few questions first* with a loading line, then one input per question, each
   with its *Why* line. **Draft unchanged:** the composer text and its cursor are
   the same as before the click.

B. **Answering does not touch the draft.** Type an answer into one question
   field. **Draft unchanged:** the composer text is the same, and Apply is not yet
   available.

C. **Skip composes as before.** Press **Skip, just rewrite** (with or without
   answers typed). The rewrite streams in the preview and the result has no
   question text in it. **Draft unchanged** until the next step.

D. **Rewrite with these answers.** Start again from A, answer at least one
   question, press **Rewrite with these answers**. The rewrite streams and uses
   the answer's own words; no answer text is shown as an instruction. **Draft
   unchanged** until Apply.

E. **Empty answers are never sent.** Leave every answer blank and press
   **Rewrite with these answers**: the outcome matches Skip. **Draft unchanged.**

F. **Preview holds the message only.** The preview contains the message and
   nothing else: no question list, no `Why:` line, no JSON, no `confidence`.
   **Draft unchanged.**

G. **Stale questions are refused.** Start a question round, then type into the
   composer before the questions arrive. The panel shows *The draft changed after
   these questions arrived* and offers no compose. **Draft unchanged** by the
   refusal; close and ask again to continue.

H. **Escape or Close from the question round** returns to idle. **Draft
   unchanged.** No preview is left behind.

I. **Apply writes once.** After a rewrite from C or D, press Apply: the composer
   text becomes the rewrite, and the strip shows *Prompt rewritten · Undo*.

J. **Undo returns the original.** Press Undo: the original draft text returns,
   with its reference chips if it had any.

K. **Redo reapplies.** Press Redo: the rewrite returns.

L. **Session switch aborts the question round.** Start a round, switch Sessions.
   The round stops, the panel resets, and nothing appears in the other Session.
   **Draft unchanged** in the original Session.

Automated coverage for the Host side of this flow is in `test/ask.test.mjs` (ask
shape, no preview frames in ask mode, fallback question, bounds, and hostile
trailer). Steps A-L exercise the panel, focus and composer manually.
