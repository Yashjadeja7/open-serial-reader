// The chapter lists this device remembers (lists.js): read once at the start, written per novel.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadLists, entriesOf, seenOf, setList, moveList, dropList, hasList } from '../app/js/lists.js';

const A = 'https://a.example/novel.json';
const B = 'https://b.example/novel.json';
const C = 'https://c.example/novel.json';
const D = 'https://d.example/novel.json';

test('lists: saved per novel, taken over from an older version, moved along, and nothing breaks on a damaged one', async () => {
  const saved = new Map([[A, JSON.stringify({ entries: [{ id: 'a1' }], seen: { ids: ['a1'] } })], [C, '{ damaged']]);
  const store = { all: async () => [...saved], put: async (k, t) => void saved.set(k, t), remove: async (k) => void saved.delete(k) };
  setList(D, { entries: [{ id: 'd1' }] }); // before the store is open
  await loadLists({ [A]: { entries: [{ id: 'old' }] }, [B]: { entries: [{ id: 'b1' }], seen: { ids: [] } } }, store);
  assert.deepEqual([entriesOf(A), seenOf(A)], [[{ id: 'a1' }], { ids: ['a1'] }], 'the newer note wins over the older version’s');
  assert.deepEqual(entriesOf(B), [{ id: 'b1' }]);
  assert.deepEqual([entriesOf(C), seenOf(C), entriesOf('https://unknown.example/')], [[], undefined, []]);
  setList(A, { seen: { ids: ['a1', 'a2'] } });
  assert.deepEqual(entriesOf(A), [{ id: 'a1' }], 'the rest stays');
  moveList(A, C); // C is damaged, and still a list this device knows
  moveList(B, 'https://new.example/novel.json');
  dropList(D);
  await null;
  assert.deepEqual([...saved.keys()].sort(), [C, 'https://new.example/novel.json']);
  assert.equal(hasList(B), false);
});
