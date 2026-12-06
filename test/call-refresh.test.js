import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createRefreshQueue } from '../client/src/lib/call-refresh.ts';

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

test('a slow refresh does not overlap the next one', async () => {
  const queue = createRefreshQueue();
  let active = 0;
  let max = 0;
  let runs = 0;

  const work = async () => {
    runs += 1;
    active += 1;
    max = Math.max(max, active);
    await delay(40);
    active -= 1;
  };

  const first = queue.request(work);
  const second = queue.request(work);
  const third = queue.request(work);
  await Promise.all([first, second, third]);
  assert.equal(max, 1);
  assert.equal(runs, 2);
});

test('a failed refresh does not block the next one', async () => {
  const queue = createRefreshQueue();
  await queue.request(async () => {
    throw new Error('network');
  });
  let ran = false;
  await queue.request(async () => {
    ran = true;
  });
  assert.equal(ran, true);
});

test('a response from a previous polling run is distinguishable', async () => {
  const queue = createRefreshQueue();
  let applied = 0;
  const first = queue.request(async (epoch) => {
    await delay(30);
    if (epoch === queue.epoch()) applied += 1;
  });
  queue.bump();
  await first;
  assert.equal(applied, 0);
  await queue.request(async (epoch) => {
    if (epoch === queue.epoch()) applied += 1;
  });
  assert.equal(applied, 1);
});
