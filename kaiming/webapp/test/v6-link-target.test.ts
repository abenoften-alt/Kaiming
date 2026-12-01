import { describe, expect, it } from 'vitest';
import { fileHref, resolveLink } from '../src/v6/files/link-target';

const PROJECT = '/Users/me/work/prepdex';

describe('v6 project-file links', () => {
  it('turns the host path a chat message wrote into a project path and line', () => {
    expect(resolveLink(`${PROJECT}/AGENTS.md:24`, PROJECT)).toEqual({
      kind: 'project',
      path: 'AGENTS.md',
      line: 24,
    });
    expect(resolveLink(`${PROJECT}/AGENTS.md`, PROJECT)).toEqual({
      kind: 'project',
      path: 'AGENTS.md',
      line: null,
    });
  });

  it('resolves a relative path against the document directory and keeps its line', () => {
    expect(resolveLink('./shots/a.png', PROJECT, '.dev/work/t-x')).toEqual({
      kind: 'project',
      path: '.dev/work/t-x/shots/a.png',
      line: null,
    });
    expect(resolveLink('docs/a.md:7', PROJECT, '.dev/work/t-x')).toEqual({
      kind: 'project',
      path: '.dev/work/t-x/docs/a.md',
      line: 7,
    });
  });

  it('keeps an explicit root path instead of losing it', () => {
    expect(resolveLink('./', PROJECT)).toEqual({ kind: 'project', path: '.', line: null });
    expect(resolveLink('../', PROJECT, '.dev')).toEqual({ kind: 'project', path: '.', line: null });
  });

  it('reads a file URL as a host path with an optional line', () => {
    expect(resolveLink(`file://${PROJECT}/.dev/a.md:12`, PROJECT)).toEqual({
      kind: 'project',
      path: '.dev/a.md',
      line: 12,
    });
    expect(resolveLink('file:///etc/hosts', PROJECT)).toEqual({ kind: 'outside', path: '/etc/hosts' });
    expect(resolveLink(`file://localhost${PROJECT}/docs/a.md:7`, PROJECT)).toEqual({
      kind: 'project',
      path: 'docs/a.md',
      line: 7,
    });
  });

  it('never mistakes an external URL port for a line', () => {
    expect(resolveLink('https://example.com:8443/x', PROJECT)).toEqual({
      kind: 'external',
      href: 'https://example.com:8443/x',
    });
    expect(resolveLink('mailto:a@b.c', PROJECT).kind).toBe('external');
  });

  it('keeps fragments and malformed project paths explicit', () => {
    expect(resolveLink('#section-2', PROJECT)).toEqual({ kind: 'anchor' });
    expect(resolveLink('../../etc/passwd', PROJECT, '.dev')).toEqual({ kind: 'outside', path: '../../etc/passwd' });
    expect(resolveLink(`${PROJECT}/AGENTS.md:0`, PROJECT)).toEqual({ kind: 'project', path: 'AGENTS.md:0', line: null });
    expect(resolveLink('', PROJECT)).toEqual({ kind: 'anchor' });
  });

  it('builds the file page URL that FilesPage already consumes', () => {
    expect(fileHref('p-1', 'AGENTS.md', 24, 't-1')).toBe(
      '/v6/files?project=p-1&task=t-1&path=AGENTS.md&line=24',
    );
    expect(fileHref('p-1', '.dev/a.md', null, null)).toBe(
      '/v6/files?project=p-1&path=.dev%2Fa.md',
    );
  });
});
