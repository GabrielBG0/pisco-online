import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { ALL_KEYS, DICTS } from '../client/src/i18n';

const dir = path.resolve(__dirname, '../client/src');
const walk = (d: string): string[] =>
  fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
const files = walk(dir).filter((f) => /\.(tsx?|css)$/.test(f));

describe('i18n and copy', () => {
  it('pt-BR has every English key and vice versa', () => {
    for (const k of ALL_KEYS) expect(DICTS['pt-BR'][k], k).toBeTruthy();
    expect(Object.keys(DICTS['pt-BR']).sort()).toEqual(Object.keys(DICTS.en).sort());
  });
  it('Japanese has every English key, no others, and the same {placeholders}', () => {
    const holes = (x: string) => [...x.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
    expect(Object.keys(DICTS.ja).sort()).toEqual(Object.keys(DICTS.en).sort());
    for (const k of ALL_KEYS) {
      expect(DICTS.ja[k], k).toBeTruthy();
      expect(holes(DICTS.ja[k]!), k).toEqual(holes(DICTS.en[k]!));
    }
  });
  it('pt-BR has the same {placeholders} as English', () => {
    const holes = (x: string) => [...x.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
    for (const k of ALL_KEYS) expect(holes(DICTS['pt-BR'][k]!), k).toEqual(holes(DICTS.en[k]!));
  });
  it('every t("key") used in the client exists', () => {
    const used = new Set<string>();
    for (const f of files.filter((x) => x.endsWith('.tsx') || x.endsWith('.ts'))) {
      const src = fs.readFileSync(f, 'utf8');
      for (const m of src.matchAll(/\bt\('([a-zA-Z0-9_.-]+)'/g)) used.add(m[1]!);
      // Keys passed around as values, such as { key: 'tag.next' }.
      for (const m of src.matchAll(/'((?:tag|toast|err|lang|power|suit|log|ins|p|btn|pile|cap|menu|confirm|scores|final|show|hint|aria|you)\.[a-zA-Z0-9_.-]+)'/g)) used.add(m[1]!);
    }
    expect(used.size).toBeGreaterThan(50);
    for (const k of used) expect(DICTS.en[k], `missing key ${k}`).toBeTruthy();
    // dynamic keys
    for (const k of ['power.Q', 'power.J', 'power.K', 'suit.S', 'suit.H', 'suit.D', 'suit.C']) expect(DICTS.en[k]).toBeTruthy();
  });
  it('log codes emitted by the engine all have a message', () => {
    const src = fs.readFileSync(path.resolve(__dirname, '../shared/engine.ts'), 'utf8');
    for (const m of src.matchAll(/log\(c, \{ code: '(\w+)'/g)) expect(DICTS.en[`log.${m[1]}`], m[1]).toBeTruthy();
  });
  it('contains no em dashes in source, docs or UI copy', () => {
    const roots = ['shared', 'server', 'client/src', 'tests', 'scripts'].map((r) => path.resolve(__dirname, '..', r));
    const bad: string[] = [];
    const walk = (d: string) => {
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        const p = path.join(d, e.name);
        if (e.isDirectory()) walk(p);
        else if (fs.readFileSync(p, 'utf8').includes('—') && !p.endsWith('i18n.test.ts')) bad.push(p);
      }
    };
    roots.forEach(walk);
    for (const f of ['README.md', 'index.html']) {
      const p = path.resolve(__dirname, '..', f.endsWith('html') ? 'client/' + f : f);
      if (fs.existsSync(p) && fs.readFileSync(p, 'utf8').includes('—')) bad.push(p);
    }
    expect(bad).toEqual([]);
  });
});
