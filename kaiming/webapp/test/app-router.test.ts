import { afterEach, describe, expect, it } from 'vitest';
import { hrefOf, parsePath } from '../src/app/router';

describe('classic compatibility prefix', () => {
  it('parses /classic and its routes as the classic screens', () => {
    expect(parsePath('/classic')).toEqual({ view: 'chat' });
    expect(parsePath('/classic/project')).toEqual({ view: 'project', selected: null });
    expect(parsePath('/classic/settings/models')).toEqual({ view: 'settings', tab: 'models' });
    expect(parsePath('/classic/requirements')).toEqual({ view: 'project', selected: null });
  });

  it('negative control: an unknown classic child still falls back to chat, not a fabricated screen', () => {
    expect(parsePath('/classic/not-a-screen')).toEqual({ view: 'chat' });
  });
});

describe('classic address preservation', () => {
  const originalWindow = globalThis.window;
  afterEach(() => {
    if (originalWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = originalWindow;
    }
  });

  it('keeps /classic on chat and all classic child routes', () => {
    (globalThis as { window?: unknown }).window = { location: { pathname: '/classic' } };
    expect(hrefOf({ view: 'chat' })).toBe('/classic');
    expect(hrefOf({ view: 'project', selected: null })).toBe('/classic/project');
    expect(hrefOf({ view: 'settings', tab: 'models' })).toBe('/classic/settings/models');
  });

  it('does not add the prefix when the classic shell is on a direct business route', () => {
    (globalThis as { window?: unknown }).window = { location: { pathname: '/project' } };
    expect(hrefOf({ view: 'chat' })).toBe('/');
    expect(hrefOf({ view: 'project', selected: null })).toBe('/project');
  });
});
