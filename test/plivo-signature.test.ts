import { listeningPort } from './listening-port.ts';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { once } from 'node:events';
import http from 'node:http';
import { test } from 'node:test';
import express from 'express';

process.env.PLIVO_AUTH_TOKEN = 'test-token';
process.env.PUBLIC_URL = 'https://voice.example.test';
const { verifyPlivoWebhook, resetPlivoReplay, expirePlivoReplay } = await import('../server/plivo-signature.ts');

function mockRes() {
  const listeners = {};
  return {
    statusCode: 200,
    writableEnded: false,
    chunks: [],
    headers: {},
    setHeader(name, value) { this.headers[name.toLowerCase()] = value; },
    getHeader(name) { return this.headers[String(name).toLowerCase()]; },
    on(event, fn) {
      (listeners[event] ||= []).push(fn);
      return this;
    },
    emit(event) {
      for (const fn of listeners[event] || []) fn();
    },
    write(chunk, encoding?: BufferEncoding) {
      const text = typeof encoding === 'string' ? encoding : 'utf8';
      this.chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk), text));
      return true;
    },
    end(chunk, encoding?: BufferEncoding | (() => void), cb?: () => void) {
      if (typeof chunk === 'function') {
        cb = chunk;
        chunk = null;
        encoding = null;
      } else if (typeof encoding === 'function') {
        cb = encoding;
        encoding = null;
      }
      if (chunk != null) {
        const text = typeof encoding === 'string' ? encoding : 'utf8';
        this.chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk), text));
      }
      this.writableEnded = true;
      if (typeof cb === 'function') cb();
      this.emit('finish');
      this.emit('close');
      return this;
    },
    sendStatus(code) {
      this.statusCode = code;
      this.end(String(code));
      return code;
    },
    body() { return Buffer.concat(this.chunks).toString(); },
  };
}

async function check(method, path, body, signedMessage, nonce, token = 'test-token', respond?: (res: ReturnType<typeof mockRes>) => unknown) {
  const signature = signedMessage && createHmac('sha256', token)
    .update(signedMessage).digest('base64');
  const headers = {
    'X-Plivo-Signature-V3-Nonce': nonce,
    'X-Plivo-Signature-V3': signature,
  };
  const req = {
    method, originalUrl: path, body,
    get: (name) => headers[name],
    is: (type) => type === 'application/x-www-form-urlencoded',
  };
  const res = mockRes();
  const outcome = verifyPlivoWebhook(req, res, () => {
    if (respond) return respond(res);
    res.statusCode = 200;
    res.setHeader('Content-Type', 'text/plain');
    res.end('signed');
    return 200;
  });
  if (outcome && typeof outcome.then === 'function') await outcome;
  return { status: res.statusCode, body: res.body() };
}

test('checks GET and form POST signatures against the public URL and signed fields', async () => {
  const getMessage = 'https://voice.example.test/plivo/answer?From=customer&To=+91234.get-nonce';
  const first = await check('GET', '/plivo/answer?To=%2B91234&From=customer', {},
    getMessage, 'get-nonce');
  assert.equal(first.status, 200);
  const replay = await check('GET', '/plivo/answer?To=%2B91234&From=customer', {},
    getMessage, 'get-nonce');
  assert.equal(replay.status, 200);
  assert.equal(replay.body, first.body);
  assert.equal((await check('POST', '/plivo/answer', { To: '+91234', From: 'customer' },
    'https://voice.example.test/plivo/answer?FromcustomerTo+91234.post-nonce', 'post-nonce')).status, 200);
  const message = 'https://voice.example.test/plivo/recording?uuid=abc.RecordUrlhttps://example.test/audio.rec-nonce';
  assert.equal((await check('POST', '/plivo/recording?uuid=abc',
    { RecordUrl: 'https://example.test/audio' }, message, 'rec-nonce')).status, 200);
  assert.equal((await check('POST', '/plivo/recording?uuid=abc',
    { RecordUrl: 'https://example.test/changed' }, message, 'rec-nonce')).status, 403);
  assert.equal((await check('GET', '/plivo/answer', {}, undefined, 'missing-sig')).status, 403);
});

