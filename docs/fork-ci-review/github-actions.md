# GitHub Actions Review Checklist

Apply this checklist to changes in `.github/workflows/`. Apply the Bash
checklist to Bash `run:` blocks as well as to executable Bash scripts.
[Bash review checklist](bash.md).

## Important

- **Full SHA pins**. Pin remote actions and reusable workflows to full commit
  SHAs with the upstream version in a trailing comment. Check the commit
  against the upstream release. Match Fork CI's pins and Gitleaks checksum to
  the synced upstream workflow equivalents.
- **Branch and repository filters**. Keep checkout, test, lint and scan jobs
  scoped to `cboone/plannotator`. Check that pull requests into and pushes to
  `cboone/main` trigger Fork CI. Keep inherited workflows inactive in the fork.
- **Read-only permissions**. Use `contents: read`, with no write grants.
  Disable checkout credential persistence. Keep fork checks independent of
  stored secrets and any deployment or publication job.
- **Shell input**. Pass GitHub expression values through `env:` and quote
  their shell expansions. For multiline Bash steps, use `shell: bash` so the
  runner enables `-e -o pipefail`.
- **Check coverage**. Verify that each matrix leg still runs its intended
  command. Reject missing skip files before tests, retain fork-lock refusal
  tests, and inspect every case in a proposed skip file for unlocked
  behavior. Let failures in scheduled checks reach the workflow result.
- **Test isolation**. Keep browser launch and relay access disabled for the
  fork's test run. Use the isolated harness for local runs.

## Validation

Run `actionlint .github/workflows/fork-ci.yml` and verify that Fork CI reports
each test, typecheck, lint and scan job on the next fork run.
