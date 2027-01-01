import { useEffect, useState, useMemo } from 'react';
import { ArrowLeft, Trophy, Clock, ChevronRight, Download, Search } from 'lucide-react';
import { api, formatDuration, formatTime } from '../api';
import { ContestDetail, ContestSummary } from '../types';
import { Button3D } from './Button3D';

const ALWAYS_OPEN_MS = 365 * 24 * 3600 * 1000;

function isAlwaysOpen(c: ContestSummary): boolean {
  return Date.parse(c.ends_at) - Date.parse(c.starts_at) > ALWAYS_OPEN_MS;
}

function getContestProgress(c: ContestSummary): number {
  const now = Date.now();
  const start = Date.parse(c.starts_at);
  const end = Date.parse(c.ends_at);
  if (now <= start) return 0;
  if (now >= end) return 100;
  return Math.round(((now - start) / Math.max(1, end - start)) * 100);
}

function StateBadge({ state }: { state: ContestSummary['state'] }) {
  const names = { running: 'Live', upcoming: 'Upcoming', ended: 'Ended' };
  return <span className={`badge ${state}`}>{names[state]}</span>;
}

function useScrollReveal(dep: unknown) {
  useEffect(() => {
    const els = document.querySelectorAll('.scroll-reveal');
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add('is-revealed');
          }
        });
      },
      { threshold: 0.08 }
    );
    els.forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, [dep]);
}

interface ContestsListProps {
  onToast: (msg: string) => void;
}

