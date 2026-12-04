import { readFileSync, statSync } from 'node:fs';
import { bunfigIgnorePatterns, domList, DOM_SHARDS, repoRoot } from '../../scripts/ci-test-lane';

const skipList = '.github/fork-ci/skipped-tests.txt';
const lockRefusalTests = 'packages/server/inbox-fork-locks.test.ts';

function readSkips(): Set<string> {
  const skipped = new Set<string>();
  for (const row of readFileSync(skipList, 'utf8').split('\n')) {
    const line = row.trim();
    if (!line || line.startsWith('#')) continue;
    const entry = /^(board_off|code_review_off|launch_off|routines_off)\s+((?:[\w-][\w.-]*\/)+[\w-][\w.-]*\.test\.[jt]sx?)$/.exec(line);
    if (!entry) throw new Error(`${skipList}: invalid entry: ${line}`);
    const file = entry[2]!;
    if (!statSync(file, { throwIfNoEntry: false })?.isFile()) {
      throw new Error(`${skipList}: listed test file is missing: ${file}`);
    }
    if (file === lockRefusalTests) {
      throw new Error(`${skipList}: fork lock refusal tests must run: ${file}`);
    }
    skipped.add(file);
  }
  return skipped;
}

process.chdir(repoRoot);
const skipped = readSkips();
const suite = process.argv[2];
const bun = process.execPath;

if (suite === 'check') process.exit(0);

if (suite === 'full') {
  // CLI ignore flags replace [test].pathIgnorePatterns in bunfig.toml.
  const ignore = [...bunfigIgnorePatterns(), ...skipped];
  process.execve(bun, [bun, 'test', ...ignore.map((pattern) => `--path-ignore-patterns=${pattern}`)], process.env);
}

if (suite && /^dom-\d+$/.test(suite)) {
  const files = domList().filter((file) => !skipped.has(file));
  process.execve(bun, [bun, 'run', 'scripts/ci-test-lane.ts', suite], {
    ...process.env,
    CI_AFFECTED_TESTS: JSON.stringify(files),
    CI_AFFECTED_SHARDS: String(DOM_SHARDS),
  });
}

throw new Error('Usage: bun .github/fork-ci/test-suite.ts <check|full|dom-N>');
