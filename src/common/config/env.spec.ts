import {
  normalizeApiPrefix,
  parseCorsOrigins,
  stripWrappingQuotes,
} from './env';

describe('env helpers', () => {
  it('remove wrapper quotes', () => {
    expect(stripWrappingQuotes('"api"')).toBe('api');
    expect(stripWrappingQuotes("'http://localhost:3000'")).toBe('http://localhost:3000');
  });

  it('normalizes API prefix', () => {
    expect(normalizeApiPrefix('"api"')).toBe('api');
    expect(normalizeApiPrefix(' /api/ ')).toBe('api');
    expect(normalizeApiPrefix('" /api/ "')).toBe('api');
  });

  it('parses CORS origins', () => {
    expect(parseCorsOrigins('http://a,http://b')).toEqual(['http://a', 'http://b']);
    expect(parseCorsOrigins('"http://a", "http://b"')).toEqual(['http://a', 'http://b']);
    expect(parseCorsOrigins('')).toEqual(['http://localhost:3000']);
  });
});
