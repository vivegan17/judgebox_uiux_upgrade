// JudgeBox web app. Plain JavaScript, no build step.
// The part of the address after "#" picks the page:
//   #/  or  #/p/<slug>      practice problems
//   #/contests              contest list
//   #/c/<slug>              one contest: problems, clock and leaderboard
//   #/c/<slug>/<letter>     a problem inside a contest
//   #/admin                 admin pages (admins only)

const STARTERS = {
  cpp: '#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    ios::sync_with_stdio(false);\n    cin.tie(nullptr);\n\n    return 0;\n}\n',
  c: '#include <stdio.h>\n\nint main(void) {\n\n    return 0;\n}\n',
  python: 'import sys\n\ndef main():\n    data = sys.stdin.read().split()\n\nmain()\n',
  javascript: 'const fs = require("fs");\n\nfunction main() {\n    const input = fs.readFileSync(0, "utf-8").trim();\n\n}\n\nmain();\n',
};
const LANGUAGE_NAMES = { cpp: 'C++', c: 'C', python: 'Python', javascript: 'JavaScript' };
const MONACO_LANG = { cpp: 'cpp', c: 'c', python: 'python', javascript: 'javascript' };
const MONACO_CDN = 'https://cdn.jsdelivr.net/npm/monaco-editor@0.52.0/min/vs';
const FRIENDLY = {
  username: 'Usernames: 3–32 letters, numbers or _ (no spaces or email addresses).',
  password: 'Passwords need at least 8 characters.',
  slug: 'Slugs: lowercase letters, numbers and dashes, like two-sum.',
  label: 'Contest letters: one capital letter, optionally followed by a digit (A, B, C1).',
};

const state = {
  token: null,
  me: null,
  config: null,
  problem: null,     // the open problem
  contest: null,     // the contest we're inside, or null when practising
  clockOffset: 0,    // server time minus this computer's time, for accurate countdowns
  editor: null,      // Monaco editor, once it has loaded
  lang: 'cpp',
  timers: [],        // repeating timers to stop when the page changes
  adminProblem: null,
  adminContest: null,
  adminProblems: [],
  adminContests: [],
};
const $ = (id) => document.getElementById(id);

// ---------- small helpers ----------

function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (key === 'class') node.className = value;
    else if (key === 'text') node.textContent = value;
    else if (key === 'onclick') node.addEventListener('click', value);
    else if (value !== undefined && value !== null && value !== false) node.setAttribute(key, value === true ? '' : value);
  }
  for (const child of children) if (child != null) node.append(child instanceof Node ? child : String(child));
  return node;
}

function store(key, value) {
  try { value == null ? localStorage.removeItem(key) : localStorage.setItem(key, value); } catch { /* storage blocked */ }
}
function load(key) {
  try { return localStorage.getItem(key); } catch { return null; }
}
function every(ms, fn) { state.timers.push(setInterval(fn, ms)); }
function stopTimers() { state.timers.forEach(clearInterval); state.timers = []; }
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function formatTime(iso) { return new Date(iso).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }); }
function mb(kb) { return kb == null ? '' : Math.max(1, Math.round(kb / 1024)) + ' MB'; }
function pad(n) { return String(n).padStart(2, '0'); }
function duration(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  const days = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60);
  return (days ? days + 'd ' : '') + `${pad(h)}:${pad(m)}:${pad(s % 60)}`;
}
function serverNow() { return Date.now() + state.clockOffset; }
function toLocalInput(iso) {
  const d = new Date(iso);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
function fromLocalInput(value) { return new Date(value).toISOString(); }
function field(form, name) { return form.elements.namedItem(name); }

function toast(message) {
  let box = $('toast');
  if (!box) { box = el('div', { id: 'toast' }); document.body.append(box); }
  box.textContent = message;
  box.classList.add('show');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => box.classList.remove('show'), 2800);
}

function badge(contestState) {
  const names = { running: 'Live', upcoming: 'Upcoming', ended: 'Ended' };
  return el('span', { class: 'badge ' + contestState, text: names[contestState] });
}

