/**
 * The listening radar: the handset at the centre of rings that expand and fade
 * outward. Colour comes from `currentColor`, so whatever wraps it sets the
 * tone — green registered, amber connecting, red failed.
 *
 * It was built for the standby card. When that card was folded into the header
 * the obvious move was a plain dot, but keeping the radar keeps the one piece
 * of character the console has; it just runs smaller.
 */
export default function Radar({ size = 34 }) {
  return (
    <svg className="radar" viewBox="0 0 80 80" width={size} height={size} aria-hidden="true">
      <circle className="radar-ring radar-ring-3" cx="40" cy="40" r="37" />
      <circle className="radar-ring radar-ring-2" cx="40" cy="40" r="28" />
      <circle className="radar-ring radar-ring-1" cx="40" cy="40" r="19" />
      <circle className="radar-core" cx="40" cy="40" r="14" />
      {/* The stroke width is pre-multiplied to survive the 0.72 scale. */}
      <g transform="translate(40 40) scale(0.72) translate(-12 -12)">
        <path
          className="radar-glyph"
          d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.3 1.8.6 2.6a2 2 0 0 1-.5 2.1L8.1 9.5a16 16 0 0 0 6 6l1.1-1.1a2 2 0 0 1 2.1-.5c.8.3 1.7.5 2.6.6a2 2 0 0 1 1.7 2z"
        />
      </g>
    </svg>
  );
}
