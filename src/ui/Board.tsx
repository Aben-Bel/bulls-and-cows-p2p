import { useEffect, useRef } from 'react';
import type { Turn } from '../game/state';

interface ColumnProps {
  title: string;
  turns: Turn[];
  pending?: string | null;
  testId: string;
}

function Column({ title, turns, pending, testId }: ColumnProps) {
  const end = useRef<HTMLLIElement>(null);
  useEffect(() => { end.current?.scrollIntoView({ block: 'nearest' }); }, [turns.length, pending]);
  return (
    <div className="column" data-testid={testId}>
      <div className="col-head">
        <span>{title}</span>
        <span className="chip bull" title="Bulls: right digit, right place">B</span>
        <span className="chip cow" title="Cows: right digit, wrong place">C</span>
      </div>
      <ol className="turns">
        {turns.length === 0 && !pending && <li className="empty">No guesses yet</li>}
        {turns.map((t, i) => (
          <li key={i} className={`turn${t.bulls === 4 ? ' solved' : ''}`} data-guess={t.guess}>
            <span className="round">{i + 1}</span>
            <span className="digits">{t.guess.split('').map((d, j) => <span key={j} className="d">{d}</span>)}</span>
            <span className={`n bull${t.bulls ? ' on' : ''}`} data-testid="bulls">{t.bulls}</span>
            <span className={`n cow${t.cows ? ' on' : ''}`} data-testid="cows">{t.cows}</span>
          </li>
        ))}
        {pending && (
          <li className="turn pending">
            <span className="round">{turns.length + 1}</span>
            <span className="digits">{pending.split('').map((d, j) => <span key={j} className="d">{d}</span>)}</span>
            <span className="n">…</span><span className="n">…</span>
          </li>
        )}
        <li ref={end} className="end" aria-hidden="true" />
      </ol>
    </div>
  );
}

export function Board({ mine, pending, theirs, oppName }: { mine: Turn[]; pending: string | null; theirs: Turn[]; oppName: string }) {
  return (
    <div className="boards">
      <Column title="You" turns={mine} pending={pending} testId="my-board" />
      <Column title={oppName} turns={theirs} testId="their-board" />
    </div>
  );
}