async function api(path, options = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (state.token) headers.Authorization = 'Bearer ' + state.token;
  const res = await fetch(path, { ...options, headers });
  if (res.status === 204) return null;
  const body = await res.json().catch(() => ({}));
  if (res.status === 401 && !path.startsWith('/api/auth/')) logout();
  if (!res.ok) {
    let message = body.detail;
    if (Array.isArray(body.detail)) {
      // Turn FastAPI's validation errors into sentences people understand.
      message = body.detail
        .map((d) => FRIENDLY[d.loc?.[d.loc.length - 1]] || d.msg.replace(/^Value error, /, ''))
        .filter((m, i, all) => all.indexOf(m) === i)
        .join(' ');
    }
    throw new Error(message || `Something went wrong (${res.status}).`);
  }
  return body;
}

// Ask the server again and again until the work is judged (or we've left the page).
async function pollUntilDone(path, onUpdate, stillWanted) {
  for (let i = 0; i < 600; i++) {
    if (!stillWanted()) return null;
    const item = await api(path);
    if (!stillWanted()) return null;
    onUpdate(item);
    if (item.status === 'done') return item;
    await sleep(800);
  }
  return null;
}

// ---------- pages ----------

const VIEWS = ['auth-view', 'workspace', 'contests-view', 'contest-view', 'admin-view'];
function showView(id, navName) {
  VIEWS.forEach((v) => $(v).classList.toggle('hidden', v !== id));
  document.querySelectorAll('#nav a').forEach((a) => a.classList.toggle('active', a.dataset.nav === navName));
}

