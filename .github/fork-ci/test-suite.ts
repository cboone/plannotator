import { readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dir, '../..');
const manifest = '.github/fork-ci/fork-tests.txt';
const lockRefusalTests = 'packages/server/inbox-fork-locks.test.ts';

process.chdir(root);
const files = readFileSync(manifest, 'utf8').split(/\s+/).filter(Boolean);
for (const file of files) {
  if (!/^(?:[\w-][\w.-]*\/)+[\w-][\w.-]*\.test\.[jt]sx?$/.test(file)) {
    throw new Error(`${manifest}: invalid test path: ${file}`);
  }
  if (!statSync(file, { throwIfNoEntry: false })?.isFile()) {
    throw new Error(`${manifest}: listed test file is missing: ${file}`);
  }
}
if (!files.includes(lockRefusalTests)) {
  throw new Error(`${manifest}: fork lock refusal tests must run: ${lockRefusalTests}`);
}

// Reuse the repository's sandbox and DOM routing for the listed files.
const bun = process.execPath;
process.execve(bun, [bun, 'scripts/test-sandbox.ts', ...files], process.env);
