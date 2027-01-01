import { useEffect, useState, useCallback, useRef, useMemo } from 'react';
import {
  Play,
  Send,
  Check,
  Copy,
  Download,
  RotateCcw,
  Columns2,
  Rows2,
  Maximize2,
  Minimize2,
  Search,
  Bookmark,
  StickyNote,
  Shuffle,
} from 'lucide-react';
import { api, formatDuration, formatMemory, loadValue, storeValue, verdictClass } from '../api';
import { AppConfig, ContestDetail, HelperContext, ProblemDetail, ProblemSummary, RunResult, Submission } from '../types';
import { CodeEditor } from './CodeEditor';
import { Button3D } from './Button3D';

const STARTERS: Record<string, string> = {
  cpp: '#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    ios::sync_with_stdio(false);\n    cin.tie(nullptr);\n\n    return 0;\n}\n',
  c: '#include <stdio.h>\n\nint main(void) {\n\n    return 0;\n}\n',
  python: 'import sys\n\ndef main():\n    data = sys.stdin.read().split()\n\nmain()\n',
  javascript: 'const fs = require("fs");\n\nfunction main() {\n    const input = fs.readFileSync(0, "utf-8").trim();\n    console.log(input);\n}\n\nmain();\n',
};

const EXT_MAP: Record<string, string> = { cpp: 'cpp', c: 'c', python: 'py', javascript: 'js' };
const LANGUAGE_NAMES: Record<string, string> = {
  cpp: 'C++',
  c: 'C',
  python: 'Python',
  javascript: 'JavaScript',
};

interface ProblemsViewProps {
  username: string;
  config: AppConfig;
  problemSlug?: string | null;
  contestSlug?: string | null;
  contestLabel?: string | null;
  onToast: (msg: string) => void;
  onHelperContext?: (ctx: HelperContext | null) => void;
}