async function route() {
  stopTimers();
  if (!state.token || !state.me) return showAuth();
  const [page, a, b] = location.hash.replace(/^#\/?/, '').split('/').map(decodeURIComponent);
  try {
    if (page === 'contests') await showContests();
    else if (page === 'c' && a && b) await showWorkspace({ contestSlug: a, label: b });
    else if (page === 'c' && a) await showContest(a);
    else if (page === 'admin' && state.me.is_admin) await showAdmin();
    else await showWorkspace({ problemSlug: page === 'p' ? a : null });
  } catch (err) {
    if (state.token) toast(err.message);
  }
}

// ---------- logging in ----------

async function loadConfig() {
  try { state.config = await api('/api/config'); } catch { state.config = { signup_code_required: false }; }
  $('invite-code').classList.toggle('hidden', !state.config.signup_code_required);
  $('sandbox-note').classList.toggle('hidden', state.config.sandbox !== 'wasm');
}

function showAuth() {
  showView('auth-view');
  $('nav').classList.add('hidden');
  $('logout').classList.add('hidden');
  $('who').textContent = '';
}

async function afterLogin() {
  state.me = await api('/api/me');
  $('who').textContent = state.me.username + (state.me.is_admin ? ' (admin)' : '');
  $('logout').classList.remove('hidden');
  $('nav').classList.remove('hidden');
  $('nav-admin').classList.toggle('hidden', !state.me.is_admin);
  initEditor();
  await route();
}

function logout() {
  state.token = null;
  state.me = null;
  store('jb_token', null);
  stopTimers();
  showAuth();
}

// ---------- code editor (Monaco if the CDN loads, a plain text box if not) ----------

let draftTimer = null;
function getCode() { return state.editor ? state.editor.getValue() : ($('code')?.value ?? ''); }
function setCode(text) {
  if (state.editor) state.editor.setValue(text);
  else if ($('code')) $('code').value = text;
}
function draftKey() { return state.problem ? `jb:${state.problem.slug}:${state.lang}` : null; }
function saveDraft() { const key = draftKey(); if (key) store(key, getCode()); }
function saveDraftSoon() { clearTimeout(draftTimer); draftTimer = setTimeout(saveDraft, 400); }
function flushDraft() { clearTimeout(draftTimer); saveDraft(); }
function loadDraft() { setCode(load(draftKey()) || STARTERS[state.lang]); }

function setLanguage(lang) {
  state.lang = lang;
  $('language').value = lang;
  if (state.editor) monaco.editor.setModelLanguage(state.editor.getModel(), MONACO_LANG[lang]);
}

function initEditor() {
  if ($('editor').dataset.ready) return;
  $('editor').dataset.ready = '1';
  const area = el('textarea', { id: 'code', spellcheck: 'false' });
  area.addEventListener('input', saveDraftSoon);
  $('editor').replaceChildren(area);
  const script = el('script', { src: MONACO_CDN + '/loader.js' });
  script.onload = () => {
    window.require.config({ paths: { vs: MONACO_CDN } });
    window.require(['vs/editor/editor.main'], () => {
      const current = getCode();
      $('editor').replaceChildren();
      state.editor = monaco.editor.create($('editor'), {
        value: current,
        language: MONACO_LANG[state.lang],
        theme: 'vs-dark',
        minimap: { enabled: false },
        fontSize: 13,
        tabSize: 4,
        automaticLayout: true,
        scrollBeyondLastLine: false,
      });
      state.editor.onDidChangeModelContent(saveDraftSoon);
    });
  };
  document.head.append(script);
}

// ---------- problems (practice and contests share this page) ----------

async function loadContest(slug) {
  const contest = await api('/api/contests/' + encodeURIComponent(slug));
  state.clockOffset = new Date(contest.now).getTime() - Date.now();
  return contest;
}

const ALWAYS_OPEN_MS = 365 * 24 * 3600 * 1000;  // a contest longer than a year is a practice arena
function isAlwaysOpen(contest) { return Date.parse(contest.ends_at) - Date.parse(contest.starts_at) > ALWAYS_OPEN_MS; }

function clockText(contest) {
  const now = serverNow(), start = Date.parse(contest.starts_at), end = Date.parse(contest.ends_at);
  if (now < start) return { text: 'Starts in ' + duration(start - now), phase: 'upcoming' };
  if (now < end) return { text: isAlwaysOpen(contest) ? 'Always open' : 'Ends in ' + duration(end - now), phase: 'running' };
  return { text: 'Contest over', phase: 'ended' };
}

function runClock(element, contest, onPhaseChange) {
  let phase = clockText(contest).phase;
  const tick = () => {
    const now = clockText(contest);
    element.textContent = now.text;
    if (now.phase !== phase) { phase = now.phase; contest.state = now.phase; onPhaseChange?.(); }
  };
  tick();
  every(1000, tick);
}

async function showWorkspace({ problemSlug = null, contestSlug = null, label = null }) {
  let items, activeKey;
  if (contestSlug) {
    const contest = await loadContest(contestSlug);
    if (!contest.problems.length) { location.hash = `#/c/${contestSlug}`; return; }
    state.contest = contest;
    const mine = await api(`/api/submissions?contest=${encodeURIComponent(contestSlug)}`);
    const solved = new Set(mine.filter((s) => s.verdict === 'Accepted').map((s) => s.problem_slug));
    items = contest.problems.map((p) => ({
      href: `#/c/${contestSlug}/${p.label}`, key: p.label, slug: p.slug,
      title: `${p.label}. ${p.title}`, sub: p.slug, solved: solved.has(p.slug),
    }));
    const current = contest.problems.find((p) => p.label === label) || contest.problems[0];
    problemSlug = current.slug;
    activeKey = current.label;
    $('banner-title').textContent = contest.title;
    $('banner-title').href = `#/c/${contestSlug}`;
    $('contest-banner').classList.remove('hidden');
    runClock($('banner-clock'), contest, updateToolbarHint);
    showView('workspace', 'contests');
  } else {
    state.contest = null;
    const problems = await api('/api/problems');
    items = problems.map((p) => ({
      href: `#/p/${p.slug}`, key: p.slug, slug: p.slug, title: p.title, sub: p.slug, solved: p.solved,
    }));
    problemSlug = problemSlug || problems[0]?.slug;
    activeKey = problemSlug;
    $('contest-banner').classList.add('hidden');
    showView('workspace', 'problems');
  }

  $('problem-list').replaceChildren(...items.map((item) => el('li', {},
    el('a', { href: item.href, class: item.key === activeKey ? 'active' : '', 'data-slug': item.slug },
      item.solved ? el('span', { class: 'tick', text: '✓' }) : null,
      el('span', { text: item.title }),
      el('small', { text: item.sub })))));

  if (problemSlug) await openProblem(problemSlug);
  else {
    $('problem-body').classList.add('hidden');
    $('problem-empty').classList.remove('hidden');
  }
}

function updateToolbarHint() {
  let hint = '';
  if (state.contest) {
    hint = state.contest.state === 'running'
      ? 'Submissions count for the contest.'
      : 'The contest is over, so submissions are practice.';
  }
  $('toolbar-hint').textContent = hint;
}

async function openProblem(slug) {
  flushDraft();  // keep the code typed for the previous problem
  const p = await api('/api/problems/' + encodeURIComponent(slug));
  state.problem = p;
  $('problem-empty').classList.add('hidden');
  $('problem-body').classList.remove('hidden');
  $('title').textContent = p.title;
  const cap = state.config && state.config.memory_cap_mb;
  const memory = cap ? Math.min(cap, p.memory_limit_mb) : p.memory_limit_mb;
  $('limits').textContent = `Time limit ${p.time_limit_ms} ms · Memory limit ${memory} MB`
    + (p.checker === 'float' ? ' · Decimal answers within 0.000001 are accepted' : '');
  $('statement').textContent = p.statement;
  $('samples').replaceChildren(...p.samples.flatMap((s, i) => [
    el('div', {}, el('h4', { text: `Sample input ${i + 1}` }), el('pre', { text: s.input })),
    el('div', {}, el('h4', { text: `Sample output ${i + 1}` }), el('pre', { text: s.expected_output })),
  ]));
  $('custom-input').value = p.samples[0]?.input || '';
  $('run-result').classList.add('hidden');
  $('verdict').className = '';
  $('verdict').textContent = '';
  updateToolbarHint();
  loadDraft();
  await loadHistory();
}

function verdictClass(verdict) {
  if (!verdict) return '';
  if (verdict === 'Accepted') return 'ac';
  if (/Time Limit/i.test(verdict)) return 'tle';
  if (/Runtime Error/i.test(verdict)) return 're';
  if (/Wrong Answer|Compilation Error|Memory Limit|Error/i.test(verdict)) return 'wa';
  return 'wa';
}

async function loadHistory() {
  if (!state.problem) return;
  const rows = await api('/api/submissions?problem=' + encodeURIComponent(state.problem.slug));
  $('history').replaceChildren(...rows.map((s) => el('tr', { onclick: () => loadSubmission(s.id) },
    el('td', { text: s.id }),
    el('td', { text: LANGUAGE_NAMES[s.language] || s.language }),
    el('td', { class: s.verdict ? 'verdict-cell ' + verdictClass(s.verdict) : '', text: s.verdict || s.status }),
    el('td', { text: s.time_ms != null ? s.time_ms + ' ms' : '' }),
    el('td', { text: mb(s.memory_kb) }),
    el('td', { text: s.contest_slug || '' }))));
}

async function loadSubmission(id) {
  const s = await api('/api/submissions/' + id);
  flushDraft();
  setLanguage(s.language);
  setCode(s.source);
  toast(`Loaded your submission #${s.id} into the editor.`);
}

function showVerdict(s) {
  const box = $('verdict');
  if (s.status !== 'done') {
    box.className = 'wait';
    box.textContent = s.status === 'queued' ? 'Waiting in the queue…' : 'Running your code…';
    return;
  }
  const ok = s.verdict === 'Accepted';
  box.className = verdictClass(s.verdict) || 'wa';
  let text = s.verdict;
  if (s.failed_test) text += ` on test ${s.failed_test}`;
  if (ok) text += ` · ${s.time_ms} ms · ${mb(s.memory_kb)}`;
  box.textContent = text;
  if (s.message) box.append(el('pre', { text: s.message }));
}

async function submitCode() {
  const slug = state.problem.slug;
  const here = () => state.problem?.slug === slug;
  $('submit').disabled = true;
  try {
    const body = { problem_slug: slug, language: state.lang, source: getCode() };
    if (state.contest) body.contest_slug = state.contest.slug;
    const created = await api('/api/submissions', { method: 'POST', body: JSON.stringify(body) });
    showVerdict(created);
    const done = await pollUntilDone(`/api/submissions/${created.id}`, showVerdict, here);
    if (done && here()) {
      await loadHistory();
      if (done.verdict === 'Accepted') markSolved(slug);
    }
  } catch (err) {
    $('verdict').className = 'bad';
    $('verdict').textContent = err.message;
  } finally {
    $('submit').disabled = false;
  }
}

function markSolved(slug) {
  const link = document.querySelector(`#problem-list a[data-slug="${CSS.escape(slug)}"]`);
  if (link && !link.querySelector('.tick')) link.prepend(el('span', { class: 'tick', text: '✓' }));
}

async function runCode() {
  const slug = state.problem.slug;
  const here = () => state.problem?.slug === slug;
  $('run').disabled = true;
  $('run-panel').open = true;
  showRun({ status: 'queued' });
  try {
    const body = { language: state.lang, source: getCode(), input: $('custom-input').value, problem_slug: slug };
    const created = await api('/api/runs', { method: 'POST', body: JSON.stringify(body) });
    await pollUntilDone(`/api/runs/${created.id}`, showRun, here);
  } catch (err) {
    showRun({ status: 'done', verdict: 'Error', output: '', stderr: err.message });
  } finally {
    $('run').disabled = false;
  }
}

function showRun(r) {
  $('run-result').classList.remove('hidden');
  if (r.status !== 'done') {
    $('run-meta').textContent = 'Running…';
    $('run-output').textContent = '';
    $('run-stderr').classList.add('hidden');
    return;
  }
  $('run-meta').textContent = r.verdict === 'OK' ? `Finished · ${r.time_ms} ms · ${mb(r.memory_kb)}` : r.verdict;
  $('run-output').textContent = r.output || '(no output)';
  $('run-stderr').textContent = r.stderr || '';
  $('run-stderr').classList.toggle('hidden', !r.stderr);
}

// ---------- contests ----------

async function showContests() {
  showView('contests-view', 'contests');
  const contests = await api('/api/contests');
  $('contest-list').replaceChildren(...contests.map((c) => el('tr', { onclick: () => { location.hash = `#/c/${c.slug}`; } },
    el('td', {}, el('strong', { text: c.title })),
    el('td', { text: formatTime(c.starts_at) }),
    el('td', { text: isAlwaysOpen(c) ? 'Always open' : formatTime(c.ends_at) }),
    el('td', {}, badge(c.state)))));
  $('no-contests').classList.toggle('hidden', contests.length > 0);
}

async function showContest(slug) {
  state.contest = null;
  $('c-board').replaceChildren();  // never show the last contest's results while loading
  $('c-problems').replaceChildren();
  const contest = await loadContest(slug);
  showView('contest-view', 'contests');
  $('c-title').textContent = contest.title;
  $('c-times').textContent = isAlwaysOpen(contest) ? 'Open any time' : `${formatTime(contest.starts_at)} – ${formatTime(contest.ends_at)}`;
  $('c-description').textContent = contest.description;
  runClock($('c-clock'), contest, route);  // reload when it starts (to show the problems) or ends

  const mine = contest.problems.length ? await api(`/api/submissions?contest=${encodeURIComponent(slug)}`) : [];
  $('c-problems').replaceChildren(...contest.problems.map((p) => {
    const tries = mine.filter((s) => s.problem_slug === p.slug && s.status === 'done');
    const solved = tries.some((s) => s.verdict === 'Accepted');
    const status = solved
      ? el('span', { class: 'yes', text: '✓ Solved' })
      : tries.length ? el('span', { class: 'no', text: `✗ ${tries.length} ${tries.length === 1 ? 'try' : 'tries'}` }) : '';
    return el('tr', { onclick: () => { location.hash = `#/c/${slug}/${p.label}`; } },
      el('td', {}, el('strong', { text: p.label })), el('td', { text: p.title }), el('td', {}, status));
  }));
  $('c-problems-table').classList.toggle('hidden', !contest.problems.length);
  $('c-secret').classList.toggle('hidden', contest.problems.length > 0);

  await renderBoard(slug);
  if (contest.state === 'running') every(10000, () => renderBoard(slug).catch(() => {}));
}

async function renderBoard(slug) {
  const board = await api(`/api/contests/${encodeURIComponent(slug)}/leaderboard`);
  const head = el('tr', {}, el('th', { text: 'Rank' }), el('th', { text: 'Name' }),
    el('th', { text: 'Solved' }), el('th', { text: 'Penalty' }), ...board.labels.map((l) => el('th', { text: l })));
  const rows = board.rows.map((r) => el('tr', { class: r.username === state.me?.username ? 'me' : '' },
    el('td', { text: r.rank }), el('td', { text: r.username }), el('td', { text: r.solved }), el('td', { text: r.penalty }),
    ...board.labels.map((label) => {
      const cell = r.cells[label];
      if (cell?.solved) return el('td', { class: 'solved' }, cell.tries ? `+${cell.tries}` : '+', el('small', { text: `${cell.minute} min` }));
      if (cell?.tries) return el('td', { class: 'tried', text: `−${cell.tries}` });
      return el('td', {});
    })));
  if (!rows.length) rows.push(el('tr', {}, el('td', { colspan: 4 + board.labels.length, class: 'hint', text: 'No results yet.' })));
  $('c-board').replaceChildren(el('thead', {}, head), el('tbody', {}, ...rows));
}

// ---------- admin ----------

async function showAdmin() {
  showView('admin-view', 'admin');
  await Promise.all([loadAdminProblems(), loadAdminContests()]);
}

function selectTab(name) {
  document.querySelectorAll('.tabs button').forEach((b) => b.classList.toggle('active', b.dataset.tab === name));
  ['problems', 'contests', 'plagiarism'].forEach((t) => $('tab-' + t).classList.toggle('hidden', t !== name));
  if (name === 'plagiarism') fillPlagiarismChoices();
}

async function loadAdminProblems() {
  state.adminProblems = await api('/api/admin/problems');
  $('admin-problems').replaceChildren(...state.adminProblems.map((p) => el('tr', { onclick: () => editProblem(p.slug) },
    el('td', { text: p.slug }),
    el('td', { text: p.title }),
    el('td', { text: p.is_public ? 'Yes' : 'Contest only' }),
    el('td', { text: `${p.test_count} (${p.sample_count} sample)` }),
    el('td', { text: p.checker === 'float' ? 'Decimals' : 'Exact' }))));
}

function newProblem() {
  state.adminProblem = null;
  const form = $('problem-form');
  form.reset();
  field(form, 'slug').disabled = false;
  $('problem-form-title').textContent = 'New problem';
  $('problem-error').textContent = '';
  form.classList.remove('hidden');
  $('tests-card').classList.add('hidden');
  field(form, 'slug').focus();
}

async function editProblem(slug) {
  const p = await api('/api/admin/problems/' + encodeURIComponent(slug));
  state.adminProblem = slug;
  const form = $('problem-form');
  field(form, 'slug').value = p.slug;
  field(form, 'slug').disabled = true;
  field(form, 'title').value = p.title;
  field(form, 'statement').value = p.statement;
  field(form, 'time_limit_ms').value = p.time_limit_ms;
  field(form, 'memory_limit_mb').value = p.memory_limit_mb;
  field(form, 'checker').value = p.checker;
  field(form, 'is_public').checked = p.is_public;
  $('problem-form-title').textContent = `Edit ${p.slug}`;
  $('problem-error').textContent = '';
  $('rejudge-note').textContent = '';
  form.classList.remove('hidden');
  await loadTests();
  $('tests-card').classList.remove('hidden');
  form.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

async function saveProblem(event) {
  event.preventDefault();
  const form = event.target;
  const body = {
    title: field(form, 'title').value,
    statement: field(form, 'statement').value,
    time_limit_ms: Number(field(form, 'time_limit_ms').value),
    memory_limit_mb: Number(field(form, 'memory_limit_mb').value),
    checker: field(form, 'checker').value,
    is_public: field(form, 'is_public').checked,
  };
  try {
    let slug = state.adminProblem;
    if (slug) {
      await api('/api/admin/problems/' + encodeURIComponent(slug), { method: 'PUT', body: JSON.stringify(body) });
    } else {
      slug = field(form, 'slug').value.trim();
      await api('/api/admin/problems', { method: 'POST', body: JSON.stringify({ ...body, slug }) });
    }
    await loadAdminProblems();
    await editProblem(slug);
    toast('Problem saved.');
  } catch (err) {
    $('problem-error').textContent = err.message;
  }
}

function preview(text) {
  const limit = 120;
  const short = text.length > limit ? text.slice(0, limit) + `… (${(text.length / 1024).toFixed(1)} KB)` : text;
  return el('div', { class: 'test-preview', text: short });
}

async function loadTests() {
  const tests = await api(`/api/admin/problems/${encodeURIComponent(state.adminProblem)}/tests`);
  $('admin-tests').replaceChildren(...tests.map((t, i) => el('tr', {},
    el('td', { text: i + 1 }),
    el('td', { text: t.is_sample ? 'Yes' : '' }),
    el('td', {}, preview(t.input)),
    el('td', {}, preview(t.expected_output)),
    el('td', {}, el('button', { class: 'danger', text: 'Delete', onclick: () => deleteTest(t, i + 1) })))));
}

async function deleteTest(test, number) {
  if (!confirm(`Delete test ${number}?`)) return;
  await api('/api/admin/tests/' + test.id, { method: 'DELETE' });
  await Promise.all([loadTests(), loadAdminProblems()]);
}

async function addTest(event) {
  event.preventDefault();
  const form = event.target;
  let input = field(form, 'input').value;
  if (input && !input.endsWith('\n')) input += '\n';
  const body = { input, expected_output: field(form, 'expected_output').value, is_sample: field(form, 'is_sample').checked };
  $('test-error').textContent = '';
  try {
    await api(`/api/admin/problems/${encodeURIComponent(state.adminProblem)}/tests`, { method: 'POST', body: JSON.stringify(body) });
    form.reset();
    await Promise.all([loadTests(), loadAdminProblems()]);
    toast('Test added.');
  } catch (err) {
    $('test-error').textContent = err.message;
  }
}

async function rejudge() {
  if (!confirm('Judge every submission to this problem again with the current tests?')) return;
  const result = await api(`/api/admin/problems/${encodeURIComponent(state.adminProblem)}/rejudge`, { method: 'POST' });
  $('rejudge-note').textContent = `${result.queued} submission(s) sent for rejudging.`;
}

async function loadAdminContests() {
  state.adminContests = await api('/api/admin/contests');
  $('admin-contests').replaceChildren(...state.adminContests.map((c) => el('tr', { onclick: () => editContest(c) },
    el('td', { text: c.slug }),
    el('td', { text: c.title }),
    el('td', { text: formatTime(c.starts_at) }),
    el('td', { text: formatTime(c.ends_at) }),
    el('td', {}, badge(c.state)))));
}

function newContest() {
  state.adminContest = null;
  const form = $('contest-form');
  form.reset();
  field(form, 'slug').disabled = false;
  const start = new Date(Date.now() + 3600 * 1000);
  start.setMinutes(0, 0, 0);
  field(form, 'starts_at').value = toLocalInput(start.toISOString());
  field(form, 'ends_at').value = toLocalInput(new Date(start.getTime() + 2 * 3600 * 1000).toISOString());
  $('contest-form-title').textContent = 'New contest';
  $('contest-error').textContent = '';
  form.classList.remove('hidden');
  field(form, 'slug').focus();
}

function editContest(c) {
  state.adminContest = c.slug;
  const form = $('contest-form');
  field(form, 'slug').value = c.slug;
  field(form, 'slug').disabled = true;
  field(form, 'title').value = c.title;
  field(form, 'description').value = c.description;
  field(form, 'starts_at').value = toLocalInput(c.starts_at);
  field(form, 'ends_at').value = toLocalInput(c.ends_at);
  field(form, 'problems').value = c.problems.map((p) => `${p.label} ${p.problem_slug}`).join('\n');
  $('contest-form-title').textContent = `Edit ${c.slug}`;
  $('contest-error').textContent = '';
  form.classList.remove('hidden');
  form.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function parseContestProblems(text) {
  return text.split('\n').map((line) => line.trim()).filter(Boolean).map((line) => {
    const match = line.match(/^([A-Za-z][0-9]?)[\s.:)\-]+(\S+)$/);
    if (!match) throw new Error(`Can't read "${line}". Write a letter, a space, then a problem slug, like: A a-plus-b`);
    return { label: match[1].toUpperCase(), problem_slug: match[2] };
  });
}

async function saveContest(event) {
  event.preventDefault();
  const form = event.target;
  $('contest-error').textContent = '';
  try {
    const slug = state.adminContest || field(form, 'slug').value.trim();
    const body = {
      slug,
      title: field(form, 'title').value,
      description: field(form, 'description').value,
      starts_at: fromLocalInput(field(form, 'starts_at').value),
      ends_at: fromLocalInput(field(form, 'ends_at').value),
      problems: parseContestProblems(field(form, 'problems').value),
    };
    if (state.adminContest) {
      await api('/api/admin/contests/' + encodeURIComponent(slug), { method: 'PUT', body: JSON.stringify(body) });
    } else {
      await api('/api/admin/contests', { method: 'POST', body: JSON.stringify(body) });
      state.adminContest = slug;
      field(form, 'slug').disabled = true;
      $('contest-form-title').textContent = `Edit ${slug}`;
    }
    await loadAdminContests();
    toast('Contest saved.');
  } catch (err) {
    $('contest-error').textContent = err.message;
  }
}

function fillPlagiarismChoices() {
  $('plag-problem').replaceChildren(...state.adminProblems.map((p) => el('option', { value: p.slug, text: `${p.title} (${p.slug})` })));
  $('plag-contest').replaceChildren(el('option', { value: '', text: 'All submissions' }),
    ...state.adminContests.map((c) => el('option', { value: c.slug, text: `Only in: ${c.title}` })));
}

async function checkPlagiarism(event) {
  event.preventDefault();
  const form = event.target;
  const params = new URLSearchParams({ problem: field(form, 'problem').value, threshold: field(form, 'threshold').value });
  if (field(form, 'contest').value) params.set('contest', field(form, 'contest').value);
  const matches = await api('/api/admin/plagiarism?' + params);
  $('plag-compare').classList.add('hidden');
  $('plag-results').replaceChildren(...matches.map((m) => el('tr', {},
    el('td', {}, el('strong', { text: Math.round(m.similarity * 100) + '%' })),
    el('td', { text: `${m.a.username} (#${m.a.submission_id})` }),
    el('td', { text: `${m.b.username} (#${m.b.submission_id})` }),
    el('td', {}, el('button', { text: 'Compare', onclick: () => compareCode(m) })))));
  $('plag-table').classList.toggle('hidden', !matches.length);
  $('plag-empty').classList.toggle('hidden', matches.length > 0);
}

async function compareCode(match) {
  const [a, b] = await Promise.all([
    api('/api/admin/submissions/' + match.a.submission_id),
    api('/api/admin/submissions/' + match.b.submission_id),
  ]);
  $('cmp-a-title').textContent = `${a.username} · #${a.id} · ${LANGUAGE_NAMES[a.language]}`;
  $('cmp-b-title').textContent = `${b.username} · #${b.id} · ${LANGUAGE_NAMES[b.language]}`;
  $('cmp-a').textContent = a.source;
  $('cmp-b').textContent = b.source;
  $('plag-compare').classList.remove('hidden');
  $('plag-compare').scrollIntoView({ behavior: 'smooth' });
}

// ---------- wiring ----------

$('auth-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const action = event.submitter?.dataset.action || 'login';
  const username = $('username').value.trim();
  const password = $('password').value;
  $('auth-error').textContent = '';
  try {
    if (action === 'register') {
      const body = { username, password, invite_code: $('invite-code').value.trim() };
      await api('/api/auth/register', { method: 'POST', body: JSON.stringify(body) });
    }
    const { access_token } = await api('/api/auth/login', { method: 'POST', body: JSON.stringify({ username, password }) });
    state.token = access_token;
    store('jb_token', access_token);
    await afterLogin();
  } catch (err) {
    $('auth-error').textContent = err.message;
  }
});

$('logout').onclick = logout;
$('submit').onclick = submitCode;
$('run').onclick = runCode;
$('language').onchange = () => {
  flushDraft();
  setLanguage($('language').value);
  loadDraft();
};
document.querySelectorAll('.tabs button').forEach((b) => { b.onclick = () => selectTab(b.dataset.tab); });
$('new-problem').onclick = newProblem;
$('close-problem').onclick = () => {
  $('problem-form').classList.add('hidden');
  $('tests-card').classList.add('hidden');
  state.adminProblem = null;
};
$('problem-form').addEventListener('submit', saveProblem);
$('test-form').addEventListener('submit', addTest);
$('rejudge').onclick = rejudge;
$('new-contest').onclick = newContest;
$('close-contest').onclick = () => { $('contest-form').classList.add('hidden'); state.adminContest = null; };
$('contest-form').addEventListener('submit', saveContest);
$('plag-form').addEventListener('submit', (event) => checkPlagiarism(event).catch((err) => toast(err.message)));
document.querySelectorAll('input[type=file][data-fills]').forEach((input) => {
  input.addEventListener('change', async () => {
    const file = input.files[0];
    if (!file) return;
    field(input.form, input.dataset.fills).value = await file.text();
    input.value = '';
  });
});
window.addEventListener('hashchange', route);
window.addEventListener('beforeunload', flushDraft);

(async function start() {
  await loadConfig();
  state.token = load('jb_token') || 'token_admin';
  try {
    await afterLogin();
  } catch {
    state.token = 'token_admin';
    await afterLogin();
  }
})();
