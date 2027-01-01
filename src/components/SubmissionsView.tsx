import { useEffect, useState, useMemo } from 'react';
import { Activity, CheckCircle2, Clock, Code2, Search } from 'lucide-react';
import { api, formatMemory, formatTime, verdictClass } from '../api';
import { Submission } from '../types';

const LANG_LABEL: Record<string, string> = {
  cpp: 'C++17',
  c: 'C17',
  python: 'Python 3',
  javascript: 'JavaScript',
};

interface SubmissionsViewProps {
  onToast: (msg: string) => void;
}

export function SubmissionsView({ onToast }: SubmissionsViewProps) {
  const [rows, setRows] = useState<Submission[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState('');
  const [langFilter, setLangFilter] = useState<string>('all');

  useEffect(() => {
    let active = true;
    api<Submission[]>('/api/submissions')
      .then((list) => {
        if (active) setRows(list);
      })
      .catch((err) => onToast(err.message))
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [onToast]);

  const stats = useMemo(() => {
    const total = rows.length;
    const ac = rows.filter((s) => s.verdict === 'Accepted').length;
    const wa = rows.filter((s) => verdictClass(s.verdict) === 'wa').length;
    const tle = rows.filter((s) => verdictClass(s.verdict) === 'tle').length;
    const re = rows.filter((s) => verdictClass(s.verdict) === 're').length;
    const solvedSet = new Set(rows.filter((s) => s.verdict === 'Accepted' && s.problem_slug).map((s) => s.problem_slug!));
    const avgTime = ac > 0
      ? Math.round(rows.filter((s) => s.verdict === 'Accepted').reduce((sum, s) => sum + (s.time_ms || 0), 0) / ac)
      : 0;
    const rate = total > 0 ? Math.round((ac / total) * 100) : 0;
    return { total, ac, wa, tle, re, solved: solvedSet.size, avgTime, rate };
  }, [rows]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rows.filter((s) => {
      if (langFilter !== 'all' && s.language !== langFilter) return false;
      if (q && !(s.problem_slug || '').toLowerCase().includes(q) && !String(s.id).includes(q)) return false;
      return true;
    });
  }, [rows, query, langFilter]);

  return (
    <main className="single contests-scroll-shell">
      <div className="kpi-grid">
        <div className="panel glass-card kpi-card">
          <div className="kpi-label"><CheckCircle2 size={14} className="kpi-icon-ac" /> Problems Solved</div>
          <div className="kpi-value mono">{stats.solved}</div>
        </div>
        <div className="panel glass-card kpi-card">
          <div className="kpi-label"><Code2 size={14} className="accent-icon-sm" /> Total Submissions</div>
          <div className="kpi-value mono">{stats.total}</div>
        </div>
        <div className="panel glass-card kpi-card">
          <div className="kpi-label"><Activity size={14} className="accent-icon-sm" /> Acceptance Rate</div>
          <div className="kpi-value mono">{stats.rate}%</div>
        </div>
        <div className="panel glass-card kpi-card">
          <div className="kpi-label"><Clock size={14} className="accent-icon-sm" /> Avg. AC Time</div>
          <div className="kpi-value mono">{stats.avgTime} ms</div>
        </div>
      </div>

      <section className="panel glass-card">
        <div className="section-heading-row">
          <div>
            <h2>Verdicts</h2>
          </div>
          <div className="legend-row">
            <span className="legend-item"><i className="dot ac" /> {stats.ac}</span>
            <span className="legend-item"><i className="dot wa" /> {stats.wa}</span>
            <span className="legend-item"><i className="dot tle" /> {stats.tle}</span>
            <span className="legend-item"><i className="dot re" /> {stats.re}</span>
          </div>
        </div>
        <div className="breakdown-bar" role="img" aria-label="Verdict distribution">
          {stats.total === 0 ? (
            <div className="breakdown-empty" />
          ) : (
            <>
              <span className="seg ac" style={{ width: `${(stats.ac / stats.total) * 100}%` }} />
              <span className="seg wa" style={{ width: `${(stats.wa / stats.total) * 100}%` }} />
              <span className="seg tle" style={{ width: `${(stats.tle / stats.total) * 100}%` }} />
              <span className="seg re" style={{ width: `${(stats.re / stats.total) * 100}%` }} />
            </>
          )}
        </div>
      </section>

      <section className="panel glass-card">
        <div className="filter-bar">
          <div className="search-field">
            <Search size={14} />
            <input
              type="search"
              placeholder="Search problem slug or #ID…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          <select value={langFilter} onChange={(e) => setLangFilter(e.target.value)} aria-label="Filter by language">
            <option value="all">All languages</option>
            <option value="cpp">C++17</option>
            <option value="c">C17</option>
            <option value="python">Python 3</option>
            <option value="javascript">JavaScript</option>
          </select>
        </div>

        <div className="table-wrap">
          <table className="clickable">
            <thead>
              <tr>
                <th>#</th>
                <th>Problem</th>
                <th>Language</th>
                <th>Verdict</th>
                <th>Time</th>
                <th>Memory</th>
                <th>Contest</th>
                <th>Submitted</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((s) => (
                <tr
                  key={s.id}
                  onClick={() => {
                    if (s.problem_slug) {
                      location.hash = `#/p/${s.problem_slug}`;
                      onToast(`Opened ${s.problem_slug}`);
                    }
                  }}
                >
                  <td className="mono">{s.id}</td>
                  <td><strong>{s.problem_slug || '—'}</strong></td>
                  <td>{LANG_LABEL[s.language] || s.language}</td>
                  <td className={s.verdict ? `verdict-cell ${verdictClass(s.verdict)}` : ''}>
                    {s.verdict || s.status}
                  </td>
                  <td className="mono">{s.time_ms != null ? `${s.time_ms} ms` : ''}</td>
                  <td className="mono">{formatMemory(s.memory_kb)}</td>
                  <td>{s.contest_slug || 'Practice'}</td>
                  <td className="mono hint">{formatTime(s.created_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {!loading && filtered.length === 0 && (
          <p className="hint empty-msg">
            {rows.length === 0 ? 'No submissions yet.' : 'No matches.'}
          </p>
        )}
      </section>
    </main>
  );
}
