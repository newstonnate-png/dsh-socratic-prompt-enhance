# The composer seat

Socratic prompt enhance prefers a seat that is not part of every DSH build: a `list` slot rendered
between the composer's activity controls and the send button, so the action sits
immediately left of Send.

The activity seat belongs to the control that occupies it, and the send button is
host chrome, so a plugin cannot take that position on its own. On a build without
this seat the plugin falls back to the right-hand control group — after the model
selector — and stays fully functional.

## Adding the seat

Three additions to `packages/client/ui-conversation` in a DSH source checkout.

In `src/client/contract/slots.ts`, next to `conversation.input.right`:

```ts
/**
 * Compact controls immediately left of the composer submit action, after the activity control
 * and before the send button; fixed overlays must portal to the document body because the
 * docked composer contains them.
 */
'conversation.input.trailing': { kind: 'list'; scope: 'session' }
```

and in `ComposerBarProps`, inside the `PropsRenderSlots<...>` union:

```ts
| 'conversation.input.trailing'
```

In `src/client/apply.ts`, inside the `conversation.composer.bar` registration's
`children`:

```ts
'conversation.input.trailing': { kind: 'list', scope: 'session' },
```

In `src/client/skeleton/InputBar.tsx`, in the trailing group, after the activity
control and before the Stop and send actions:

```tsx
{sessionId === undefined ? null : renderSlot('conversation.input.trailing', {})}
```

## Rebuild

From the checkout root:

```
pnpm --filter @deepseek-ai/dsh-client-ui-conversation bundle
```

This rewrites the package's built client bundle. Reload the page afterwards; the
seat is client-only, so no Host restart is needed for this change alone.

## How the plugin chooses

It registers the preferred seat first and the fallback second. When both exist,
the fallback is hidden by a rule scoped to the composer card, so the button is
never rendered twice:

```css
[data-composer-card]:has(.dsh-el-btn-seat) .dsh-el-btn:not(.dsh-el-btn-seat) { display: none }
```

A build without this seat therefore needs no plugin change at all.
