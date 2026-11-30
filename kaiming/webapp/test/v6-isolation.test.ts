import { readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = new URL('../src/v6', import.meta.url).pathname;
const IMPORT = /(?:from|import)\s*\(?\s*['"]([^'"]+)['"]/g;

function walk(path: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(path)) {
    const child = join(path, name);
    if (statSync(child).isDirectory()) out.push(...walk(child));
    else if (/\.(tsx?|css)$/.test(name)) out.push(child);
  }
  return out;
}

function forbiddenImports(file: string): string[] {
  const text = readFileSync(file, 'utf8');
  const offenders: string[] = [];
  for (const match of text.matchAll(IMPORT)) {
    const source = match[1] ?? '';
    if (isAbsolute(source) || source.startsWith('../')) {
      const target = source.startsWith('../') ? resolve(dirname(file), source) : source;
      if (isAbsolute(source) || !target.startsWith(ROOT)) offenders.push(source);
    }
  }
  return offenders;
}

describe('v6 isolation', () => {
  it('has no imports outside the v6 tree', () => {
    const offenders = walk(ROOT)
      .map((file) => ({ file, imports: forbiddenImports(file) }))
      .filter((entry) => entry.imports.length > 0);
    expect(
      offenders.map(({ file, imports }) => `${file.slice(ROOT.length)}: ${imports.join(', ')}`),
    ).toEqual([]);
  });

  it('flags a real file with a parent import', () => {
    const file = join(ROOT, '__negctl__.ts');
    writeFileSync(file, "import { App } from '../app/App';\n", 'utf8');
    try {
      expect(forbiddenImports(file)).toEqual(['../app/App']);
    } finally {
      rmSync(file, { force: true });
    }
  });
});

it('counts a sibling import as inside the tree', () => {
  expect(forbiddenImportsLike(join(ROOT, 'App.tsx'), './api')).toEqual([]);
});

function forbiddenImportsLike(file: string, source: string): string[] {
  return source.startsWith('../')
    ? resolve(dirname(file), source).startsWith(ROOT)
      ? []
      : [source]
    : isAbsolute(source)
      ? [source]
      : [];
}
