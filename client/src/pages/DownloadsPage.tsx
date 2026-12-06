import { useCallback, useEffect, useRef, useState } from 'react';
import AppShell from '../components/AppShell.tsx';
import { api } from '../lib/api.ts';

/** YYYY-MM-DD in the browser's own day, which is what the pickers speak. */
function isoDay(date) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function startOfMonth() {
  const now = new Date();
  return isoDay(new Date(now.getFullYear(), now.getMonth(), 1));
}

/**
 * "about 742 MB", and smaller units when that would read as "about 0 MB".
 *
 * Deliberately coarse: the number comes from durations, not from files that
 * have been read, so a second decimal would be precision the estimate has not
 * earned. The word "about" in the sentence is doing honest work.
 */
function fmtSize(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 MB';
  const mb = bytes / (1024 * 1024);
  if (mb >= 1024) return `${(mb / 1024).toFixed(1)} GB`;
  if (mb >= 10) return `${Math.round(mb)} MB`;
  if (mb >= 1) return `${mb.toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function plural(n, word) {
  return `${n} ${word}${n === 1 ? '' : 's'}`;
}

/** Whole minutes left, rounded up so "1 minute" never means "already gone". */
function minutesLeft(expiresAt, now) {
  const ms = new Date(expiresAt).getTime() - now;
  return ms <= 0 ? 0 : Math.ceil(ms / 60000);
}

function WarnIcon({ tone }: { tone?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width="16"
      height="16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      className={tone === 'red' ? 'alert-icon alert-icon-red' : 'alert-icon'}
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v6M12 17h.01" />
    </svg>
  );
}

/**
 * Downloads: a date range in, a ZIP of recordings and the call list out.
 *
 * The three rules the requirements put on this page are all visible on it
 * rather than hidden in a failure. The range is refused in words as soon as
 * it is too long, instead of after a build. The size is shown before anything
 * is written, so nobody starts a 700MB archive by accident. And the hour the
 * link lives for is counted down on screen, because "it expired" is a much
 * worse thing to learn from a 404.
 *
 * The server decides all three — this page never re-implements the month rule
 * or the size estimate, it asks and prints the answer. One place to be wrong
 * is better than two places that quietly disagree.
 */
export default function DownloadsPage({ creds, onSignOut }) {
  const admin = creds && creds.role === 'admin';

  const [from, setFrom] = useState(startOfMonth);
  const [to, setTo] = useState(() => isoDay(new Date()));

  const [estimate, setEstimate] = useState(null);
  const [rangeError, setRangeError] = useState('');
  const [checking, setChecking] = useState(true);

  const [archive, setArchive] = useState(null);
  const [building, setBuilding] = useState(false);
  const [buildError, setBuildError] = useState('');

  /* Drives the countdown, and the moment the link stops being offered. */
  const [now, setNow] = useState(() => Date.now());

  const unauthorised = useCallback(
    (err) => {
      if (err && err.status === 401) {
        onSignOut();
        return true;
      }
      return false;
    },
    [onSignOut],
  );

  /* The estimate follows the dates. A short wait keeps a half-typed year
     ("0002-11-01", on the way to 2026) from asking the server anything. */
  const sequence = useRef(0);
  useEffect(() => {
    const mine = ++sequence.current;
    setChecking(true);

    const timer = setTimeout(() => {
      api
        .downloadsEstimate(from, to)
        .then((body) => {
          if (sequence.current !== mine) return;
          setEstimate(body);
          setRangeError(body.error || '');
        })
        .catch((err) => {
          if (sequence.current !== mine || unauthorised(err)) return;
          setEstimate(null);
          setRangeError(err.message || 'Could not check that date range.');
        })
        .finally(() => {
          if (sequence.current === mine) setChecking(false);
        });
    }, 250);

    return () => clearTimeout(timer);
  }, [from, to, unauthorised]);

  /* Once every half minute is enough for a countdown measured in minutes. */
  useEffect(() => {
    if (!archive) return undefined;
    const timer = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(timer);
  }, [archive]);

  const expired = archive ? minutesLeft(archive.expiresAt, now) === 0 : false;
  const nothingToDo = !!estimate && estimate.calls === 0;
  const blocked = rangeError !== '' || nothingToDo || checking;

  async function createZip() {
    setBuilding(true);
    setBuildError('');
    setArchive(null);
    try {
      const built = await api.createDownload(from, to);
      setNow(Date.now());
      setArchive(built);
    } catch (err) {
      if (!unauthorised(err)) setBuildError(err.message || 'Could not create the ZIP.');
    } finally {
      setBuilding(false);
    }
  }

  function estimateLine() {
    if (checking) return 'Checking that date range…';
    if (rangeError) return 'No range to download';
    if (!estimate) return '—';
    if (estimate.calls === 0) return 'No calls in that range';
    return `${plural(estimate.calls, 'call')}, ${plural(
      estimate.recordings,
      'recording',
    )}, about ${fmtSize(estimate.bytes)}`;
  }

  return (
    <AppShell
      title="Downloads"
      subtitle={admin ? 'Every call on the console' : 'Your own calls'}
      creds={creds}
      onSignOut={onSignOut}
    >
      <div className="book book-aside">
        <section className="panel">
          <div className="panel-head">
            <h2>Download recordings and call list</h2>
          </div>

          <div className="panel-body dl-body">
            <p className="dl-sub dl-note">
              {admin ? 'Covers all calls.' : 'Covers your own calls.'} One month at most; a day or
              a week is simply a shorter range.
            </p>

            <div className="dl-range">
              <label className="dl-date">
                <span className="field-label">From</span>
                <input
                  className="text-field"
                  type="date"
                  value={from}
                  onChange={(e) => setFrom(e.target.value)}
                />
              </label>
              <label className="dl-date">
                <span className="field-label">To</span>
                <input
                  className="text-field"
                  type="date"
                  value={to}
                  onChange={(e) => setTo(e.target.value)}
                />
              </label>
              <a
                className={`btn btn-default dl-csv${blocked ? ' is-disabled' : ''}`}
                href={api.callListUrl(from, to)}
                aria-disabled={blocked ? 'true' : undefined}
                onClick={(e) => {
                  if (blocked) e.preventDefault();
                }}
                download
              >
                Download call list (CSV)
              </a>
            </div>

            {rangeError ? (
              <div className="alert alert-red" role="alert">
                <WarnIcon tone="red" />
                <span>{rangeError}</span>
              </div>
            ) : null}

            <div className="player dl-bar">
              <div className="dl-grow">
                <b>{estimateLine()}</b>
                <div className="dl-sub">The ZIP includes the call list CSV.</div>
              </div>
              <button
                type="button"
                className="btn btn-primary"
                onClick={createZip}
                disabled={blocked || building}
              >
                {building ? 'Creating…' : 'Create ZIP'}
              </button>
            </div>

            {buildError ? (
              <div className="alert alert-red" role="alert">
                <WarnIcon tone="red" />
                <span>{buildError}</span>
              </div>
            ) : null}

            {archive ? (
              <>
                <h3 className="dl-heading">{expired ? 'Expired' : 'Ready'}</h3>

                {archive.failures && archive.failures.length > 0 ? (
                  <div className="alert" role="status">
                    <WarnIcon />
                    <span>
                      {plural(archive.failures.length, 'recording')} could not be fetched and{' '}
                      {archive.failures.length === 1 ? 'is' : 'are'} not in the ZIP. The call list
                      still has {archive.failures.length === 1 ? 'its' : 'their'} row.
                    </span>
                  </div>
                ) : null}

                <div className="player dl-bar">
                  <div className="dl-grow">
                    <b>{archive.filename}</b>
                    <div className="dl-sub">
                      {expired
                        ? 'The link has expired and the file has been deleted. Create the ZIP again to download it.'
                        : `${fmtSize(archive.bytes)} · Link expires in ${plural(
                            minutesLeft(archive.expiresAt, now),
                            'minute',
                          )}, then the file is deleted. Only you can use it.`}
                    </div>
                  </div>
                  {expired ? null : (
                    <a className="btn btn-green" href={api.downloadUrl(archive.id)} download>
                      Download
                    </a>
                  )}
                </div>
              </>
            ) : null}
          </div>
        </section>

        <section className="panel">
          <div className="panel-head">
            <h2>What you get</h2>
          </div>
          <div className="panel-body dl-body">
            <dl className="dl-facts">
              <dt>calls.csv</dt>
              <dd>
                One row per call: time, direction, contact, number, outcome, duration, and the
                name of the recording file beside it.
              </dd>

              <dt>recordings/</dt>
              <dd>
                One file per recorded call, named by date and call ID, so the folder reads in
                order and every file ties back to a row.
              </dd>

              <dt>SHA-256</dt>
              <dd>
                The last column holds a checksum of each archived recording, so a reader can check
                that the audio they were given is the audio that was sent. It is blank on the CSV
                downloaded on its own, where nothing has been read.
              </dd>

              <dt>One hour</dt>
              <dd>
                The ZIP is written on the server and deleted an hour later. Only the account that
                created it can use the link, and no record of the download is kept.
              </dd>
            </dl>
          </div>
        </section>
      </div>
    </AppShell>
  );
}
