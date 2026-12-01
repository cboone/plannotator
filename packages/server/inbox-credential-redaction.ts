const INBOX_SECRET_REDACT_FROM = 4;

const escapeRe = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Output with every secret value replaced by `••••`, longest first. A value of 4 or more characters goes wherever
 * it is; a shorter one only where it stands as a whole word, so it does not eat ordinary words.
 */
export function redactSecrets(text: string, values: readonly string[]): string {
  let out = text;
  for (const value of [...values].filter((v) => v.length > 0).sort((a, b) => b.length - a.length)) {
    out = value.length >= INBOX_SECRET_REDACT_FROM ? out.split(value).join("••••") : out.replace(new RegExp(`(?<![\\p{L}\\p{N}_])${escapeRe(value)}(?![\\p{L}\\p{N}_])`, "gu"), "••••");
  }
  return out;
}

/**
 * Names in a login environment that hold a credential (OPENAI_API_KEY, GH_TOKEN, DB_PASSWORD, AWS_SESSION_TOKEN,
 * PGPASSWORD, MYSQL_PWD, STRIPE_APIKEY, SENTRY_DSN): by how they end, so GIT_AUTHOR_EMAIL or SESSION_MANAGER are not
 * taken for one. (PWD and OLDPWD end so too; their values are paths, which are never taken.)
 */
const CREDENTIAL_NAME_RE = /(?:(?:^|_)(?:KEY|KEYS|TOKEN|TOKENS|SECRET|CREDENTIALS?|AUTH|COOKIE|PAT|DSN)|PASSWORD|PASSWD|PASSPHRASE|APIKEY|PWD)$/i;

/** A URL with a password in it (`postgres://user:pass@host/db`): the password, from any variable (DATABASE_URL…). */
const URL_PASSWORD_RE = /[a-z][a-z0-9+.-]*:\/\/([^/\s:@]*):([^@\s/]+)@/gi;

/** The login env's credential-like values, hidden in OpenCode startup errors. */
export function loginEnvCredentials(env: Readonly<Record<string, string | undefined>>): string[] {
  const out: string[] = [];
  for (const [name, value] of Object.entries(env)) {
    if (!value) continue;
    // A password inside a URL, whatever the variable is called: hidden on its own (the rest of the URL is not secret).
    // Not one that is its user name, or short (`postgres://postgres:postgres@…` would hide every "postgres").
    for (const match of value.matchAll(URL_PASSWORD_RE)) {
      const user = safeDecode(match[1]!);
      const raw = match[2]!;
      const decoded = safeDecode(raw);
      if (decoded === user || raw === match[1]) continue;
      for (const word of [raw, decoded]) if (word.length >= 8) out.push(word);
    }
    if (value.length < 8 || !CREDENTIAL_NAME_RE.test(name) || /^[/~.]|^[A-Za-z]:[\\/]/.test(value) || /\s/.test(value)) continue;
    out.push(value);
  }
  return [...new Set(out)];
}

const safeDecode = (text: string): string => {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
};