test('rejects a signature made with a different account token', async () => {
  const path = '/plivo/answer';
  const message = 'https://voice.example.test/plivo/answer.wrong-token';
  assert.equal((await check('GET', path, {}, message, 'wrong-token', 'other-account-token')).status, 403);
  assert.equal((await check('GET', path, {}, message, 'wrong-token')).status, 200);
});

test('binds a signature to the callback path and query values', async () => {
  const nonce = 'modified-url';
  const message = 'https://voice.example.test/plivo/recording?uuid=original.modified-url';
  assert.equal((await check('GET', '/plivo/hangup?uuid=original', {}, message, nonce)).status, 403);
  assert.equal((await check('GET', '/plivo/recording?uuid=changed', {}, message, nonce)).status, 403);
  assert.equal((await check('GET', '/plivo/recording?uuid=original', {}, message, nonce)).status, 200);
});

test('an invalid signature does not consume the nonce, and a failed callback can be retried', async () => {
  const nonce = 'retry-nonce';
  const message = 'https://voice.example.test/plivo/answer.retry-nonce';
  assert.equal((await check('GET', '/plivo/answer', {}, message, nonce, 'other-account-token')).status, 403);
  let hits = 0;
  const failed = await check('GET', '/plivo/answer', {}, message, nonce, 'test-token', (res) => {
    hits += 1;
    res.statusCode = 500;
    res.end('no');
  });
  assert.equal(failed.status, 500);
  const retried = await check('GET', '/plivo/answer', {}, message, nonce, 'test-token', (res) => {
    hits += 1;
    res.statusCode = 200;
    res.setHeader('Content-Type', 'text/xml; charset=utf-8');
    res.end('<?xml version="1.0"?><Response/>');
  });
  assert.equal(retried.status, 200);
  assert.equal(retried.body, '<?xml version="1.0"?><Response/>');
  const replayed = await check('GET', '/plivo/answer', {}, message, nonce);
  assert.equal(replayed.status, 200);
  assert.equal(replayed.body, retried.body);
  assert.equal(hits, 2);
});

test('concurrent copies of one callback share its result after the work succeeds', async () => {
  const nonce = 'concurrent-nonce';
  const message = 'https://voice.example.test/plivo/hangup.concurrent-nonce';
  let hits = 0;
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const respond = (res) => {
    hits += 1;
    return gate.then(() => {
      res.statusCode = 200;
      res.setHeader('Content-Type', 'text/xml; charset=utf-8');
      res.end('<Response>once</Response>');
    });
  };
  const first = check('GET', '/plivo/hangup', {}, message, nonce, 'test-token', respond);
  const second = check('GET', '/plivo/hangup', {}, message, nonce, 'test-token', respond);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(hits, 1);
  release();
  const [left, right] = await Promise.all([first, second]);
  assert.equal(hits, 1);
  assert.equal(left.status, 200);
  assert.equal(right.body, '<Response>once</Response>');
  assert.equal(left.body, right.body);
});

test('a reused nonce does not replay the response for a different callback', async () => {
  const nonce = 'collision-nonce';
  const answer = 'https://voice.example.test/plivo/answer.collision-nonce';
  const hangup = 'https://voice.example.test/plivo/hangup.collision-nonce';
  const first = await check('GET', '/plivo/answer', {}, answer, nonce, 'test-token', (res) => {
    res.setHeader('Content-Type', 'text/xml');
    res.end('<Response>answer</Response>');
  });
  const other = await check('GET', '/plivo/hangup', {}, hangup, nonce);
  assert.equal(first.body, '<Response>answer</Response>');
  assert.equal(other.status, 403);
  assert.notEqual(other.body, first.body);
});

