import assert from 'node:assert/strict';
import path from 'node:path';
import { test } from 'node:test';
import { callsToCsv, recordingFileName } from '../server/call-list.ts';
import { config, ROOT } from '../server/config.ts';
import {
  fetchRecording,
  recordingExtension,
  recordingResponseName,
  usesDemoRecording,
} from '../server/recordings.ts';

const demo = {
  uuid: 'demo-0042',
  from: '9876543210',
  to: '+918031792130',
  direction: 'inbound',
  status: 'completed',
  startedAt: '2026-01-02T04:00:00.000Z',
  answeredAt: '2026-01-02T04:00:05.000Z',
  endedAt: '2026-01-02T04:01:09.000Z',
  durationSec: 64,
  hangupCause: null,
  recordingUrl: 'https://media.plivo.com/v1/Account/DEMO/Recording/demo-0042.mp3',
};

test('a demo recording is named mp3 before it is read, and a configured call keeps wav', async () => {
  const saved = {
    recordingFormat: config.recordingFormat,
    authId: config.authId,
    authToken: config.authToken,
    sampleRecordingFile: config.sampleRecordingFile,
  };

  try {
    config.recordingFormat = 'wav';
    config.authId = '';
    config.authToken = '';

    assert.equal(path.isAbsolute(config.sampleRecordingFile), true);
    assert.equal(config.sampleRecordingFile, path.join(ROOT, 'assets', 'sample-recording.mp3'));
    assert.equal(usesDemoRecording(demo), true);

    const responseName = recordingResponseName(demo);
    const archiveName = recordingFileName(demo);
    assert.equal(recordingExtension(demo), 'mp3');
    assert.equal(responseName, 'call-demo-0042.mp3');
    assert.equal(archiveName, 'recordings/2026-01-02-04-00-00_demo-0042.mp3');
    assert.ok((await callsToCsv([demo], new Map())).includes(`"${archiveName}"`));

    const played = await fetchRecording(demo);
    assert.equal(played.type, 'audio/mpeg');
    assert.ok(played.body.length > 1000);

    config.sampleRecordingFile = path.join(ROOT, 'assets', 'missing-sample.mp3');
    const unread = { ...demo, uuid: 'demo-0099' };
    await assert.rejects(fetchRecording(unread), (err: Error & { status?: number }) => {
      assert.equal(err.message, 'The demo sample could not be loaded.');
      assert.equal(err.status, 500);
      return true;
    });
    assert.equal(recordingResponseName(unread), 'call-demo-0099.mp3');
    assert.equal(
      recordingFileName(unread),
      'recordings/2026-01-02-04-00-00_demo-0099.mp3',
    );
    assert.ok(
      (await callsToCsv([unread], new Map())).includes(
        '"recordings/2026-01-02-04-00-00_demo-0099.mp3"',
      ),
    );

    config.authId = 'MA_TEST';
    config.authToken = 'token';
    assert.equal(usesDemoRecording(demo), false);
    assert.equal(recordingExtension(demo), 'wav');
    assert.equal(recordingResponseName(demo), 'call-demo-0042.wav');
    const liveArchive = recordingFileName(demo);
    assert.equal(liveArchive, 'recordings/2026-01-02-04-00-00_demo-0042.wav');
    assert.ok((await callsToCsv([demo], new Map())).includes(`"${liveArchive}"`));
  } finally {
    config.recordingFormat = saved.recordingFormat;
    config.authId = saved.authId;
    config.authToken = saved.authToken;
    config.sampleRecordingFile = saved.sampleRecordingFile;
  }
});
