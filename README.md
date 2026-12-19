# Socratic prompt enhance

`fix the login bug pls` is a complete thought to the person typing it and an
incomplete brief to the agent receiving it. Socratic prompt enhance turns that
draft into a prompt that states the outcome, the observable requirements, the
test that proves it worked, and the boundary of what must not change.

## What the rewrite looks like

You type `fix the login bug pls`. In the question round you say that valid users
are getting an error and that the login test should pass. The rewrite becomes:

> Fix the login flow so valid users can sign in without errors.
>
> **Requirements**
> - Reproduce the login failure before editing.
> - Fix the cause in the login flow without changing unrelated behavior.
> - Add or update a regression test for the failing login case.
>
> **Done when**
> - The failing login test passes.
> - The existing login checks still pass.
>
> **Constraints**
> - Leave behavior outside the login flow unchanged.

The rewrite is the message itself: no preamble, no `Assumptions:` note, and no
closing offer addressed to you.

## Start with a question

The sparkle sits beside Send in the composer. Click it and the panel opens above
the composer with up to three questions about what the draft leaves unsaid: the
outcome, the check that proves it worked, the boundary, or an ambiguity that
would change the result.

Each question is one line and says what its answer changes. Answer as many as
you like, then press **Rewrite with these answers**. Every question is optional:
**Skip, just rewrite** runs the rewrite without them, and **Close** leaves your
draft as it is. If the question round fails to load, you can still run the
rewrite without it.

## Nothing changes until Apply

The rewrite streams into the panel above the composer. You see the original
draft, then an editable result. The draft in the composer stays as you typed it
until you press **Apply**. **Close** or **Escape** discards the rewrite without
touching your text.

If you keep typing in the composer while the rewrite runs, the result no longer
matches the draft. Apply is disabled until you press **Retry** to rewrite the
current text.

## Read it before you apply

The panel names the kind of draft the model saw under `Read as:`. When the draft
was short and the model had to choose a reading, `I assumed:` states the reading
it chose. The JSON metadata behind those labels never appears in the preview or
applied text. If either reading misses your intent, add one line in the intent
field and press **Refine**. The next rewrite treats that line as your
instruction; the composer still changes only when you press **Apply**.

## Keep @file references attached

If your draft contains `@file` chips, the rewrite replaces each chip with a
marker such as `⟦ref1⟧`. The panel shows a legend naming the file each marker
stands for. Leave every marker in place exactly once: **Apply** rebuilds the
chips from them.

If a chip cannot be written back, the original draft is restored and the panel
says so. Drafts without references continue to work.

## Undo and redo

After **Apply**, a chip in the composer strip offers **Undo** and **Redo** until
you send or clear the draft. Undo restores the text and reference chips from
before the rewrite; Redo reapplies the rewrite.

If you edit the draft after applying, these controls are disabled until the draft
matches the saved text again, so they cannot overwrite your changes.

## It uses the Session's model

The plugin has no provider or model picker of its own. The question round and
the rewrite use the model selected for the current Session — the same one the
composer will send your message to. Change it with the composer's model control
or `/model`; the next ask, rewrite, refine or retry uses the new model.

The panel echoes the provider and model actually used once the call returns. A
new Session uses the model its composer shows, or the installation default when
no live selection exists. **Settings → Models** configures which providers and
models are available; it is not a separate model choice for this plugin.

## Requirements and install

You need the DSH web UI with a Session open and a model selected for it (or the
installation default). Install the bundle from this directory with the plugin
manager (`install_bundle`, using the absolute path to this folder), restart DSH,
then reload the page. A page refresh alone does not load the updated plugin on
the DSH side.

The sparkle appears beside Send. If your DSH build does not provide that composer
seat, the button appears in the right-hand control group instead. See
[the composer seat note](docs/composer-seat.md).

## Deployment settings

Two deployment settings live in the DSH profile configuration:

| Setting | Default | Effect |
|---|---|---|
| `maxTokens` | `1200` | Output cap for one rewrite. |
| `maxDraftChars` | `8000` | Drafts above this limit are refused before any model call. |

The rewrite uses the Session's reasoning effort when one is set. If no effort is
set, it asks the model to turn reasoning off and retries without that option
only when the model refuses it before producing text.

## Privacy

The draft goes to the model provider your Session already uses — the same
provider that would answer the message. The plugin writes nothing to the Session
log and stores nothing on disk. The rewrite, undo snapshot and panel state live
in memory until the draft is sent, cleared, or the page reloads.

## Limits

- **It never sends or changes the transcript.** The rewrite is a side call: no
  message, turn, or tool call is added.
- **Quotes flatten.** A quote block becomes blockquote text in the applied
  message. Undo restores the original quote block when the editor supports it;
  otherwise the quote returns as plain text.
- **An empty composer has nothing to ask about.** The sparkle is unavailable
  until you type a draft; the plugin never invents a prompt from nothing.

## When something goes wrong

| Symptom | What to do |
|---|---|
| The sparkle is greyed out | Hover over it; the tooltip names the reason: empty draft, a send in flight, a rewrite already running, or unsupported reference writes on this page. |
| Apply refuses and names a marker | Put the missing `⟦refN⟧` marker back exactly once, or cancel. |
| The panel says the reference chips did not come back | The original draft was restored. Reload the page before another rewrite with references; text-only drafts keep working. |
| The panel says the model returned no message text | The model may have spent its output budget on reasoning, or the route may be rate-limited or out of quota. Check the model in the composer, then press **Retry**. |
| The panel says no model route is available | Choose a model with the composer's model control or `/model`, then retry. |
| The provider rejects the call as missing a Session header | The plugin's DSH side is older than its browser side. Restart DSH, not just the page. |
| The panel says the draft changed | Press **Retry** to rewrite the current text, or close the panel and keep your edits. |
| The button is not next to Send | Your DSH build lacks the composer seat; the button appears in the right-hand control group instead. |

## Uninstall

Remove the bundle with the plugin manager and restart DSH. The composer returns
to its shipped controls; no other plugin is affected.

## More detail

- [Design](docs/design.md) — the problem, method, protocol, safeguards and model flow.
- [Acceptance checks](docs/acceptance.md) — the manual checklist for every behavior.
- [Composer seat](docs/composer-seat.md) — the preferred placement and fallback.
- [Contributing](CONTRIBUTING.md) — repository layout, tests and how to extend the plugin.