test('an answer callback replays its XML and content type', async (t) => {
  resetPlivoReplay();
  let hits = 0;
  const app = express();
  app.use(express.urlencoded({ extended: false }));
  app.post('/plivo/answer', verifyPlivoWebhook, (req, res) => {
    hits += 1;
    res.status(200).type('text/xml').send('<?xml version="1.0"?><Response><Dial/></Response>');
  });
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const origin = `http://127.0.0.1:${listeningPort(server)}`;
  const nonce = 'xml-replay';
  const fields = { CallUUID: 'xml-call' };
  const fieldString = Object.keys(fields).sort().map((key) => key + fields[key]).join('');
  const message = `https://voice.example.test/plivo/answer?${fieldString}.${nonce}`;
  const signature = createHmac('sha256', 'test-token').update(message).digest('base64');
  const post = () => fetch(`${origin}/plivo/answer`, {
    method: 'POST',
    body: new URLSearchParams(fields),
    headers: {
      'X-Plivo-Signature-V3-Nonce': nonce,
      'X-Plivo-Signature-V3': signature,
    },
  });
  const first = await post();
  const second = await post();
  const firstBody = await first.text();
  const secondBody = await second.text();
  assert.equal(first.status, 200);
  assert.equal(second.status, 200);
  assert.match(first.headers.get('content-type'), /text\/xml/);
  assert.equal(secondBody, firstBody);
  assert.match(firstBody, /<Dial\/>/);
  assert.equal(hits, 1);
});

test('an expired replay is a cache miss when nothing else has arrived', async () => {
  const nonce = 'expired-nonce';
  const message = 'https://voice.example.test/plivo/answer.expired-nonce';
  let hits = 0;
  await check('GET', '/plivo/answer', {}, message, nonce, 'test-token', (res) => {
    hits += 1;
    res.statusCode = 200;
    res.end('first');
  });
  expirePlivoReplay(nonce);
  const again = await check('GET', '/plivo/answer', {}, message, nonce, 'test-token', (res) => {
    hits += 1;
    res.statusCode = 200;
    res.end('second');
  });
  assert.equal(hits, 2);
  assert.equal(again.body, 'second');
});

test('a 4xx response is not replayed, so a retry runs the handler', async () => {
  const nonce = 'four-xx-nonce';
  const message = 'https://voice.example.test/plivo/answer.four-xx-nonce';
  let hits = 0;
  const rejected = await check('GET', '/plivo/answer', {}, message, nonce, 'test-token', (res) => {
    hits += 1;
    res.statusCode = 400;
    res.end('bad');
  });
  assert.equal(rejected.status, 400);
  const retried = await check('GET', '/plivo/answer', {}, message, nonce, 'test-token', (res) => {
    hits += 1;
    res.statusCode = 200;
    res.setHeader('Content-Type', 'text/xml; charset=utf-8');
    res.end('<Response>retried</Response>');
  });
  assert.equal(hits, 2);
  assert.equal(retried.status, 200);
  assert.equal(retried.body, '<Response>retried</Response>');
});

test('a real disconnect still replays the handler result to a retry', async (t) => {
  const xml = '<?xml version="1.0"?><Response><Dial/></Response>';
  let hits = 0;
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const app = express();
  app.get('/plivo/answer', verifyPlivoWebhook, (_req, res) => {
    hits += 1;
    gate.then(() => {
      res.status(200).type('text/xml').send(xml);
    });
  });
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const port = listeningPort(server);
  const nonce = 'real-disconnect';
  const signature = createHmac('sha256', 'test-token')
    .update(`https://voice.example.test/plivo/answer.${nonce}`)
    .digest('base64');
  const headers = {
    'X-Plivo-Signature-V3-Nonce': nonce,
    'X-Plivo-Signature-V3': signature,
  };

  const first = http.request({ hostname: '127.0.0.1', port, path: '/plivo/answer', headers });
  first.on('error', () => {});
  first.end();
  await new Promise<void>((resolve, reject) => {
    const timer = setInterval(() => {
      if (hits === 1) {
        clearInterval(timer);
        clearTimeout(giveUp);
        resolve();
      }
    }, 5);
    const giveUp = setTimeout(() => {
      clearInterval(timer);
      reject(new Error('handler did not start'));
    }, 2000);
  });
  first.destroy();

  const retry = fetch(`http://127.0.0.1:${port}/plivo/answer`, { headers });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(hits, 1);
  release();
  const response = await retry;
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-type'), /text\/xml/);
  assert.equal(await response.text(), xml);
  assert.equal(hits, 1);
});