export function ProblemsView({
  username,
  config,
  problemSlug,
  contestSlug,
  contestLabel,
  onToast,
  onHelperContext,
}: ProblemsViewProps) {
  const [sidebarItems, setSidebarItems] = useState<Array<{
    href: string;
    key: string;
    slug: string;
    title: string;
    sub: string;
    solved: boolean;
  }>>([]);
  const [activeKey, setActiveKey] = useState<string>('');
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'saved' | 'unsolved' | 'solved'>('all');
  const [bookmarks, setBookmarks] = useState<string[]>([]);
  const [note, setNote] = useState('');
  const [layoutMode, setLayoutMode] = useState<'split' | 'stacked'>('split');
  const [focusMode, setFocusMode] = useState(false);

  const [contest, setContest] = useState<ContestDetail | null>(null);
  const [problem, setProblem] = useState<ProblemDetail | null>(null);
  const [language, setLanguage] = useState<string>('javascript');
  const [code, setCode] = useState<string>(STARTERS.javascript);
  const [customInput, setCustomInput] = useState<string>('');
  const [runOpen, setRunOpen] = useState(false);
  const [runResult, setRunResult] = useState<{ loading: boolean; data?: RunResult; error?: string } | null>(null);
  const [verdict, setVerdict] = useState<Submission | { status: 'error'; message: string } | null>(null);
  const [history, setHistory] = useState<Submission[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [running, setRunning] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const [clockText, setClockText] = useState('');
  const [toolbarHint, setToolbarHint] = useState('');
  const pollRef = useRef<number | null>(null);

  const stopPolling = () => {
    if (pollRef.current) {
      window.clearInterval(pollRef.current);
      pollRef.current = null;
    }
  };

  useEffect(() => () => stopPolling(), []);

  useEffect(() => {
    try {
      const raw = loadValue(`jb:bookmarks:${username}`);
      const parsed = raw ? JSON.parse(raw) : [];
      setBookmarks(Array.isArray(parsed) ? parsed : []);
    } catch {
      setBookmarks([]);
    }
  }, [username]);

  useEffect(() => {
    if (!problem) {
      setNote('');
      onHelperContext?.(null);
      return;
    }
    setNote(loadValue(`jb:note:${username}:${problem.slug}`) || '');
  }, [username, problem?.slug]);

  useEffect(() => {
    if (!problem) return;
    const sub = verdict && !('message' in verdict) ? (verdict as Submission) : null;
    onHelperContext?.({
      title: problem.title,
      slug: problem.slug,
      statement: problem.statement,
      language,
      code,
      lastVerdict: sub?.status === 'done' ? sub.verdict : undefined,
      errorMessage: sub?.status === 'done' ? sub.error_message : undefined,
    });
  }, [problem, language, code, verdict, onHelperContext]);

  const handleShuffleProblem = () => {
    const pool = sidebarItems.filter((item) => item.key !== activeKey);
    const pickFrom = pool.length ? pool : sidebarItems;
    if (!pickFrom.length) return;
    const picked = pickFrom[Math.floor(Math.random() * pickFrom.length)];
    location.hash = picked.href;
  };

  const toggleBookmark = (slug: string) => {
    setBookmarks((prev) => {
      const exists = prev.includes(slug);
      const next = exists ? prev.filter((s) => s !== slug) : [...prev, slug];
      storeValue(`jb:bookmarks:${username}`, JSON.stringify(next));
      onToast(exists ? 'Removed from saved problems.' : 'Saved problem to your bookmarks.');
      return next;
    });
  };

  const handleNoteChange = (next: string) => {
    setNote(next);
    if (problem) {
      storeValue(`jb:note:${username}:${problem.slug}`, next);
    }
  };

  const loadHistory = useCallback(async (slug: string) => {
    const all = await api<Submission[]>('/api/submissions');
    setHistory(all.filter((s) => s.problem_slug === slug));
  }, []);

  const openProblem = useCallback(async (slug: string, langOverride?: string) => {
    const p = await api<ProblemDetail>(`/api/problems/${encodeURIComponent(slug)}`);
    setProblem(p);
    setCustomInput(p.samples?.[0]?.input || '');
    setRunResult(null);
    setVerdict(null);
    setConfirmReset(false);
    const activeLang = langOverride || language;
    const saved = loadValue(`jb:${p.slug}:${activeLang}`);
    setCode(saved ?? STARTERS[activeLang]);
    await loadHistory(slug);
  }, [language, loadHistory]);

  useEffect(() => {
    let active = true;
    stopPolling();

    async function load() {
      try {
        if (contestSlug) {
          const c = await api<ContestDetail>(`/api/contests/${encodeURIComponent(contestSlug)}`);
          if (!active) return;
          setContest(c);
          if (!c.problems.length) {
            location.hash = `#/c/${contestSlug}`;
            return;
          }
          const items = c.problems.map((p) => ({
            href: `#/c/${contestSlug}/${p.letter}`,
            key: p.letter,
            slug: p.slug,
            title: `${p.letter}. ${p.title}`,
            sub: p.slug,
            solved: p.solved,
          }));
          const current = c.problems.find((p) => p.letter === contestLabel) || c.problems[0];
          setSidebarItems(items);
          setActiveKey(current.letter);
          await openProblem(current.slug);
        } else {
          setContest(null);
          const list = await api<ProblemSummary[]>('/api/problems');
          if (!active) return;
          const items = list.map((p) => ({
            href: `#/p/${p.slug}`,
            key: p.slug,
            slug: p.slug,
            title: p.title,
            sub: p.slug,
            solved: Boolean(p.solved),
          }));
          setSidebarItems(items);
          const targetSlug = problemSlug || list[0]?.slug || null;
          setActiveKey(targetSlug || '');
          if (targetSlug) {
            await openProblem(targetSlug);
          } else {
            setProblem(null);
          }
        }
      } catch (err: any) {
        if (active) onToast(err.message);
      }
    }

    load();
    return () => {
      active = false;
    };
  }, [problemSlug, contestSlug, contestLabel, openProblem, onToast]);

  useEffect(() => {
    if (!contest) {
      setClockText('');
      setToolbarHint('');
      return;
    }
    const tick = () => {
      const now = Date.now();
      const start = Date.parse(contest.starts_at);
      const end = Date.parse(contest.ends_at);
      if (now < start) {
        setClockText(`Starts in ${formatDuration(start - now)}`);
        setToolbarHint('');
      } else if (now < end) {
        setClockText(`Ends in ${formatDuration(end - now)}`);
        setToolbarHint('Submissions count for the contest.');
      } else {
        setClockText('Contest over');
        setToolbarHint('The contest is over, so submissions are practice.');
      }
    };
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [contest]);

  const handleCodeChange = (next: string) => {
    setCode(next);
    if (problem) storeValue(`jb:${problem.slug}:${language}`, next);
  };

  const handleLanguageChange = (nextLang: string) => {
    if (problem) storeValue(`jb:${problem.slug}:${language}`, code);
    setLanguage(nextLang);
    setConfirmReset(false);
    if (problem) {
      const saved = loadValue(`jb:${problem.slug}:${nextLang}`);
      setCode(saved ?? STARTERS[nextLang]);
    }
  };

  const handleRun = useCallback(async () => {
    if (!problem || running) return;
    setRunning(true);
    setRunOpen(true);
    setRunResult({ loading: true });
    try {
      const res = await api<RunResult>(`/api/problems/${encodeURIComponent(problem.slug)}/runs`, {
        method: 'POST',
        body: JSON.stringify({ language, code, input: customInput }),
      });
      setRunResult({ loading: false, data: res });
    } catch (err: any) {
      setRunResult({ loading: false, error: err.message });
    } finally {
      setRunning(false);
    }
  }, [problem, running, language, code, customInput]);

  const handleSubmit = useCallback(async () => {
    if (!problem || submitting) return;
    const slug = problem.slug;
    stopPolling();
    setSubmitting(true);
    try {
      const created = await api<Submission>(`/api/problems/${encodeURIComponent(slug)}/submissions`, {
        method: 'POST',
        body: JSON.stringify({
          language,
          code,
          contest_slug: contest?.slug,
        }),
      });
      setVerdict(created);

      pollRef.current = window.setInterval(async () => {
        try {
          const updated = await api<Submission>(`/api/submissions/${created.id}`);
          setVerdict(updated);
          if (updated.status === 'done') {
            stopPolling();
            setSubmitting(false);
            await loadHistory(slug);
            if (updated.verdict === 'Accepted') {
              setSidebarItems((prev) =>
                prev.map((item) => (item.slug === slug ? { ...item, solved: true } : item))
              );
            }
          }
        } catch {
          stopPolling();
          setSubmitting(false);
        }
      }, 300);
    } catch (err: any) {
      setVerdict({ status: 'error', message: err.message });
      setSubmitting(false);
    }
  }, [problem, submitting, language, code, contest?.slug, loadHistory]);

  // Keyboard shortcuts: Ctrl/Cmd+Enter = Run, Ctrl/Cmd+Shift+Enter = Submit
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
        e.preventDefault();
        if (e.shiftKey) handleSubmit();
        else handleRun();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [handleRun, handleSubmit]);

  const handleCopy = async (text: string, key: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 1400);
    } catch {
      onToast('Could not copy to clipboard.');
    }
  };

  const handleDownload = () => {
    if (!problem) return;
    const blob = new Blob([code], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${problem.slug}.${EXT_MAP[language] || 'txt'}`;
    a.click();
    URL.revokeObjectURL(url);
    onToast(`Downloaded ${problem.slug}.${EXT_MAP[language] || 'txt'}`);
  };

  const handleReset = () => {
    if (!confirmReset) {
      setConfirmReset(true);
      window.setTimeout(() => setConfirmReset(false), 3200);
      return;
    }
    setCode(STARTERS[language]);
    if (problem) storeValue(`jb:${problem.slug}:${language}`, STARTERS[language]);
    setConfirmReset(false);
    onToast('Editor reset to starter code.');
  };

  const loadSubmission = async (id: number) => {
    try {
      const s = await api<Submission>(`/api/submissions/${id}`);
      if (s.language) setLanguage(s.language);
      if (typeof s.code === 'string') setCode(s.code);
      onToast(`Loaded your submission #${s.id} into the editor.`);
    } catch (err: any) {
      onToast(err.message);
    }
  };

  const solvedCount = useMemo(() => sidebarItems.filter((i) => i.solved).length, [sidebarItems]);
  const filteredSidebar = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return sidebarItems.filter((item) => {
      if (statusFilter === 'saved' && !bookmarks.includes(item.slug)) return false;
      if (statusFilter === 'solved' && !item.solved) return false;
      if (statusFilter === 'unsolved' && item.solved) return false;
      if (q && !item.title.toLowerCase().includes(q) && !item.sub.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [sidebarItems, searchQuery, statusFilter, bookmarks]);

  const renderVerdict = () => {
    if (!verdict) return null;
    if ('message' in verdict && verdict.status === 'error') {
      return <div id="verdict" className="wa">{verdict.message}</div>;
    }
    const sub = verdict as Submission;
    if (sub.status !== 'done') {
      return (
        <div id="verdict" className="wait">
          {sub.status === 'queued' ? 'Queued…' : 'Judging…'}
        </div>
      );
    }
    return (
      <div id="verdict" className={verdictClass(sub.verdict)}>
        <div className="verdict-top-row">
          <span>
            {sub.verdict}
            {sub.verdict === 'Accepted' ? ` · ${sub.time_ms} ms` : sub.time_ms ? ` · ${sub.time_ms} ms` : ''}
          </span>
        </div>
        {sub.error_message && <pre className="verdict-detail">{sub.error_message}</pre>}
      </div>
    );
  };

  return (
    <main id="workspace" className={focusMode ? 'workspace-focus' : ''}>
      {!focusMode && (
        <aside className="panel glass-card sidebar-panel">
          {contest && (
            <div className="banner">
              <a href={`#/c/${contest.slug}`} className="banner-title">{contest.title}</a>
              <div className="clock small">{clockText}</div>
            </div>
          )}

          <div className="sidebar-progress">
            <div className="sidebar-progress-top">
              <span>Solved <strong className="mono">{solvedCount}/{sidebarItems.length}</strong></span>
              <Button3D
                variant="secondary"
                className="shuffle-btn"
                onClick={handleShuffleProblem}
                title="Jump to random problem"
                disabled={sidebarItems.length < 2}
              >
                <Shuffle size={12} />
                <span>Shuffle</span>
              </Button3D>
            </div>
            <div className="progress-track">
              <div
                className="progress-fill"
                style={{ width: `${sidebarItems.length ? (solvedCount / sidebarItems.length) * 100 : 0}%` }}
              />
            </div>
          </div>

          <div className="search-field compact">
            <Search size={13} />
            <input
              type="search"
              placeholder="Filter problems…"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>

          <div className="segmented compact segmented-4">
            {(['all', 'saved', 'unsolved', 'solved'] as const).map((f) => (
              <Button3D
                key={f}
                variant="tab"
                active={statusFilter === f}
                onClick={() => setStatusFilter(f)}
              >
                {f[0].toUpperCase() + f.slice(1)}
              </Button3D>
            ))}
          </div>

          <ul className="problem-list">
            {filteredSidebar.map((item) => {
              const isSaved = bookmarks.includes(item.slug);
              return (
                <li key={item.key}>
                  <a href={item.href} className={item.key === activeKey ? 'active' : ''}>
                    <span className="sidebar-mark">
                      {isSaved && <Bookmark size={12} fill="currentColor" className="saved-mark" aria-label="Bookmarked" />}
                      {item.solved && (
                        <span className="tick" aria-label="Solved">
                          <Check size={14} strokeWidth={2.5} />
                        </span>
                      )}
                    </span>
                    <span>{item.title}</span>
                    <small>{item.sub}</small>
                  </a>
                </li>
              );
            })}
            {filteredSidebar.length === 0 && (
              <li className="hint empty-list">
                {sidebarItems.length === 0
                  ? 'No problems yet.'
                  : statusFilter === 'saved'
                    ? 'No saved problems.'
                    : 'No matches.'}
              </li>
            )}
          </ul>
        </aside>
      )}

      <section className={`ide-shell ${layoutMode === 'split' ? 'ide-split' : 'ide-stacked'}`}>
        {!problem ? (
          <div className="panel glass-card empty-state-panel">
            <h2>No problems published</h2>
            <p className="hint">Problems added by an admin will appear here.</p>
          </div>
        ) : (
          <>
            {/* Statement & Samples Pane */}
            <div className="panel glass-card ide-statement-pane">
              <div className="problem-head-row">
                <div>
                  <h2>{problem.title}</h2>
                  <div className="hint mono limits-line">
                    {problem.time_limit_ms} ms ·{' '}
                    {config.memory_cap_mb ? Math.min(config.memory_cap_mb, problem.memory_limit_mb) : problem.memory_limit_mb} MB
                    {problem.checker === 'float' ? ' · ±1e-6' : ''}
                  </div>
                </div>
                <div className="layout-actions">
                  <Button3D
                    variant="icon"
                    active={bookmarks.includes(problem.slug)}
                    className={`bookmark-btn ${bookmarks.includes(problem.slug) ? 'saved' : ''}`}
                    title={bookmarks.includes(problem.slug) ? 'Remove bookmark' : 'Bookmark problem'}
                    onClick={() => toggleBookmark(problem.slug)}
                  >
                    <Bookmark size={14} fill={bookmarks.includes(problem.slug) ? 'currentColor' : 'none'} />
                  </Button3D>
                  <Button3D
                    variant="icon"
                    title={layoutMode === 'split' ? 'Switch to stacked layout' : 'Switch to split layout'}
                    onClick={() => setLayoutMode(layoutMode === 'split' ? 'stacked' : 'split')}
                  >
                    {layoutMode === 'split' ? <Rows2 size={15} /> : <Columns2 size={15} />}
                  </Button3D>
                  <Button3D
                    variant="icon"
                    title={focusMode ? 'Show problem sidebar' : 'Focus mode'}
                    onClick={() => setFocusMode(!focusMode)}
                  >
                    {focusMode ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
                  </Button3D>
                </div>
              </div>

              <div className="statement">{problem.statement}</div>

              <div className="samples">
                {problem.samples.map((s, idx) => (
                  <div key={idx} className="sample-pair">
                    <div>
                      <div className="sample-head">
                        <h4>Sample input {idx + 1}</h4>
                        <Button3D
                          variant="secondary"
                          className="copy-btn"
                          onClick={() => handleCopy(s.input, `in-${idx}`)}
                          title="Copy sample input"
                        >
                          {copiedKey === `in-${idx}` ? <Check size={12} /> : <Copy size={12} />}
                          <span>{copiedKey === `in-${idx}` ? 'Copied' : 'Copy'}</span>
                        </Button3D>
                      </div>
                      <pre>{s.input}</pre>
                    </div>
                    <div>
                      <div className="sample-head">
                        <h4>Sample output {idx + 1}</h4>
                        <Button3D
                          variant="secondary"
                          className="copy-btn"
                          onClick={() => handleCopy(s.expected_output, `out-${idx}`)}
                          title="Copy sample output"
                        >
                          {copiedKey === `out-${idx}` ? <Check size={12} /> : <Copy size={12} />}
                          <span>{copiedKey === `out-${idx}` ? 'Copied' : 'Copy'}</span>
                        </Button3D>
                      </div>
                      <pre>{s.expected_output}</pre>
                    </div>
                  </div>
                ))}
              </div>

              <div className="history-block">
                <div className="history-head">
                  <h3>My submissions</h3>
                </div>
                <table className="clickable">
                  <thead>
                    <tr>
                      <th>#</th>
                      <th>Language</th>
                      <th>Verdict</th>
                      <th>Time</th>
                      <th>Memory</th>
                      <th>Contest</th>
                    </tr>
                  </thead>
                  <tbody>
                    {history.map((s) => (
                      <tr key={s.id} onClick={() => loadSubmission(s.id)}>
                        <td className="mono">{s.id}</td>
                        <td>{LANGUAGE_NAMES[s.language] || s.language}</td>
                        <td className={s.verdict ? `verdict-cell ${verdictClass(s.verdict)}` : ''}>
                          {s.verdict || s.status}
                        </td>
                        <td className="mono">{s.time_ms != null ? `${s.time_ms} ms` : ''}</td>
                        <td className="mono">{formatMemory(s.memory_kb)}</td>
                        <td>{s.contest_slug || ''}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <details className="notes-box">
                <summary>
                  <StickyNote size={13} />
                  <span>Notes{note.trim() ? ' · saved' : ''}</span>
                </summary>
                <textarea
                  rows={3}
                  value={note}
                  onChange={(e) => handleNoteChange(e.target.value)}
                  placeholder="Write approach or edge cases…"
                />
              </details>
            </div>

            {/* Editor & Console Pane */}
            <div className="panel glass-card ide-editor-pane">
              <div className="toolbar">
                <select
                  id="language"
                  value={language}
                  onChange={(e) => handleLanguageChange(e.target.value)}
                  aria-label="Programming language"
                >
                  <option value="cpp">C++17</option>
                  <option value="c">C17</option>
                  <option value="python">Python 3</option>
                  <option value="javascript">JavaScript (Node.js)</option>
                </select>

                <div className="toolbar-right">
                  <Button3D variant="icon" onClick={handleDownload} title="Download source file">
                    <Download size={14} />
                  </Button3D>
                  <Button3D
                    variant={confirmReset ? 'danger' : 'icon'}
                    onClick={handleReset}
                    title="Reset to starter code"
                  >
                    <RotateCcw size={14} />
                    {confirmReset && <span>Confirm</span>}
                  </Button3D>
                  <Button3D variant="secondary" id="run" disabled={running} onClick={handleRun}>
                    <Play size={14} />
                    <span>Run</span>
                  </Button3D>
                  <Button3D variant="primary" id="submit" disabled={submitting} onClick={handleSubmit}>
                    <Send size={14} />
                    <span>Submit</span>
                  </Button3D>
                </div>
              </div>

              <div className="shortcut-bar">
                <span className="hint">{toolbarHint || 'Auto-saved'}</span>
                <span className="shortcut-hints">
                  <kbd className="kbd-hint">Ctrl+↵</kbd> Run · <kbd className="kbd-hint">Ctrl+⇧+↵</kbd> Submit
                </span>
              </div>

              <CodeEditor language={language} value={code} onChange={handleCodeChange} />

              {renderVerdict()}

              <details open={runOpen} onToggle={(e) => setRunOpen((e.target as HTMLDetailsElement).open)}>
                <summary>Custom input</summary>
                <textarea
                  id="custom-input"
                  rows={4}
                  spellCheck={false}
                  value={customInput}
                  onChange={(e) => setCustomInput(e.target.value)}
                />
                {runResult && (
                  <div id="run-result">
                    {runResult.loading ? (
                      <div className="hint">Running…</div>
                    ) : runResult.error ? (
                      <pre className="stderr">{runResult.error}</pre>
                    ) : (
                      <>
                        <div className="hint">
                          {runResult.data?.exit_code === 0
                            ? `Finished · ${runResult.data.time_ms} ms · ${formatMemory(runResult.data.memory_kb)}`
                            : 'Error'}
                        </div>
                        <pre>{runResult.data?.stdout || '(no output)'}</pre>
                        {runResult.data?.stderr && <pre className="stderr">{runResult.data.stderr}</pre>}
                      </>
                    )}
                  </div>
                )}
              </details>
            </div>
          </>
        )}
      </section>
    </main>
  );
}
