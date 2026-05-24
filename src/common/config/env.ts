type SanitizedString = string;

export function stripWrappingQuotes(value: string): string {
  let cleaned = value.trim();
  if (!cleaned) {
    return '';
  }
  if (
    (cleaned.startsWith('"') && cleaned.endsWith('"')) ||
    (cleaned.startsWith("'") && cleaned.endsWith("'"))
  ) {
    cleaned = cleaned.slice(1, -1).trim();
  }
  return cleaned;
}

export function normalizeApiPrefix(value: string | undefined): string {
  const normalized = stripWrappingQuotes(value ?? 'api').replace(/^\/+|\/+$/g, '').trim();
  return normalized || 'api';
}

export function parseCorsOrigins(value: string | undefined): SanitizedString[] {
  if (!value) {
    return ['http://localhost:3000'];
  }

  const origins = value
    .split(',')
    .map((origin) => stripWrappingQuotes(origin.trim()))
    .filter((origin) => origin.length > 0);

  return origins.length > 0 ? origins : ['http://localhost:3000'];
}

export function normalizeDatabaseUrl(value: string | undefined): string | undefined {
  if (!value) {
    return undefined;
  }
  return stripWrappingQuotes(value);
}
