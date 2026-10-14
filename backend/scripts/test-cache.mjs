import assert from 'node:assert/strict';
import test from 'node:test';
import { createSharedCache } from '../shared/cache.mjs';

const signal = () => new AbortController().signal;
const tick = () => new Promise((r) => setImmediate(r));

test('五秒共享缓存命中不续期，隔离参数，时钟回退不返回旧值', async () => {
  let time = 0, calls = 0;
  const cache = createSharedCache({ now: () => time });
  const load = async () => ({ value: { visit: ++calls } });
  const first = await cache.run('pair-a', signal(), load);
  time = 4999;assert.deepEqual(await cache.run('pair-a', signal(), load), first);assert.equal(calls, 1);
  time = 5000;await cache.run('pair-a', signal(), load);assert.equal(calls, 2);
  await cache.run('pair-b', signal(), load);assert.equal(calls, 3);
  time = 4999;await cache.run('pair-a', signal(), load);assert.equal(calls, 4);
});

test('同时请求合并；一人取消不影响其他人，全部取消才终止上游', async () => {
  const cache = createSharedCache();let calls = 0, finish, upstream;
  const load = async (s) => { calls++;upstream = s;await new Promise((r) => { finish = r; });return { value: calls }; };
  const a = new AbortController(), b = new AbortController();
  const pa = cache.run('same', a.signal, load), pb = cache.run('same', b.signal, load);
  await tick();assert.equal(calls, 1);a.abort();await assert.rejects(pa, { name: 'AbortError' });
  assert.equal(upstream.aborted, false);finish();assert.equal(await pb, 1);
  assert.equal(await cache.run('same', signal(), load), 1);assert.equal(calls, 1);
  const c = new AbortController(), d = new AbortController();
  const pc = cache.run('other', c.signal, load), pd = cache.run('other', d.signal, load);
  await tick();c.abort();await assert.rejects(pc);assert.equal(upstream.aborted, false);
  d.abort();await assert.rejects(pd);assert.equal(upstream.aborted, true);
  // A cancelled transport may finish late: it must not overwrite a newer result.
  const oldFinish = finish;
  assert.equal(await cache.run('other', signal(), async () => ({ value: 99 })), 99);
  oldFinish();await tick();assert.equal(cache.get('other').value, 99);
});

test('错误、不缓存结果、内存超限和已取消请求不写缓存', async () => {
  const cache = createSharedCache({ maxBytes: 16 });let calls = 0;
  for (let n = 0; n < 2; n++) {
    await assert.rejects(cache.run('error', signal(), async () => { calls++;throw Error('safe'); }));
    await cache.run('empty', signal(), async () => { calls++;return { value: [], cacheable: false }; });
    await cache.run('large', signal(), async () => { calls++;return { value: 'x'.repeat(20) }; });
  }
  assert.equal(calls, 6);
  const aborted = new AbortController();aborted.abort();
  await assert.rejects(cache.run('error', aborted.signal, async () => { calls++; }));assert.equal(calls, 6);
});

test('条目淘汰且派生响应沿用旧失效时间，不能套一层缓存续命', () => {
  let time = 0;const cache = createSharedCache({ now: () => time, maxEntries: 2 });
  cache.set('common', { a: 1 });const expires = cache.get('common').expiresAt;
  time = 4000;cache.set('full', { a: 1, b: 2 }, expires);assert(cache.get('full'));
  time = 5000;assert.equal(cache.get('full'), undefined);assert.equal(cache.get('common'), undefined);
  cache.set('a', 1);cache.set('b', 2);cache.set('c', 3);assert.equal(cache.get('a'), undefined);
});
