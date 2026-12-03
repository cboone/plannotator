import { expect, test } from 'bun:test';
import { contributorsApi } from './src/lib/contributors';

test('marketing test builds refuse a GitHub API outside loopback', () => {
  const env = { PLANNOTATOR_TEST_SANDBOX: '1' };
  expect(contributorsApi(env)).toBe('http://127.0.0.1:9');
  expect(() => contributorsApi({
    ...env,
    PLANNOTATOR_MARKETING_GITHUB_API_URL: 'https://api.github.com',
  })).toThrow('requires a loopback GitHub API');
});
