# Fork CI

Fork CI runs in `cboone/plannotator` for pull requests into and pushes to
`cboone/main`. It runs the fork's own tests, the TypeScript typecheck, the
VS Code extension lint, and a Gitleaks scan of incoming commits. By decision of
Chris (he/him), Fork CI leaves the upstream test suite out for now.

## Fork tests

`.github/fork-ci/fork-tests.txt` lists the test files added by the fork. Add
each new fork test file to this list, one repository-relative path per line.
Fork CI checks that each path exists and that the list includes
`packages/server/inbox-fork-locks.test.ts`, which covers refusals for Board,
Code review and Ship, Routines, and agent launch.

The repository's test sandbox runs the listed files with Bun and routes files
in `tests/dom-test-list.txt` through happy-dom. If a new test needs happy-dom,
register it there too.

## Upstream sync review

- Confirm in the fork's Actions workflow list that Fork CI and Fork release
  are the only active workflows. Keep Dependabot and Renovate off.
- Compare the action SHAs and Bun version in `.github/workflows/fork-ci.yml`
  with the synced upstream test and security workflows. Match the Gitleaks
  version and archive SHA-256 to upstream's security workflow.
- Review the fork test list against the synced tree and upstream history.
  Update moved paths, remove stale entries, and keep fork-lock refusal coverage
  in CI.
- When Gitleaks flags upstream code, check each finding with values redacted.
  A plainly fake test value, such as a made-up key beside `example.test` URLs,
  goes into `.gitleaksignore` by its exact fingerprint, with a dated
  disposition comment, and the sync's merge report lists it. Bring every other
  finding to Chris (he/him) before the sync merges. Never allowlist by pattern.

For local review, name `docs/fork-ci.md` in the task and follow the checklists
for the changed files. [Bash](fork-ci-review/bash.md),
[Markdown](fork-ci-review/markdown.md),
[GitHub Actions](fork-ci-review/github-actions.md).