export function ContestsListView({ onToast }: ContestsListProps) {
  const [contests, setContests] = useState<ContestSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState('');
  const [stateFilter, setStateFilter] = useState<'all' | 'running' | 'upcoming' | 'ended'>('all');

  useEffect(() => {
    let active = true;
    api<ContestSummary[]>('/api/contests')
      .then((list) => {
        if (active) setContests(list);
      })
      .catch((err) => onToast(err.message))
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [onToast]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return contests.filter((c) => {
      if (stateFilter !== 'all' && c.state !== stateFilter) return false;
      if (q && !c.title.toLowerCase().includes(q) && !c.slug.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [contests, query, stateFilter]);

  useScrollReveal(filtered.length);

  return (
    <main className="single contests-scroll-shell">
      <section className="panel glass-card scroll-reveal is-revealed">
        <div className="section-heading-row">
          <div>
            <h2>Contests</h2>
          </div>
          <Trophy size={20} className="accent-icon" />
        </div>

        <div className="filter-bar contests-filter-bar">
          <div className="search-field">
            <Search size={14} />
            <input
              type="search"
              placeholder="Search contests…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          <div className="segmented">
            {([
              { id: 'all', label: 'All' },
              { id: 'running', label: 'Live' },
              { id: 'upcoming', label: 'Upcoming' },
              { id: 'ended', label: 'Ended' },
            ] as const).map((tab) => (
              <Button3D
                key={tab.id}
                variant="tab"
                active={stateFilter === tab.id}
                onClick={() => setStateFilter(tab.id)}
              >
                {tab.label}
              </Button3D>
            ))}
          </div>
        </div>

        <div className="contest-glass-grid">
          {filtered.map((c) => {
            const pct = getContestProgress(c);
            return (
              <Button3D
                key={c.slug}
                variant="card"
                className="contest-glass-item scroll-reveal is-revealed"
                onClick={() => { location.hash = `#/c/${c.slug}`; }}
              >
                <div className="contest-item-top">
                  <strong>{c.title}</strong>
                  <StateBadge state={c.state} />
                </div>
                {c.description && <p className="contest-item-desc">{c.description}</p>}
                {c.state === 'running' && !isAlwaysOpen(c) && (
                  <div className="contest-progress-wrap">
                    <div className="progress-track">
                      <div className="progress-fill" style={{ width: `${pct}%` }} />
                    </div>
                    <span className="mono hint">{pct}% elapsed</span>
                  </div>
                )}
                <div className="contest-item-meta">
                  <span><Clock size={13} /> {formatTime(c.starts_at)}</span>
                  <span>{isAlwaysOpen(c) ? 'Always open' : `Ends ${formatTime(c.ends_at)}`}</span>
                </div>
                <span className="contest-enter-link">
                  Open contest <ChevronRight size={14} />
                </span>
              </Button3D>
            );
          })}
        </div>

        <table className="clickable contests-table">
          <thead>
            <tr>
              <th>Contest</th>
              <th>Starts</th>
              <th>Ends</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {filtered.map((c) => (
              <tr key={c.slug} onClick={() => { location.hash = `#/c/${c.slug}`; }}>
                <td><strong>{c.title}</strong></td>
                <td className="mono">{formatTime(c.starts_at)}</td>
                <td className="mono">{isAlwaysOpen(c) ? 'Always open' : formatTime(c.ends_at)}</td>
                <td><StateBadge state={c.state} /></td>
              </tr>
            ))}
          </tbody>
        </table>

        {!loading && filtered.length === 0 && (
          <p className="hint empty-msg">{contests.length === 0 ? 'No contests.' : 'No matches.'}</p>
        )}
      </section>
    </main>
  );
}

interface ContestDetailProps {
  slug: string;
  currentUsername: string;
  onToast: (msg: string) => void;
}

export function ContestDetailView({ slug, currentUsername, onToast }: ContestDetailProps) {
  const [contest, setContest] = useState<ContestDetail | null>(null);
  const [clockText, setClockText] = useState('');

  useEffect(() => {
    let active = true;
    const load = () => {
      api<ContestDetail>(`/api/contests/${encodeURIComponent(slug)}`)
        .then((c) => {
          if (active) setContest(c);
        })
        .catch((err) => onToast(err.message));
    };
    load();
    const refresh = window.setInterval(load, 10000);
    return () => {
      active = false;
      window.clearInterval(refresh);
    };
  }, [slug, onToast]);

  useEffect(() => {
    if (!contest) return;
    const tick = () => {
      const now = Date.now();
      const start = Date.parse(contest.starts_at);
      const end = Date.parse(contest.ends_at);
      if (now < start) setClockText(`Starts in ${formatDuration(start - now)}`);
      else if (now < end) setClockText(isAlwaysOpen(contest) ? 'Always open' : `Ends in ${formatDuration(end - now)}`);
      else setClockText('Contest over');
    };
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [contest]);

  useScrollReveal(contest?.slug);

  const exportCsv = () => {
    if (!contest) return;
    const headers = ['Rank', 'Name', 'Solved', 'Penalty', ...contest.problems.map((p) => p.letter)];
    const rows = contest.leaderboard.map((row, idx) => [
      idx + 1,
      row.username,
      row.solved,
      row.penalty,
      ...contest.problems.map((p) => {
        const cell = row.problems[p.slug];
        if (!cell) return '';
        if (cell.solved) return `+${cell.wrong || ''} (${cell.time}m)`;
        return cell.wrong ? `-${cell.wrong}` : '';
      }),
    ]);
    const csv = [headers, ...rows].map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${contest.slug}-leaderboard.csv`;
    a.click();
    URL.revokeObjectURL(url);
    onToast(`Exported ${contest.slug}-leaderboard.csv`);
  };

  if (!contest) {
    return (
      <main className="single contests-scroll-shell">
        <section className="panel glass-card">
          <p className="hint">Loading contest…</p>
        </section>
      </main>
    );
  }

  const labels = contest.problems.map((p) => p.letter);

  return (
    <main className="single contests-scroll-shell">
      <section className="panel glass-card scroll-reveal is-revealed">
        <a href="#/contests" className="back back-link">
          <ArrowLeft size={14} /> All contests
        </a>
        <div className="section-heading-row">
          <div>
            <h2>{contest.title}</h2>
            <div className="hint mono">
              {isAlwaysOpen(contest) ? 'Open any time' : `${formatTime(contest.starts_at)} – ${formatTime(contest.ends_at)}`}
            </div>
          </div>
          <StateBadge state={contest.state} />
        </div>

        <div className="clock">{clockText}</div>
        <div className="statement">{contest.description}</div>

        <h3>Problems</h3>
        {contest.problems.length > 0 ? (
          <table className="clickable">
            <thead>
              <tr>
                <th>#</th>
                <th>Problem</th>
                <th>You</th>
              </tr>
            </thead>
            <tbody>
              {contest.problems.map((p) => (
                <tr key={p.letter} onClick={() => { location.hash = `#/c/${slug}/${p.letter}`; }}>
                  <td className="mono"><strong>{p.letter}</strong></td>
                  <td>{p.title}</td>
                  <td>
                    {p.solved ? (
                      <span className="yes">✓ Solved</span>
                    ) : p.tries > 0 ? (
                      <span className="no">✗ {p.tries} {p.tries === 1 ? 'try' : 'tries'}</span>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="hint">The problems appear when the contest starts.</p>
        )}
      </section>

      <section className="panel glass-card scroll-reveal is-revealed contest-glass-band">
        <div className="row-between">
          <h3>Leaderboard</h3>
          <Button3D variant="secondary" className="btn-icon" onClick={exportCsv}>
            <Download size={14} />
            <span>Export CSV</span>
          </Button3D>
        </div>
        <div className="table-wrap">
          <table className="board">
            <thead>
              <tr>
                <th>Rank</th>
                <th>Name</th>
                <th>Solved</th>
                <th>Penalty</th>
                {labels.map((l) => <th key={l}>{l}</th>)}
              </tr>
            </thead>
            <tbody>
              {contest.leaderboard.length === 0 ? (
                <tr>
                  <td colSpan={4 + labels.length} className="hint">No results yet.</td>
                </tr>
              ) : (
                contest.leaderboard.map((row, idx) => (
                  <tr key={row.username} className={row.username === currentUsername ? 'me' : ''}>
                    <td className="mono">{idx + 1}</td>
                    <td>{row.username}</td>
                    <td className="mono">{row.solved}</td>
                    <td className="mono">{row.penalty}</td>
                    {contest.problems.map((p) => {
                      const cell = row.problems[p.slug];
                      if (cell?.solved) {
                        return (
                          <td key={p.letter} className="solved">
                            {cell.wrong ? `+${cell.wrong}` : '+'}
                            <small>{cell.time} min</small>
                          </td>
                        );
                      }
                      if (cell?.wrong) {
                        return <td key={p.letter} className="tried">−{cell.wrong}</td>;
                      }
                      return <td key={p.letter} />;
                    })}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </main>
  );
}
