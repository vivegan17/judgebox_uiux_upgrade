import { useEffect, useState, useCallback, FormEvent, ChangeEvent } from 'react';
import { Users, FileCode2, Trophy, Send, Shield, User as UserIcon } from 'lucide-react';
import { api, formatTime } from '../api';
import { AdminOverview, ContestSummary, ProblemSummary, TestCase } from '../types';
import { Button3D } from './Button3D';

function toLocalInput(iso: string): string {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

interface AdminViewProps {
  onToast: (msg: string) => void;
}

export function AdminView({ onToast }: AdminViewProps) {
  const [tab, setTab] = useState<'problems' | 'contests' | 'users'>('problems');
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [problems, setProblems] = useState<ProblemSummary[]>([]);
  const [contests, setContests] = useState<ContestSummary[]>([]);

  // Problem form
  const [editingProblem, setEditingProblem] = useState<string | null>(null);
  const [showProblemForm, setShowProblemForm] = useState(false);
  const [pSlug, setPSlug] = useState('');
  const [pTitle, setPTitle] = useState('');
  const [pStatement, setPStatement] = useState('');
  const [pTime, setPTime] = useState(1000);
  const [pMem, setPMem] = useState(256);
  const [pChecker, setPChecker] = useState('exact');
  const [pPublic, setPPublic] = useState(true);
  const [pError, setPError] = useState('');

  // Tests
  const [tests, setTests] = useState<TestCase[]>([]);
  const [tInput, setTInput] = useState('');
  const [tOutput, setTOutput] = useState('');
  const [tSample, setTSample] = useState(false);
  const [tError, setTError] = useState('');
  const [rejudgeNote, setRejudgeNote] = useState('');

  // Contest form
  const [editingContest, setEditingContest] = useState<string | null>(null);
  const [showContestForm, setShowContestForm] = useState(false);
  const [cSlug, setCSlug] = useState('');
  const [cTitle, setCTitle] = useState('');
  const [cDesc, setCDesc] = useState('');
  const [cStart, setCStart] = useState('');
  const [cEnd, setCEnd] = useState('');
  const [cProblems, setCProblems] = useState('');
  const [cError, setCError] = useState('');

  const loadAll = useCallback(async () => {
    try {
      const [ov, probs, conts] = await Promise.all([
        api<AdminOverview>('/api/admin/overview'),
        api<ProblemSummary[]>('/api/admin/problems'),
        api<ContestSummary[]>('/api/admin/contests'),
      ]);
      setOverview(ov);
      setProblems(probs);
      setContests(conts);
    } catch (err: any) {
      onToast(err.message);
    }
  }, [onToast]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const loadTests = async (slug: string) => {
    const list = await api<TestCase[]>(`/api/admin/problems/${encodeURIComponent(slug)}/tests`);
    setTests(list);
  };

  const openNewProblem = () => {
    setEditingProblem(null);
    setPSlug('');
    setPTitle('');
    setPStatement('');
    setPTime(1000);
    setPMem(256);
    setPChecker('exact');
    setPPublic(true);
    setPError('');
    setRejudgeNote('');
    setShowProblemForm(true);
  };

  const openEditProblem = async (slug: string) => {
    try {
      const p = await api<any>(`/api/admin/problems/${encodeURIComponent(slug)}`);
      setEditingProblem(slug);
      setPSlug(p.slug);
      setPTitle(p.title);
      setPStatement(p.statement || '');
      setPTime(p.time_limit_ms || 1000);
      setPMem(p.memory_limit_mb || 256);
      setPChecker(p.checker || 'exact');
      setPPublic(Boolean(p.is_public));
      setPError('');
      setRejudgeNote('');
      setShowProblemForm(true);
      await loadTests(slug);
    } catch (err: any) {
      onToast(err.message);
    }
  };

  const saveProblem = async (e: FormEvent) => {
    e.preventDefault();
    setPError('');
    const body = {
      title: pTitle,
      statement: pStatement,
      time_limit_ms: Number(pTime),
      memory_limit_mb: Number(pMem),
      checker: pChecker,
      is_public: pPublic,
    };
    try {
      if (editingProblem) {
        await api(`/api/admin/problems/${encodeURIComponent(editingProblem)}`, {
          method: 'PUT',
          body: JSON.stringify(body),
        });
      } else {
        await api('/api/admin/problems', {
          method: 'POST',
          body: JSON.stringify({ ...body, slug: pSlug.trim() }),
        });
        setEditingProblem(pSlug.trim());
      }
      await loadAll();
      await loadTests(editingProblem || pSlug.trim());
      onToast('Problem saved.');
    } catch (err: any) {
      setPError(err.message);
    }
  };

  const addTest = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingProblem) return;
    setTError('');
    try {
      await api(`/api/admin/problems/${encodeURIComponent(editingProblem)}/tests`, {
        method: 'POST',
        body: JSON.stringify({
          input: tInput && !tInput.endsWith('\n') ? `${tInput}\n` : tInput,
          expected_output: tOutput,
          is_sample: tSample,
        }),
      });
      setTInput('');
      setTOutput('');
      setTSample(false);
      await Promise.all([loadTests(editingProblem), loadAll()]);
      onToast('Test added.');
    } catch (err: any) {
      setTError(err.message);
    }
  };

  const deleteTest = async (id: number) => {
    if (!editingProblem) return;
    await api(`/api/admin/tests/${id}`, { method: 'DELETE' });
    await Promise.all([loadTests(editingProblem), loadAll()]);
  };

  const handleFileFill = async (e: ChangeEvent<HTMLInputElement>, setter: (v: string) => void) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setter(await file.text());
    e.target.value = '';
  };

  const rejudge = async () => {
    if (!editingProblem) return;
    const res = await api<{ queued: number }>(`/api/admin/problems/${encodeURIComponent(editingProblem)}/rejudge`, {
      method: 'POST',
    });
    setRejudgeNote(`${res.queued} submission(s) sent for rejudging.`);
  };

  const openNewContest = () => {
    const start = new Date(Date.now() + 3600000);
    start.setMinutes(0, 0, 0);
    setEditingContest(null);
    setCSlug('');
    setCTitle('');
    setCDesc('');
    setCStart(toLocalInput(start.toISOString()));
    setCEnd(toLocalInput(new Date(start.getTime() + 7200000).toISOString()));
    setCProblems('');
    setCError('');
    setShowContestForm(true);
  };

  const openEditContest = (c: ContestSummary) => {
    setEditingContest(c.slug);
    setCSlug(c.slug);
    setCTitle(c.title);
    setCDesc(c.description || '');
    setCStart(toLocalInput(c.starts_at));
    setCEnd(toLocalInput(c.ends_at));
    setCProblems((c.problems || []).map((p) => `${p.letter} ${p.slug}`).join('\n'));
    setCError('');
    setShowContestForm(true);
  };

  const saveContest = async (e: FormEvent) => {
    e.preventDefault();
    setCError('');
    try {
      const slug = editingContest || cSlug.trim();
      const body = {
        slug,
        title: cTitle,
        description: cDesc,
        starts_at: new Date(cStart).toISOString(),
        ends_at: new Date(cEnd).toISOString(),
        problems: cProblems,
      };
      if (editingContest) {
        await api(`/api/admin/contests/${encodeURIComponent(slug)}`, {
          method: 'PUT',
          body: JSON.stringify(body),
        });
      } else {
        await api('/api/admin/contests', { method: 'POST', body: JSON.stringify(body) });
        setEditingContest(slug);
      }
      await loadAll();
      onToast('Contest saved.');
    } catch (err: any) {
      setCError(err.message);
    }
  };

  return (
    <main className="single admin-layout">
      <div className="kpi-grid">
        <div className="panel glass-card kpi-card">
          <div className="kpi-label"><Users size={14} className="accent-icon-sm" /><span>Registered Users</span></div>
          <div className="kpi-value mono">{overview?.users_count ?? '—'}</div>
        </div>
        <div className="panel glass-card kpi-card">
          <div className="kpi-label"><FileCode2 size={14} className="accent-icon-sm" /><span>Problems</span></div>
          <div className="kpi-value mono">{overview?.problems_count ?? problems.length}</div>
        </div>
        <div className="panel glass-card kpi-card">
          <div className="kpi-label"><Trophy size={14} className="accent-icon-sm" /><span>Contests</span></div>
          <div className="kpi-value mono">{overview?.contests_count ?? contests.length}</div>
        </div>
        <div className="panel glass-card kpi-card">
          <div className="kpi-label"><Send size={14} className="accent-icon-sm" /><span>Submissions</span></div>
          <div className="kpi-value mono">{overview?.submissions_count ?? '—'}</div>
        </div>
      </div>

      <section className="panel glass-card">
        <h2>Admin</h2>
        <div className="tabs">
          <Button3D variant="tab" active={tab === 'problems'} onClick={() => setTab('problems')}>
            Problems
          </Button3D>
          <Button3D variant="tab" active={tab === 'contests'} onClick={() => setTab('contests')}>
            Contests
          </Button3D>
          <Button3D variant="tab" active={tab === 'users'} onClick={() => setTab('users')}>
            Users
          </Button3D>
        </div>

        {tab === 'problems' && (
          <div>
            <div className="row-between">
              <h3>Problems</h3>
              <Button3D variant="secondary" onClick={openNewProblem}>New problem</Button3D>
            </div>
            <table className="clickable">
              <thead>
                <tr><th>Slug</th><th>Title</th><th>Visible</th><th>Tests</th><th>Checker</th></tr>
              </thead>
              <tbody>
                {problems.map((p) => (
                  <tr key={p.slug} onClick={() => openEditProblem(p.slug)}>
                    <td className="mono">{p.slug}</td>
                    <td>{p.title}</td>
                    <td>{p.is_public ? 'Yes' : 'Contest only'}</td>
                    <td className="mono">{p.tests_count ?? 0}</td>
                    <td>{p.checker === 'float' ? 'Decimals' : 'Exact'}</td>
                  </tr>
                ))}
                {problems.length === 0 && (
                  <tr><td colSpan={5} className="hint empty-msg">No problems yet.</td></tr>
                )}
              </tbody>
            </table>

            {showProblemForm && (
              <form className="card" onSubmit={saveProblem}>
                <h3>{editingProblem ? `Edit ${editingProblem}` : 'New problem'}</h3>
                <label>
                  Slug (lowercase letters, numbers and -; used in links)
                  <input value={pSlug} onChange={(e) => setPSlug(e.target.value)} disabled={Boolean(editingProblem)} required placeholder="problem-slug" />
                </label>
                <label>
                  Title
                  <input value={pTitle} onChange={(e) => setPTitle(e.target.value)} required />
                </label>
                <label>
                  Statement
                  <textarea rows={7} value={pStatement} onChange={(e) => setPStatement(e.target.value)} required />
                </label>
                <div className="grid3">
                  <label>Time (ms) <input type="number" value={pTime} onChange={(e) => setPTime(Number(e.target.value))} /></label>
                  <label>Memory (MB) <input type="number" value={pMem} onChange={(e) => setPMem(Number(e.target.value))} /></label>
                  <label>
                    Checker
                    <select value={pChecker} onChange={(e) => setPChecker(e.target.value)}>
                      <option value="exact">Exact</option>
                      <option value="float">Float (±1e-6)</option>
                    </select>
                  </label>
                </div>
                <label className="check">
                  <input type="checkbox" checked={pPublic} onChange={(e) => setPPublic(e.target.checked)} />
                  Public problem
                </label>
                <div className="row">
                  <Button3D variant="primary" type="submit">Save problem</Button3D>
                  <Button3D variant="secondary" onClick={() => setShowProblemForm(false)}>Close</Button3D>
                  {pError && <span className="error">{pError}</span>}
                </div>
              </form>
            )}

            {showProblemForm && editingProblem && (
              <div className="card">
                <div className="row-between">
                  <h3>Test cases</h3>
                  <Button3D variant="secondary" onClick={rejudge}>Rejudge all submissions</Button3D>
                </div>
                {rejudgeNote && <p className="hint">{rejudgeNote}</p>}
                <table>
                  <thead><tr><th>#</th><th>Sample</th><th>Input</th><th>Expected output</th><th /></tr></thead>
                  <tbody>
                    {tests.map((t, i) => (
                      <tr key={t.id}>
                        <td className="mono">{i + 1}</td>
                        <td>{t.is_sample ? 'Yes' : ''}</td>
                        <td><div className="test-preview">{t.input}</div></td>
                        <td><div className="test-preview">{t.expected_output}</div></td>
                        <td><Button3D variant="danger" onClick={() => deleteTest(t.id)}>Delete</Button3D></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <form onSubmit={addTest}>
                  <h4>Add a test</h4>
                  <div className="grid2">
                    <label>
                      Input
                      <textarea rows={4} value={tInput} onChange={(e) => setTInput(e.target.value)} spellCheck={false} />
                      <input type="file" onChange={(e) => handleFileFill(e, setTInput)} />
                    </label>
                    <label>
                      Expected output
                      <textarea rows={4} value={tOutput} onChange={(e) => setTOutput(e.target.value)} spellCheck={false} />
                      <input type="file" onChange={(e) => handleFileFill(e, setTOutput)} />
                    </label>
                  </div>
                  <label className="check">
                    <input type="checkbox" checked={tSample} onChange={(e) => setTSample(e.target.checked)} />
                    Sample
                  </label>
                  <div className="row">
                    <Button3D variant="primary" type="submit">Add test</Button3D>
                    {tError && <span className="error">{tError}</span>}
                  </div>
                </form>
              </div>
            )}
          </div>
        )}

        {tab === 'contests' && (
          <div>
            <div className="row-between">
              <h3>Contests</h3>
              <Button3D variant="secondary" onClick={openNewContest}>New contest</Button3D>
            </div>
            <table className="clickable">
              <thead><tr><th>Slug</th><th>Title</th><th>Starts</th><th>Ends</th><th>Status</th></tr></thead>
              <tbody>
                {contests.map((c) => (
                  <tr key={c.slug} onClick={() => openEditContest(c)}>
                    <td className="mono">{c.slug}</td>
                    <td>{c.title}</td>
                    <td className="mono">{formatTime(c.starts_at)}</td>
                    <td className="mono">{formatTime(c.ends_at)}</td>
                    <td><span className={`badge ${c.state}`}>{c.state === 'running' ? 'Live' : c.state === 'upcoming' ? 'Upcoming' : 'Ended'}</span></td>
                  </tr>
                ))}
                {contests.length === 0 && (
                  <tr><td colSpan={5} className="hint empty-msg">No contests yet.</td></tr>
                )}
              </tbody>
            </table>

            {showContestForm && (
              <form className="card" onSubmit={saveContest}>
                <h3>{editingContest ? `Edit ${editingContest}` : 'New contest'}</h3>
                <label>Slug <input value={cSlug} onChange={(e) => setCSlug(e.target.value)} disabled={Boolean(editingContest)} required placeholder="weekly-2" /></label>
                <label>Title <input value={cTitle} onChange={(e) => setCTitle(e.target.value)} required /></label>
                <label>Description <textarea rows={3} value={cDesc} onChange={(e) => setCDesc(e.target.value)} /></label>
                <div className="grid2">
                  <label>Starts <input type="datetime-local" value={cStart} onChange={(e) => setCStart(e.target.value)} required /></label>
                  <label>Ends <input type="datetime-local" value={cEnd} onChange={(e) => setCEnd(e.target.value)} required /></label>
                </div>
                <label>
                  Problems (letter slug)
                  <textarea rows={4} value={cProblems} onChange={(e) => setCProblems(e.target.value)} spellCheck={false} placeholder={'A problem-one\nB problem-two'} />
                </label>
                <div className="row">
                  <Button3D variant="primary" type="submit">Save contest</Button3D>
                  <Button3D variant="secondary" onClick={() => setShowContestForm(false)}>Close</Button3D>
                  {cError && <span className="error">{cError}</span>}
                </div>
              </form>
            )}
          </div>
        )}

        {tab === 'users' && (
          <div>
            <div className="row-between">
              <h3>Users Directory</h3>
              <span className="hint mono">{overview?.users.length ?? 0} account(s)</span>
            </div>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr><th>Username</th><th>Role</th><th>Solved</th><th>Submissions</th></tr>
                </thead>
                <tbody>
                  {(overview?.users || []).map((u) => (
                    <tr key={u.username}>
                      <td><strong>{u.username}</strong></td>
                      <td>
                        <span className={`role-pill ${u.role}`}>
                          {u.role === 'admin' ? <Shield size={11} /> : <UserIcon size={11} />}
                          {u.role === 'admin' ? 'Admin' : 'User'}
                        </span>
                      </td>
                      <td className="mono">{u.solved_count}</td>
                      <td className="mono">{u.submissions_count}</td>
                    </tr>
                  ))}
                  {!overview?.users.length && (
                    <tr><td colSpan={4} className="hint empty-msg">No accounts found.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </section>
    </main>
  );
}
