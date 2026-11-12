# Contributing

Thanks for helping. This repository holds a single plugin, and every contribution
counts — a bug report, a documentation fix, a small patch.

## Before you open a pull request

- **Search first.** Look through open and closed issues for the same problem; a
  comment on an existing issue beats a duplicate.
- **Small fixes can go straight to a pull request** — a typo, a broken link, an
  obvious bug with an obvious fix.
- **Open an issue first** for anything that changes behaviour, adds a feature, or
  touches more than one file. It is cheaper to agree on the approach before the
  code exists.
- **Keep the scope tight.** One problem per pull request.

## Reporting a bug

Include:

- what you did, step by step;
- what you expected, and what happened instead;
- the plugin version and your operating system;
- the relevant log lines or a screenshot, with secrets, tokens and personal data
  removed.

## Suggesting a feature

Describe the problem before the solution: what you were trying to do, what got in
the way, and what you would accept as a good outcome. A new setting needs a reason
it cannot simply be the default.

## Development

There is no build step and no install step: the source is what runs.

```
node --test
```

Run the tests before submitting. If you add behaviour, add a test for it. Tests
must be deterministic — no network, no model, no reliance on the clock.

Run it with no argument, from the repository root. Passing a directory
(`node --test test/`) is not equivalent: some Node versions treat that path as a
module and fail without running anything. Read the reported `tests` count rather
than the exit code alone, because a file that fails to load is a failure the exit
code reports late.

The suite imports `index.js`, which imports `@deepseek-ai/schemastery` for the
configuration schema. That package comes from the harness installation, not from
this package, so it is not in `dependencies`. If the suite fails with
`ERR_MODULE_NOT_FOUND` for an `@deepseek-ai/*` package, link your installation's
`@deepseek-ai` scope into this package's `node_modules` — a linked install gets
it at runtime, a plain checkout does not.

## Code

- Match the style of the file you are editing; small readable functions beat
  clever ones.
- Prefer additive changes. Existing behaviour is a compatibility surface.
- Do not add a dependency without discussing it in an issue first.
- Comment the reason, not the mechanics.
- Never commit credentials, tokens, personal paths, or generated files the
  project does not already track.

## Commits

- One logical change per commit.
- Subject line in the imperative mood, 72 characters or fewer:
  `Reject drafts that carry a file reference`.
- Use the body to explain *why* the change is needed; the diff already shows what
  changed.

## Pull requests

- Say **what** changed and **why**, and link the issue it closes.
- Include a screenshot or a short recording for anything visible.
- State what you tested and how.
- Keep your branch current with the main branch and resolve conflicts yourself.
- Expect review comments. They are about the change, not about you. Push follow-up
  commits rather than rewriting a branch someone has already reviewed, unless a
  maintainer asks you to squash.

## Reviewing

- Review the change, not the author.
- Say what would make the change acceptable, not only what is wrong.
- Approve when it is good enough to merge; do not block on taste.

## Security

Do not open a public issue for a security problem. Report it privately to the
maintainer through the contact listed for the repository, with steps to
reproduce and the impact you believe it has.

## Conduct

Be respectful and assume good faith. Harassment, personal attacks and
discrimination are not welcome; a maintainer may remove a contribution or a
participant that breaks this.

## Questions

If something is unclear, open an issue and ask. A question that leads to a
documentation fix is a contribution too.
