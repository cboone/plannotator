# Fork CI

Fork CI runs in `cboone/plannotator` for pull requests into and pushes to
`cboone/main`. It runs the full Bun suite and four DOM lanes, the TypeScript
typecheck, the VS Code extension lint, and a Gitleaks scan of incoming commits.

## Locked-feature tests

`.github/fork-ci/skipped-tests.txt` lists whole test files by lock code and
repository-relative path. Add a file only if every case requires a locked
feature. Keep files that also cover unlocked behavior in the run, even when
some cases fail. Fork CI validates the list before the tests and rejects a
missing file or an entry for `packages/server/inbox-fork-locks.test.ts`, which
covers refusals for Board, Code review and Ship, Routines, and agent launch.

The full suite applies both the repository's Bun ignore patterns and the
fork's skips. The DOM runner filters the upstream file list before sharding.
Report remaining failures against the plain upstream base.

## Upstream sync review

- Confirm in the fork's Actions workflow list that Fork CI is the only active
  workflow. Keep Dependabot and Renovate off.
- Compare the action SHAs and Bun version in `.github/workflows/fork-ci.yml`
  with the synced upstream test and security workflows. Match the Gitleaks
  version and archive SHA-256 to upstream's security workflow.
- Review each skip against the current test file. Remove stale entries and
  keep fork-lock refusal coverage in CI.

For local review, name `docs/fork-ci.md` in the task and follow the checklists
for the changed files. [Bash](fork-ci-review/bash.md),
[Markdown](fork-ci-review/markdown.md),
[GitHub Actions](fork-ci-review/github-actions.md).
