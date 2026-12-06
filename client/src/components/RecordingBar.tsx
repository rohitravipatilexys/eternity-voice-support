import type { CSSProperties } from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../lib/api.ts';
import { useContactsContext } from '../lib/ContactsProvider.tsx';
import { otherParty } from '../../../shared/call-state.ts';
import { fmtNumber } from '../lib/phone-format.ts';
import { fmtDuration, fmtIstShort } from '../lib/time-format.ts';

function PlayIcon() {
  return (
    <svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor" aria-hidden="true">
      <path d="M7 4l13 8-13 8z" />
    </svg>
  );
}

function PauseIcon() {
  return (
    <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
      <path d="M8 5v14M16 5v14" />
    </svg>
  );
}

function CloseIcon() {
  return (
    <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
      <path d="M6 6l12 12M18 6L6 18" />
    </svg>
  );
}

/**
 * One player, at the foot of the card, as the reference has it.
 *
 * Every recorded row used to carry its own <audio>. That meant a browser
 * player in a 260px cell, twenty-five of them on a page, and a two-second
 * poll that had to be suspended whenever one was playing or the rebuilt table
 * would reset it mid-sentence. One bar outside the table ends all of that:
 * the list can refresh underneath while the audio keeps going.
 *
 * The controls are drawn rather than native because the native element is
 * 32px of browser chrome that looks like nothing else here, and the reference
 * draws a bar. The <audio> itself is still doing the work underneath.
 */
export default function RecordingBar({ call, countryCode = '', onClose }) {
  const audioRef = useRef(null);
  const trackRef = useRef(null);
  const [playing, setPlaying] = useState(false);
  const [at, setAt] = useState(0);
  const [total, setTotal] = useState(Number(call.recordingSeconds) || 0);

  const { lookup } = useContactsContext();
  const party = otherParty(call);
  const contact = lookup(party);
  const who = contact ? contact.name : fmtNumber(party, countryCode);

  /* A new call means a new source. Autoplay is deliberate — the agent asked
     for this by pressing Play on the row, so a bar that then needed a second
     press would be a control that ignored the first one. */
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    setAt(0);
    setTotal(Number(call.recordingSeconds) || 0);
    audio.play().catch(() => {
      // Autoplay can be refused before the page has been interacted with.
      setPlaying(false);
    });
  }, [call.uuid, call.recordingSeconds]);

  const toggle = useCallback(() => {
    const audio = audioRef.current;
    if (!audio) return;
    if (audio.paused) audio.play().catch(() => setPlaying(false));
    else audio.pause();
  }, []);

  /** Click anywhere on the track to jump there. */
  function seek(event) {
    const audio = audioRef.current;
    const node = trackRef.current;
    if (!audio || !node || !total) return;
    const box = node.getBoundingClientRect();
    const ratio = Math.min(Math.max((event.clientX - box.left) / box.width, 0), 1);
    audio.currentTime = ratio * total;
    setAt(audio.currentTime);
  }

  const pct = total > 0 ? Math.min(100, (at / total) * 100) : 0;

  return (
    <div className="player">
      <audio
        ref={audioRef}
        src={api.recordingUrl(call.uuid)}
        preload="metadata"
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => setPlaying(false)}
        onTimeUpdate={(event) => setAt(event.currentTarget.currentTime)}
        /* The stored length can be missing or wrong; the file itself is the
           authority once the browser has read its metadata. */
        onLoadedMetadata={(event) => {
          const seconds = event.currentTarget.duration;
          if (Number.isFinite(seconds) && seconds > 0) setTotal(seconds);
        }}
      />

      <button
        type="button"
        className="player-btn"
        onClick={toggle}
        aria-label={playing ? 'Pause' : 'Play'}
      >
        {playing ? <PauseIcon /> : <PlayIcon />}
      </button>

      <b className="player-who">
        {who}, {fmtIstShort(call.startedAt)}
      </b>

      {/* A real slider for the keyboard; the painted track is what you see. */}
      <div
        className="track"
        ref={trackRef}
        onMouseDown={seek}
        style={{ '--played': `${pct}%` } as CSSProperties}
        role="presentation"
      >
        <input
          type="range"
          className="track-input"
          min="0"
          max={Math.max(1, Math.round(total))}
          value={Math.round(at)}
          onChange={(event) => {
            const audio = audioRef.current;
            if (audio) audio.currentTime = Number(event.target.value);
            setAt(Number(event.target.value));
          }}
          aria-label="Seek within the recording"
        />
      </div>

      <span className="player-time">
        {fmtDuration(at)} / {fmtDuration(total)}
      </span>

      <button type="button" className="player-btn player-close" onClick={onClose} aria-label="Close the player">
        <CloseIcon />
      </button>
    </div>
  );
}
