import { describe, it, expect } from 'vitest';
import { createLocalPerspectiveStore } from './local-perspective-store';

function fakeStorage() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => {
      values.set(key, value);
    },
  };
}

describe('createLocalPerspectiveStore', () => {
  it('keeps records and the current selection per grid, always as private records', async () => {
    const store = createLocalPerspectiveStore({ storage: fakeStorage() });
    await store.save('grid-a', { id: 'p1', name: 'One', config: {}, visibility: 'everyone' });
    await store.save('grid-a', { id: 'p1', name: 'Renamed', config: {}, visibility: 'private' });
    await store.save('grid-b', { id: 'p2', name: 'Two', config: {}, visibility: 'private' });
    await store.setCurrentId!('grid-a', 'p1');

    expect((await store.list('grid-a')).map((r) => [r.id, r.name, r.visibility])).toEqual([['p1', 'Renamed', 'private']]);
    expect(await store.getCurrentId!('grid-a')).toBe('p1');

    await store.remove('grid-a', 'p1');
    expect(await store.list('grid-a')).toEqual([]);
    expect(await store.getCurrentId!('grid-a')).toBeNull();
    expect(await store.list('grid-b')).toHaveLength(1);
  });
});
