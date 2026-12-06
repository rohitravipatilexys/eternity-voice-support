import { Link } from 'react-router-dom';

/** Each card is a link into the filtered history, not just a number. */
const CARDS = [
  { key: 'ringing', cls: 'stat-ringing', label: 'Ringing now', count: 'ringing' },
  { key: 'in-progress', cls: 'stat-active', label: 'In progress', count: 'in-progress' },
  { key: 'completed', cls: 'stat-handled', label: 'Handled', count: 'completed' },
  { key: 'missed', cls: 'stat-missed', label: 'Missed', count: 'missed' },
];

export default function Stats({ counts }) {
  return (
    <section className="stats" aria-label="Call statistics">
      {CARDS.map((card) => (
        <Link key={card.key} className={`stat ${card.cls}`} to={`/calls?filter=${card.key}`}>
          <span className="stat-top">
            <span className="stat-dot" aria-hidden="true" />
            <span className="stat-label">{card.label}</span>
          </span>
          <span className="stat-value">{counts[card.count] ?? 0}</span>
          <span className="stat-go" aria-hidden="true">
            View all &rarr;
          </span>
        </Link>
      ))}
    </section>
  );
}
