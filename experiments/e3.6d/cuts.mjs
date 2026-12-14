import assert from 'node:assert/strict';
import {
  attach, begin, fresh, id, pathOf, plan, prove, query, record, ref, rows, seed, view, workerIn,
} from './fixture.mjs';

const trials = [];
async function interrupt(edge, q, setup) {
  const cwd = fresh();
  const run = q.scope?.run ?? 'C';
  const observation = await workerIn(cwd, async client => {
    await setup(client);
    return client.cut(q, run);
  }, { id: q.id, edge });
  trials.push({ request: q, ...observation });
  return { cwd, ...observation };
}

const target = 'C';
async function mixed(client) {
  await client.ask(begin('A', 10));
  await client.ask(begin('B', 10));
  await seed(client, target);
}
function sweep(snapshot, committed) {
  assert.equal(snapshot.tick, committed ? 10 : 1);
  assert.equal(snapshot.scopes.length, 3);
  for (const run of ['A', 'B', 'C']) {
    const due = run !== 'C';
    const retired = due && committed;
    assert.deepEqual(snapshot.scopes.find(s => s.id === id(run)), {
      id: id(run), expires: due ? 10 : 100, status: retired ? 'retired' : 'active',
      cleanup: Number(retired),
    });
  }
  assert.deepEqual(snapshot.state, [{ generation: 1, state: 'ready' }]);
}
for (const kind of ['hello', 'denied', 'good']) {
  for (const edge of ['catalog-before', 'catalog-after']) {
    const q = kind === 'hello' ? query('hello', null, { at: 10 })
      : query('rebuild', target, { at: 10, handle: kind === 'good' ? target : 'wrong' });
    const { cwd, before, after } = await interrupt(edge, q, mixed);
    sweep(before, false);
    sweep(after, edge === 'catalog-after');
    await workerIn(cwd, async client => {
      await client.ask(query('hello', null, { at: 10 }));
      for (const run of ['A', 'B']) {
        await client.ask(attach(run, 10), 'retired');
        await client.ask({ ...begin(run), at: 10 }, 'retired');
      }
      assert.equal(await prove(client, target, 10), 1);
    });
  }
}

for (const edge of ['reserved', 'initialized', 'activated']) {
  const { cwd, after } = await interrupt(edge, begin('north'), c => seed(c, 'south'));
  const active = edge === 'activated';
  assert.equal(after.scopes.find(s => s.id === id('north')).status, active ? 'active' : 'creating');
  assert.deepEqual(after.state, edge === 'reserved' ? [] : [{ state: 'pending', generation: 0 }]);
  if (edge !== 'reserved') {
    assert.deepEqual(JSON.parse(rows(pathOf(cwd, 'north'), 'SELECT plan FROM wire_plan')[0].plan), plan);
  }
  if (active) {
    await workerIn(cwd, async client => {
      await client.ask(query('receipt', 'north'), 'denied');
      await client.ask(attach('north'));
      assert.deepEqual((await client.ask(query('receipt', 'north'))).plan, plan);
    });
  } else {
    for (const q of [attach('north'), begin('north')]) {
      await workerIn(cwd, client => client.fail(q, 'E36_RUN'));
    }
    assert.deepEqual(view(cwd, 'north'), after);
  }
  assert.equal(await workerIn(cwd, c => prove(c, 'south')), 1);
}

for (const edge of ['rebuild-before', 'rebuild-after']) {
  const { cwd, before, after } = await interrupt(edge, query('rebuild', target), async client => {
    await seed(client, target);
    await client.ask(query('put', target, { slot: 0, pipe: 'err', start: 0, bytes: 'YQ==' }));
  });
  assert.deepEqual(before.state, [{ generation: 1, state: 'pending' }]);
  const published = edge === 'rebuild-after';
  assert.deepEqual(after.state, published ? [{ generation: 2, state: 'ready' }] : before.state);
  await workerIn(cwd, async client => {
    await client.ask(attach(target));
    const { generation, index } = await client.ask(query('receipt', target));
    assert.deepEqual([{ generation, state: index }], after.state);
  });
}

for (const edge of ['ticket-before', 'ticket-after']) {
  const preview = query('preview', target, { ref: ref(target) });
  const release = () => query('release', target, { ticket: preview.id });
  const { cwd, before, after } = await interrupt(edge, release(), async client => {
    await seed(client, target);
    await client.ask(preview);
  });
  assert.deepEqual(after, before);
  await workerIn(cwd, async client => {
    await client.ask(release(), 'denied');
    await client.ask(attach(target));
    await client.ask(release(), 'preview');
  });
  assert.equal(await workerIn(cwd, c => prove(c, target)), 1);
}

const cwd = fresh();
const request = query('rebuild', 'north', { at: 4 });
const rollback = await workerIn(cwd, async client => {
  await seed(client, 'north');
  await seed(client, 'south');
  const before = view(cwd, 'north');
  const exit = await client.fail(request, 'E36_ROLLBACK');
  const after = view(cwd, 'north');
  assert.deepEqual(after, { ...before, tick: 4 });
  return { request, before, exit, after };
}, { id: request.id, edge: 'rollback' });
for (const run of ['south', 'north']) {
  assert.equal(await workerIn(cwd, client => prove(client, run, 4)), 1);
}
record('cuts', [...trials, rollback]);
