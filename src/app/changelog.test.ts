import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { APP_VERSION, CHANGELOG } from './changelog';

const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')) as { version: string };
const semver = (v: string): number[] => v.split('.').map(Number);
const cmp = (a: string, b: string): number => {
  const x = semver(a);
  const y = semver(b);
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i]! - y[i]!;
  return 0;
};

describe('changelog', () => {
  it('its newest version is the game version (package.json)', () => {
    expect(CHANGELOG[0]!.version).toBe(pkg.version);
    expect(APP_VERSION).toBe(pkg.version);
  });

  it('entries are well formed', () => {
    for (const e of CHANGELOG) {
      expect(e.version, e.version).toMatch(/^\d+\.\d+\.\d+$/);
      expect(e.date, e.version).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(Number.isNaN(Date.parse(e.date)), e.version).toBe(false);
      expect(e.title.trim().length, e.version).toBeGreaterThan(0);
      expect(e.changes.length, e.version).toBeGreaterThan(0);
      for (const c of e.changes) expect(c.trim().length, e.version).toBeGreaterThan(0);
    }
  });

  it('is sorted newest first: versions strictly descending, dates never ascending', () => {
    for (let i = 1; i < CHANGELOG.length; i++) {
      const newer = CHANGELOG[i - 1]!;
      const older = CHANGELOG[i]!;
      expect(cmp(newer.version, older.version), `${newer.version} > ${older.version}`).toBeGreaterThan(0);
      expect(newer.date >= older.date, `${newer.version} ${newer.date} vs ${older.version} ${older.date}`).toBe(true);
    }
  });
});
