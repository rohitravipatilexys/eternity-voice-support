import type { AriaRole } from 'react';
import type { CallRecord } from '../../../shared/contracts.ts';
import { api } from '../lib/api.ts';
import { useMediaQuery } from '../lib/useMediaQuery.ts';
import { useContactsContext } from '../lib/ContactsProvider.tsx';
import { isOutbound, otherParty } from '../../../shared/call-state.ts';
import { outcomeOf, recordingStateOf } from '../lib/call-tone.ts';
import { fmtNumber } from '../lib/phone-format.ts';
import { callDuration, fmtDuration, fmtIst } from '../lib/time-format.ts';

/**
 * Where the table stops being a table and becomes one card per call.
 *
 * Measured: the seven columns need 853px, and below about 920px of viewport
 * — once the sider is lying down and the gutters are paid for — there is no
 * longer that much to give it. Cards are better than a column of Recording
 * that has scrolled off the right-hand edge.
 *
 * The .98 is not superstition: at an emulated 767px viewport with
 * devicePixelRatio 2.0000000298, `max-width: 767px` evaluated false while
 * `max-width: 768px` was true. Fractional ratios are normal with Windows
 * display scaling, and an integer bound leaves a one-pixel hole.
 */
const STACK_BELOW = '(max-width: 919.98px)';

function PlayIcon() {
  return (
    <svg viewBox="0 0 24 24" width="13" height="13" fill="currentColor" aria-hidden="true">
      <path d="M7 4l13 8-13 8z" />
    </svg>
  );
}

function DownloadIcon() {
  return (
    <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 3v12m-5-5 5 5 5-5M4 20h16" />
    </svg>
  );
}

/**
 * The other end of the call: the name when the phone book has one, the number
 * when it does not.
 *
 * The name replaces the number rather than sitting above it. That is how the
 * reference draws the Contact column — the name in the cell, the number in a
 * hidden one beside it — and it is the better column: a name and a number
 * stacked in every row made the table twice as tall for a second line that
 * was only ever read when the first one was missing.
 *
 * The number is not thrown away. It stays as the cell's tooltip, so hovering
 * answers "which of their numbers was this?" without the column carrying it
 * all day; and the search still matches on digits, so typing a number finds
 * the call even though the row shows a name.
 */
function Party({ value, countryCode, withFirm = false }) {
  const { lookup } = useContactsContext();
  const number = fmtNumber(value, countryCode);
  const contact = lookup(value);

  if (!contact) return number;

  /* The admin's table carries the number in a column of its own, so the name
     cell has room for the firm under it — which is how the reference draws
     that screen. On the agent's table the number IS the tooltip, because
     there is nowhere else for it to go. */
  if (withFirm && contact.company) {
    return (
      <span className="party">
        <span className="party-name">{contact.name}</span>
        <span className="party-num">{contact.company}</span>
      </span>
    );
  }
  return <span title={withFirm ? undefined : number}>{contact.name}</span>;
}

/**
 * The call list, in the reference's columns.
 *
 * It used to show Status / From / To / Started / Duration / Cause /
 * Recording. Two of those columns were this console on every single row, and
 * "Cause" was Plivo's own wording — "End Of XML Instructions" meant nothing
 * to anyone reading it. The reference asks the three questions a desk
 * actually has: who, what happened, and is the audio safe.
 *
 * Playback is one shared bar pinned to the window rather than a player in every
 * row. The page owns it; this table only says which call was asked for.
 */
export default function CallsTable({
  calls,
  countryCode,
  emptyMessage = 'No calls yet. Dial the support number to see it appear here.',
  onPlay,
  playingUuid = null,
  showNumber = false,
  id,
  role,
  labelledBy,
}: {
  calls: CallRecord[];
  countryCode: string;
  emptyMessage?: string;
  onPlay: (call: CallRecord) => void;
  playingUuid?: string | null;
  showNumber?: boolean;
  id?: string;
  role?: AriaRole;
  labelledBy?: string;
}) {
  const stacked = useMediaQuery(STACK_BELOW);

  return (
    /* The class goes on the wrapper, not the table: the stacked rules also
       have to reach the wrapper's own overflow.

       The wrapper also takes the console's tabpanel role. It used to sit in a
       <div class="panel-body"> there and nowhere else, which meant the three
       list pages had two different shapes and needed two sets of rules to
       scroll the same way — and they did not scroll the same way. One shape
       now: .panel > .table-wrap, on every page. */
    <div
      className={`table-wrap${stacked ? ' stacked' : ''}`}
      id={id}
      role={role}
      aria-labelledby={labelledBy}
    >
      <table className="calls">
        <thead>
          <tr>
            <th scope="col">Date and time (IST)</th>
            <th scope="col">Direction</th>
            <th scope="col">Contact</th>
            {showNumber ? <th scope="col">Number</th> : null}
            <th scope="col">Outcome</th>
            <th scope="col">Duration</th>
            <th scope="col">Recording</th>
            <th scope="col">
              <span className="visually-hidden">Playback</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {calls.length === 0 ? (
            <tr className="empty">
              <td colSpan={showNumber ? 8 : 7}>{emptyMessage}</td>
            </tr>
          ) : (
            calls.map((call) => {
              const out = isOutbound(call);
              const outcome = outcomeOf(call);
              const recording = recordingStateOf(call);
              const playing = playingUuid === call.uuid;

              return (
                /* data-label feeds the stacked card layout on narrow screens,
                   where the <thead> is hidden and each cell prints its own
                   heading from this attribute. */
                <tr key={call.uuid} className={playing ? 'row-open' : undefined}>
                  <td data-label="Date and time">{fmtIst(call.startedAt)}</td>

                  <td data-label="Direction">
                    <span className="dir">
                      <span className="dir-arrow" aria-hidden="true">
                        {out ? '↗' : '↙'}
                      </span>
                      {out ? 'Outgoing' : 'Incoming'}
                    </span>
                  </td>

                  <td className="num" data-label="Contact">
                    <Party
                      value={otherParty(call)}
                      countryCode={countryCode}
                      withFirm={showNumber}
                    />
                  </td>

                  {showNumber ? (
                    <td className="num" data-label="Number">
                      {fmtNumber(otherParty(call), countryCode)}
                    </td>
                  ) : null}

                  <td data-label="Outcome">
                    <span className={`pill pill-${outcome.tone}`}>{outcome.label}</span>
                  </td>

                  <td data-label="Duration">{fmtDuration(callDuration(call))}</td>

                  <td data-label="Recording">
                    <span className={`pill pill-${recording.tone}`}>{recording.label}</span>
                  </td>

                  <td data-label="Playback">
                    {call.recordingUrl ? (
                      <span className="rec-actions">
                        <button
                          type="button"
                          className="btn-link"
                          onClick={() => onPlay && onPlay(call)}
                          aria-pressed={playing}
                        >
                          <PlayIcon />
                          {playing ? 'Playing' : 'Play'}
                        </button>
                        {/* A real link, so "save as" and middle-click work the
                            way they do everywhere else. */}
                        <a
                          className="btn-link"
                          href={api.recordingUrl(call.uuid)}
                          download
                          title="Download this recording"
                        >
                          <DownloadIcon />
                          Download
                        </a>
                      </span>
                    ) : (
                      <span className="muted">—</span>
                    )}
                  </td>
                </tr>
              );
            })
          )}
        </tbody>
      </table>
    </div>
  );
}
