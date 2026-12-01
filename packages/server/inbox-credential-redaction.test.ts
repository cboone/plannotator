import { describe, expect, test } from "bun:test";
import { loginEnvCredentials, redactSecrets } from "./inbox-credential-redaction";

const SENTINEL = "TEST_ONLY_NOT_A_KEY_123";

describe("hiding values", () => {
  test("a long value wherever it is; a short one only as a whole word", () => {
    expect(redactSecrets(`a=${SENTINEL}b`, [SENTINEL])).toBe("a=••••b");
    expect(redactSecrets("pin 42 and 420", ["42"])).toBe("pin •••• and 420");
  });

  test("credential-like login env values, not paths or plain words", () => {
    expect(loginEnvCredentials({ OPENAI_API_KEY: "sk-abcdefgh123", SSH_AUTH_SOCK: "/tmp/agent.sock", GH_TOKEN: "short", HOME: "/home/p", NPM_TOKEN: "npm_abcdefghij" })).toEqual(["sk-abcdefgh123", "npm_abcdefghij"]);
    // Named by how they end: an author's email or a session manager's name is not a credential.
    expect(loginEnvCredentials({ GIT_AUTHOR_EMAIL: "person@example.invalid", GIT_COMMITTER_NAME: "Person Name", SESSION_MANAGER: "local/host:@/tmp/.ICE", AUTHOR_KEYWORDS: "plannotator", AWS_SESSION_TOKEN: "FwoGZXIvYXdzEJr", AWS_SECRET_ACCESS_KEY: "wJalrXUtnFEMIK7MDENG" })).toEqual(["FwoGZXIvYXdzEJr", "wJalrXUtnFEMIK7MDENG"]);
    // Names that end without an underscore, and the short forms.
    expect(loginEnvCredentials({ PGPASSWORD: "pg-secret-1234", MYSQL_PWD: "my-secret-1234", STRIPE_APIKEY: "stripeapikey99", GH_AUTH_TOKEN: "ghauthtoken99", SVC_PASSWD: "svc-passwd-99", PWD: "/home/p/work", OLDPWD: "/home/p" })).toEqual(["pg-secret-1234", "my-secret-1234", "stripeapikey99", "ghauthtoken99", "svc-passwd-99"]);
    // A URL with a password, whatever its variable is called: the password, as written and decoded.
    expect(loginEnvCredentials({ DATABASE_URL: "postgres://app:s3cr%40t-pass@db.example.invalid:5432/app", REDIS_URL: "redis://:only-pass-99@cache.invalid", SITE_URL: "https://example.invalid/a:b@c", NO_PASS: "https://user@example.invalid" })).toEqual(["s3cr%40t-pass", "s3cr@t-pass", "only-pass-99"]);
    // Not a password that is its user name, nor a short one (raw or decoded): those would hide every "postgres".
    expect(loginEnvCredentials({ DATABASE_URL: "postgres://postgres:postgres@localhost/app", SHORT_URL: "mysql://app:short1@db", ENCODED_URL: "redis://u:%61%62%63%64%65@c" })).toEqual(["%61%62%63%64%65"]);
  });
});
