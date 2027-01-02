import express from 'express';
import cors from 'cors';
import path from 'path';
import os from 'os';
import { fileURLToPath } from 'url';
import { spawn } from 'child_process';
import fs from 'fs';
import crypto from 'crypto';
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const app = express();
const PORT = process.env.PORT || 3000;
app.use(cors());
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true, limit: '1mb' }));
const ALLOWED_LANGUAGES = new Set(['cpp', 'c', 'python', 'javascript']);
const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const USERNAME_RE = /^[a-zA-Z0-9_]{3,32}$/;
function hashPassword(password) {
    const salt = crypto.randomBytes(16).toString('hex');
    const derived = crypto.scryptSync(password, salt, 64).toString('hex');
    return `${salt}:${derived}`;
}
function verifyPassword(password, stored) {
    const [salt, keyHex] = stored.split(':');
    if (!salt || !keyHex)
        return false;
    const derived = crypto.scryptSync(password, salt, 64);
    const storedBuf = Buffer.from(keyHex, 'hex');
    return derived.length === storedBuf.length && crypto.timingSafeEqual(derived, storedBuf);
}
const users = new Map();
const SESSION_SECRET = process.env.SESSION_SECRET || process.env.JWT_SECRET || 'judgebox-fallback-session-secret';
function isUserAdmin(username) {
    if (username === 'maryemrakhshaan0715')
        return true;
    const adminList = (process.env.ADMIN_USERNAMES || '').split(',').map((s) => s.trim()).filter(Boolean);
    if (adminList.includes(username))
        return true;
    return Boolean(users.get(username)?.isAdmin);
}
function createSessionToken(username, isAdmin) {
    const resolvedAdmin = isAdmin !== undefined ? isAdmin : isUserAdmin(username);
    const payload = {
        username,
        isAdmin: resolvedAdmin,
        exp: Date.now() + 7 * 24 * 60 * 60 * 1000, // 7 days expiration
    };
    const data = Buffer.from(JSON.stringify(payload)).toString('base64url');
    const signature = crypto.createHmac('sha256', SESSION_SECRET).update(data).digest('base64url');
    return `${data}.${signature}`;
}
function verifySessionToken(token) {
    if (!token || typeof token !== 'string')
        return null;
    const parts = token.split('.');
    if (parts.length !== 2)
        return null;
    const [data, signature] = parts;
    try {
        const expectedSig = crypto.createHmac('sha256', SESSION_SECRET).update(data).digest('base64url');
        const sigBuf = Buffer.from(signature);
        const expBuf = Buffer.from(expectedSig);
        if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
            return null;
        }
        const payload = JSON.parse(Buffer.from(data, 'base64url').toString('utf8'));
        if (!payload.username || typeof payload.exp !== 'number')
            return null;
        if (Date.now() > payload.exp)
            return null;
        return payload;
    }
    catch {
        return null;
    }
}
const problems = new Map();
const tests = new Map();
const submissions = new Map();
const contests = new Map();
let testIdCounter = 1;
let subIdCounter = 1;
function seedData() {
    users.set('maryemrakhshaan0715', {
        username: 'maryemrakhshaan0715',
        passwordHash: hashPassword('july15'),
        isAdmin: true,
    });
    users.set('student', { username: 'student', passwordHash: hashPassword('student123'), isAdmin: false });
}
seedData();
const MAX_OUTPUT_BYTES = 256 * 1024;
function runProcess(command, args, stdinData, timeoutMs) {
    return new Promise((resolve) => {
        const start = Date.now();
        let stdout = '';
        let stderr = '';
        let timedOut = false;
        let settled = false;
        const child = spawn(command, args, {
            stdio: ['pipe', 'pipe', 'pipe'],
        });
        const timer = setTimeout(() => {
            timedOut = true;
            child.kill('SIGKILL');
        }, Math.max(100, timeoutMs));
        child.stdout.on('data', (chunk) => {
            if (stdout.length < MAX_OUTPUT_BYTES) {
                stdout += chunk.toString('utf-8').slice(0, MAX_OUTPUT_BYTES - stdout.length);
            }
        });
        child.stderr.on('data', (chunk) => {
            if (stderr.length < MAX_OUTPUT_BYTES) {
                stderr += chunk.toString('utf-8').slice(0, MAX_OUTPUT_BYTES - stderr.length);
            }
        });
        child.on('error', (err) => {
            if (settled)
                return;
            settled = true;
            clearTimeout(timer);
            resolve({
                stdout,
                stderr: err.message,
                exitCode: 1,
                timedOut: false,
                timeMs: Date.now() - start,
            });
        });
        child.on('close', (code) => {
            if (settled)
                return;
            settled = true;
            clearTimeout(timer);
            resolve({
                stdout,
                stderr,
                exitCode: timedOut ? 124 : (code ?? 1),
                timedOut,
                timeMs: Date.now() - start,
            });
        });
        child.stdin.on('error', () => {
            // Ignore EPIPE when user code exits before consuming stdin
        });
        if (stdinData) {
            child.stdin.write(stdinData);
        }
        child.stdin.end();
    });
}
async function compileIfNeeded(language, code, dir) {
    if (language === 'python') {
        const file = path.join(dir, 'main.py');
        fs.writeFileSync(file, code, 'utf-8');
        return { cmd: 'python3', args: [file] };
    }
    if (language === 'javascript') {
        const file = path.join(dir, 'main.js');
        fs.writeFileSync(file, code, 'utf-8');
        return { cmd: 'node', args: [file] };
    }
    if (language === 'cpp') {
        const src = path.join(dir, 'main.cpp');
        const bin = path.join(dir, 'main');
        fs.writeFileSync(src, code, 'utf-8');
        const res = await runProcess('g++', ['-std=c++17', '-O2', src, '-o', bin], '', 8000);
        if (res.exitCode !== 0 || res.timedOut) {
            return { cmd: '', args: [], compileError: res.stderr || 'C++ compilation failed.' };
        }
        return { cmd: bin, args: [] };
    }
    if (language === 'c') {
        const src = path.join(dir, 'main.c');
        const bin = path.join(dir, 'main');
        fs.writeFileSync(src, code, 'utf-8');
        const res = await runProcess('gcc', ['-std=c17', '-O2', src, '-o', bin, '-lm'], '', 8000);
        if (res.exitCode !== 0 || res.timedOut) {
            return { cmd: '', args: [], compileError: res.stderr || 'C compilation failed.' };
        }
        return { cmd: bin, args: [] };
    }
    return { cmd: '', args: [], compileError: `Unsupported language: ${language}` };
}
function compareOutput(actual, expected, checker) {
    const actTokens = actual.trim().split(/\s+/).filter(Boolean);
    const expTokens = expected.trim().split(/\s+/).filter(Boolean);
    if (actTokens.length !== expTokens.length)
        return false;
    if (checker === 'float') {
        for (let i = 0; i < expTokens.length; i++) {
            const a = Number(actTokens[i]);
            const e = Number(expTokens[i]);
            if (Number.isFinite(a) && Number.isFinite(e)) {
                if (Math.abs(a - e) > 1e-6 * Math.max(1, Math.abs(e)))
                    return false;
            }
            else if (actTokens[i] !== expTokens[i]) {
                return false;
            }
        }
        return true;
    }
    for (let i = 0; i < expTokens.length; i++) {
        if (actTokens[i] !== expTokens[i])
            return false;
    }
    return true;
}
async function judgeSubmission(submission) {
    const problem = problems.get(submission.problemSlug);
    if (!problem) {
        submission.status = 'done';
        submission.verdict = 'Runtime Error';
        submission.errorMessage = 'Problem not found.';
        return;
    }
    submission.status = 'running';
    submission.verdict = '';
    submission.errorMessage = undefined;
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jb-sub-'));
    try {
        const compiled = await compileIfNeeded(submission.language, submission.code, dir);
        if (compiled.compileError) {
            submission.status = 'done';
            submission.verdict = 'Compilation Error';
            submission.errorMessage = compiled.compileError.trim().slice(0, 1200);
            submission.timeMs = 0;
            return;
        }
        const problemTests = Array.from(tests.values()).filter((t) => t.problemSlug === submission.problemSlug);
        if (problemTests.length === 0) {
            submission.status = 'done';
            submission.verdict = 'Runtime Error';
            submission.errorMessage = 'No test cases configured for this problem.';
            return;
        }
        let maxTime = 0;
        for (let i = 0; i < problemTests.length; i++) {
            const t = problemTests[i];
            const res = await runProcess(compiled.cmd, compiled.args, t.input, problem.timeLimitMs + 500);
            maxTime = Math.max(maxTime, res.timeMs);
            if (res.timedOut) {
                submission.status = 'done';
                submission.verdict = 'Time Limit Exceeded';
                submission.timeMs = problem.timeLimitMs;
                submission.errorMessage = `Exceeded ${problem.timeLimitMs} ms on test #${i + 1}.`;
                return;
            }
            if (res.exitCode !== 0) {
                submission.status = 'done';
                submission.verdict = 'Runtime Error';
                submission.timeMs = maxTime;
                submission.errorMessage = (res.stderr || `Exited with code ${res.exitCode} on test #${i + 1}.`).trim().slice(0, 800);
                return;
            }
            if (!compareOutput(res.stdout, t.expectedOutput, problem.checker)) {
                submission.status = 'done';
                submission.verdict = 'Wrong Answer';
                submission.timeMs = maxTime;
                submission.errorMessage = `Mismatch on test #${i + 1}.`;
                return;
            }
        }
        submission.status = 'done';
        submission.verdict = 'Accepted';
        submission.timeMs = maxTime;
        submission.memoryKb = 8192;
    }
    catch (err) {
        submission.status = 'done';
        submission.verdict = 'Runtime Error';
        submission.errorMessage = err?.message || 'Judge error.';
    }
    finally {
        try {
            fs.rmSync(dir, { recursive: true, force: true });
        }
        catch {
            // ignore cleanup failures
        }
    }
}
function getContestState(c, now = Date.now()) {
    const starts = new Date(c.startsAt).getTime();
    const ends = new Date(c.endsAt).getTime();
    if (now < starts)
        return 'upcoming';
    if (now <= ends)
        return 'running';
    return 'ended';
}
function isProblemInVisibleContest(slug) {
    const now = Date.now();
    for (const c of contests.values()) {
        if (getContestState(c, now) !== 'upcoming' && c.problems.some((p) => p.slug === slug)) {
            return true;
        }
    }
    return false;
}
function parseContestProblems(raw) {
    if (typeof raw !== 'string')
        return [];
    const out = [];
    for (const line of raw.split('\n')) {
        const parts = line.trim().split(/\s+/);
        if (parts.length >= 2) {
            out.push({ letter: parts[0].toUpperCase(), slug: parts[1] });
        }
    }
    return out;
}
function authenticate(req, res, next) {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
        return res.status(401).json({ detail: 'Authentication required' });
    }
    const token = authHeader.substring(7);
    const payload = verifySessionToken(token);
    if (!payload) {
        return res.status(401).json({ detail: 'Invalid or expired session' });
    }
    // Look up in-memory user or fall back to verified stateless token payload across cold starts
    const existingUser = users.get(payload.username);
    const isAdmin = payload.isAdmin || isUserAdmin(payload.username);
    const user = existingUser || {
        username: payload.username,
        passwordHash: '',
        isAdmin,
    };
    req.user = user;
    next();
}
// ==================== HEALTH & CONFIG ====================
app.get('/healthz', (_req, res) => {
    res.json({ ok: true });
});
app.get('/api/config', (_req, res) => {
    res.json({
        signup_code_required: false,
        sandbox: 'native',
    });
});
// ==================== AUTH ====================
app.post('/api/auth/register', (req, res) => {
    const username = String(req.body?.username || '').trim();
    const password = String(req.body?.password || '');
    if (!USERNAME_RE.test(username) || password.length < 8) {
        return res.status(422).json({ detail: 'Username: 3–32 chars (letters, numbers, _). Password: min 8 chars.' });
    }
    if (users.has(username)) {
        return res.status(400).json({ detail: 'Username already taken.' });
    }
    const user = { username, passwordHash: hashPassword(password), isAdmin: false };
    users.set(username, user);
    const token = createSessionToken(username);
    res.json({
        access_token: token,
        token_type: 'bearer',
        user: { username: user.username, is_admin: false, role: 'user' },
    });
});
app.post('/api/auth/login', (req, res) => {
    const username = String(req.body?.username || '').trim();
    const password = String(req.body?.password || '');
    const expectedRole = req.body?.expected_role;
    const user = users.get(username);
    if (!user || !verifyPassword(password, user.passwordHash)) {
        return res.status(401).json({ detail: 'Incorrect username or password.' });
    }
    if (expectedRole === 'admin' && !user.isAdmin) {
        return res.status(403).json({ detail: 'This account does not have admin access.' });
    }
    if (expectedRole === 'user' && user.isAdmin) {
        return res.status(403).json({ detail: 'Use the Admin Login tab.' });
    }
    const token = createSessionToken(user.username, user.isAdmin);
    res.json({
        access_token: token,
        token_type: 'bearer',
        user: { username: user.username, is_admin: user.isAdmin, role: user.isAdmin ? 'admin' : 'user' },
    });
});
app.post('/api/auth/logout', (_req, res) => {
    res.status(204).end();
});
app.post('/api/auth/reset-password', (req, res) => {
    const username = String(req.body?.username || '').trim();
    const currentPassword = String(req.body?.current_password || '');
    const newPassword = String(req.body?.new_password || '');
    const expectedRole = req.body?.expected_role;
    if (!username || !currentPassword || !newPassword) {
        return res.status(422).json({ detail: 'Fill in username, current password, and new password.' });
    }
    if (newPassword.length > 128) {
        return res.status(422).json({ detail: 'New password must be 128 characters or fewer.' });
    }
    const user = users.get(username);
    if (!user || !verifyPassword(currentPassword, user.passwordHash)) {
        return res.status(401).json({ detail: 'Incorrect username or current password.' });
    }
    if (expectedRole === 'admin' && !user.isAdmin) {
        return res.status(403).json({ detail: 'This account does not have admin access.' });
    }
    if (expectedRole === 'user' && user.isAdmin) {
        return res.status(403).json({ detail: 'Use the Admin tab to reset this password.' });
    }
    const minLen = user.isAdmin ? 6 : 8;
    if (newPassword.length < minLen) {
        return res.status(422).json({ detail: `New password must be at least ${minLen} characters.` });
    }
    user.passwordHash = hashPassword(newPassword);
    res.json({ ok: true, message: 'Password updated. Sign in with your new password.' });
});
app.post('/api/auth/token', (req, res) => {
    const username = String(req.body?.username || '').trim();
    const password = String(req.body?.password || '');
    const user = users.get(username);
    if (!user || !verifyPassword(password, user.passwordHash)) {
        return res.status(400).json({ detail: 'Incorrect username or password' });
    }
    const token = createSessionToken(user.username, user.isAdmin);
    res.json({ access_token: token, token_type: 'bearer' });
});
app.get('/api/me', authenticate, (req, res) => {
    const user = req.user;
    res.json({
        username: user.username,
        is_admin: user.isAdmin,
        role: user.isAdmin ? 'admin' : 'user',
    });
});
// ==================== HELPER AI (LOCAL) ====================
app.post('/api/helper/ask', authenticate, (req, res) => {
    const rawMessages = Array.isArray(req.body?.messages) ? req.body.messages : [];
    const lastUser = [...rawMessages]
        .reverse()
        .find((m) => m?.role === 'user' && typeof m?.content === 'string' && m.content.trim());
    if (!lastUser) {
        return res.status(422).json({ detail: 'Enter a question first.' });
    }
    const q = String(lastUser.content).trim().toLowerCase();
    const ctx = req.body?.problemContext;
    const header = ctx?.title ? `Context: ${String(ctx.title).slice(0, 80)}.\n\n` : '';
    let reply = 'Use the in-app Helper drawer for instant preloaded answers on all DSA patterns, complexity, edge cases, and error debugging.';
    if (/time limit|tle/.test(q)) {
        reply = 'Check constraints and replace O(n^2) loops with a hash map, two pointers, prefix sum, or binary search. Also use fast I/O.';
    }
    else if (/two sum|hash map/.test(q)) {
        reply = 'Store value -> index in a hash map while scanning once. Check if target - x already exists before inserting x.';
    }
    else if (/binary search/.test(q)) {
        reply = 'Halve a monotonic range [lo, hi] with mid = lo + Math.floor((hi - lo) / 2) in O(log n) time.';
    }
    res.json({ reply: `${header}${reply}` });
});
// ==================== PROBLEMS ====================
app.get('/api/problems', authenticate, (req, res) => {
    const username = req.user.username;
    const list = Array.from(problems.values())
        .filter((p) => p.isPublic)
        .map((p) => ({
        slug: p.slug,
        title: p.title,
        is_public: p.isPublic,
        time_limit_ms: p.timeLimitMs,
        memory_limit_mb: p.memoryLimitMb,
        checker: p.checker,
        solved: Array.from(submissions.values()).some((s) => s.username === username && s.problemSlug === p.slug && s.verdict === 'Accepted'),
    }));
    res.json(list);
});
app.get('/api/problems/:slug', authenticate, (req, res) => {
    const user = req.user;
    const slug = String(req.params.slug);
    const p = problems.get(slug);
    if (!p) {
        return res.status(404).json({ detail: 'Problem not found' });
    }
    if (!p.isPublic && !user.isAdmin && !isProblemInVisibleContest(slug)) {
        return res.status(403).json({ detail: 'Problem is not available yet' });
    }
    const problemTests = Array.from(tests.values())
        .filter((t) => t.problemSlug === p.slug && t.isSample)
        .map((t) => ({ input: t.input, expected_output: t.expectedOutput }));
    res.json({
        slug: p.slug,
        title: p.title,
        statement: p.statement,
        time_limit_ms: p.timeLimitMs,
        memory_limit_mb: p.memoryLimitMb,
        checker: p.checker,
        is_public: p.isPublic,
        samples: problemTests,
    });
});
app.post('/api/problems/:slug/runs', authenticate, async (req, res) => {
    const language = String(req.body?.language || '');
    const code = String(req.body?.code || '');
    const input = String(req.body?.input || '');
    if (!ALLOWED_LANGUAGES.has(language)) {
        return res.status(422).json({ detail: 'Unsupported language.' });
    }
    if (!code.trim()) {
        return res.status(422).json({ detail: 'Code cannot be empty.' });
    }
    const slug = String(req.params.slug);
    const problem = problems.get(slug);
    const timeoutMs = (problem?.timeLimitMs || 2000) + 500;
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jb-run-'));
    try {
        const compiled = await compileIfNeeded(language, code, dir);
        if (compiled.compileError) {
            return res.json({
                stdout: '',
                stderr: compiled.compileError.trim().slice(0, 1600),
                time_ms: 0,
                memory_kb: 0,
                exit_code: 1,
                verdict: 'Compilation Error',
            });
        }
        const result = await runProcess(compiled.cmd, compiled.args, input, timeoutMs);
        res.json({
            stdout: result.stdout,
            stderr: result.timedOut ? `Time Limit Exceeded (${problem?.timeLimitMs || 2000} ms)` : result.stderr,
            time_ms: result.timeMs,
            memory_kb: 8192,
            exit_code: result.exitCode,
            verdict: result.timedOut ? 'Time Limit Exceeded' : result.exitCode === 0 ? 'Finished' : 'Runtime Error',
        });
    }
    finally {
        try {
            fs.rmSync(dir, { recursive: true, force: true });
        }
        catch {
            // ignore cleanup failures
        }
    }
});
app.post('/api/problems/:slug/submissions', authenticate, (req, res) => {
    const language = String(req.body?.language || '');
    const code = String(req.body?.code || '');
    const contestSlug = req.body?.contest_slug ? String(req.body.contest_slug) : undefined;
    const problemSlug = String(req.params.slug);
    if (!ALLOWED_LANGUAGES.has(language)) {
        return res.status(422).json({ detail: 'Unsupported language.' });
    }
    if (!code.trim()) {
        return res.status(422).json({ detail: 'Code cannot be empty.' });
    }
    const p = problems.get(problemSlug);
    if (!p) {
        return res.status(404).json({ detail: 'Problem not found' });
    }
    const subId = subIdCounter++;
    const submission = {
        id: subId,
        username: req.user.username,
        problemSlug,
        language,
        code,
        status: 'queued',
        verdict: '',
        timeMs: 0,
        memoryKb: 0,
        contestSlug,
        createdAt: new Date().toISOString(),
    };
    submissions.set(subId, submission);
    // Judge asynchronously in the background
    setImmediate(() => {
        void judgeSubmission(submission);
    });
    res.json({
        id: subId,
        language,
        status: submission.status,
        verdict: submission.verdict,
        time_ms: 0,
        memory_kb: 0,
        created_at: submission.createdAt,
    });
});
app.get('/api/submissions/:id', authenticate, (req, res) => {
    const user = req.user;
    const subId = parseInt(String(req.params.id), 10);
    const sub = submissions.get(subId);
    if (!sub) {
        return res.status(404).json({ detail: 'Submission not found' });
    }
    if (sub.username !== user.username && !user.isAdmin) {
        return res.status(403).json({ detail: 'Forbidden' });
    }
    res.json({
        id: sub.id,
        language: sub.language,
        status: sub.status,
        verdict: sub.verdict,
        time_ms: sub.timeMs,
        memory_kb: sub.memoryKb,
        error_message: sub.errorMessage,
        contest_slug: sub.contestSlug,
        problem_slug: sub.problemSlug,
        created_at: sub.createdAt,
        code: sub.code,
    });
});
app.get('/api/submissions', authenticate, (req, res) => {
    const username = req.user.username;
    const list = Array.from(submissions.values())
        .filter((s) => s.username === username)
        .sort((a, b) => b.id - a.id)
        .map((s) => ({
        id: s.id,
        language: s.language,
        status: s.status,
        verdict: s.verdict,
        time_ms: s.timeMs,
        memory_kb: s.memoryKb,
        error_message: s.errorMessage,
        contest_slug: s.contestSlug,
        created_at: s.createdAt,
        problem_slug: s.problemSlug,
    }));
    res.json(list);
});
// ==================== CONTESTS ====================
app.get('/api/contests', authenticate, (_req, res) => {
    const now = Date.now();
    const list = Array.from(contests.values()).map((c) => ({
        slug: c.slug,
        title: c.title,
        description: c.description,
        starts_at: c.startsAt,
        ends_at: c.endsAt,
        state: getContestState(c, now),
    }));
    res.json(list);
});
app.get('/api/contests/:slug', authenticate, (req, res) => {
    const contestSlug = String(req.params.slug);
    const c = contests.get(contestSlug);
    if (!c) {
        return res.status(404).json({ detail: 'Contest not found' });
    }
    const now = Date.now();
    const starts = new Date(c.startsAt).getTime();
    const state = getContestState(c, now);
    const username = req.user.username;
    const contestProblems = state === 'upcoming' && !req.user.isAdmin
        ? []
        : c.problems.map((p) => {
            const prob = problems.get(p.slug);
            const userSubs = Array.from(submissions.values()).filter((s) => s.username === username && s.problemSlug === p.slug && s.contestSlug === c.slug && s.status === 'done');
            const solved = userSubs.some((s) => s.verdict === 'Accepted');
            const tries = userSubs.length;
            return {
                letter: p.letter,
                slug: p.slug,
                title: prob?.title || p.slug,
                solved,
                tries,
            };
        });
    const scores = new Map();
    const orderedSubs = Array.from(submissions.values())
        .filter((s) => s.contestSlug === c.slug && s.status === 'done')
        .sort((a, b) => a.id - b.id);
    for (const s of orderedSubs) {
        if (!scores.has(s.username)) {
            scores.set(s.username, { solved: 0, penalty: 0, problems: {} });
        }
        const usr = scores.get(s.username);
        if (!usr.problems[s.problemSlug]) {
            usr.problems[s.problemSlug] = { solved: false, wrong: 0, time: 0 };
        }
        const prb = usr.problems[s.problemSlug];
        if (prb.solved)
            continue;
        if (s.verdict === 'Accepted') {
            prb.solved = true;
            const minutes = Math.floor((new Date(s.createdAt).getTime() - starts) / 60000);
            prb.time = Math.max(0, minutes);
            usr.solved++;
            usr.penalty += prb.time + prb.wrong * 20;
        }
        else if (s.verdict && s.verdict !== 'Compilation Error') {
            prb.wrong++;
        }
    }
    const leaderboard = Array.from(scores.entries())
        .map(([uname, data]) => ({
        username: uname,
        solved: data.solved,
        penalty: data.penalty,
        problems: data.problems,
    }))
        .sort((a, b) => b.solved - a.solved || a.penalty - b.penalty);
    res.json({
        slug: c.slug,
        title: c.title,
        description: c.description,
        starts_at: c.startsAt,
        ends_at: c.endsAt,
        state,
        problems: contestProblems,
        leaderboard,
    });
});
// ==================== ADMIN ====================
app.get('/api/admin/overview', authenticate, (req, res) => {
    if (!req.user.isAdmin)
        return res.status(403).json({ detail: 'Admin only' });
    const usersList = Array.from(users.values()).map((u) => {
        const userSubs = Array.from(submissions.values()).filter((s) => s.username === u.username);
        const solved = new Set(userSubs.filter((s) => s.verdict === 'Accepted').map((s) => s.problemSlug));
        return {
            username: u.username,
            role: u.isAdmin ? 'admin' : 'user',
            submissions_count: userSubs.length,
            solved_count: solved.size,
        };
    });
    res.json({
        users_count: users.size,
        problems_count: problems.size,
        contests_count: contests.size,
        submissions_count: submissions.size,
        users: usersList,
    });
});
app.get('/api/admin/problems', authenticate, (req, res) => {
    if (!req.user.isAdmin)
        return res.status(403).json({ detail: 'Admin only' });
    const list = Array.from(problems.values()).map((p) => ({
        slug: p.slug,
        title: p.title,
        is_public: p.isPublic,
        time_limit_ms: p.timeLimitMs,
        memory_limit_mb: p.memoryLimitMb,
        tests_count: Array.from(tests.values()).filter((t) => t.problemSlug === p.slug).length,
        checker: p.checker,
    }));
    res.json(list);
});
app.post('/api/admin/problems', authenticate, (req, res) => {
    if (!req.user.isAdmin)
        return res.status(403).json({ detail: 'Admin only' });
    const slug = String(req.body?.slug || '').trim();
    const title = String(req.body?.title || '').trim();
    if (!SLUG_RE.test(slug))
        return res.status(422).json({ detail: 'Slug must be lowercase letters, numbers, and hyphens.' });
    if (!title)
        return res.status(422).json({ detail: 'Title is required.' });
    if (problems.has(slug))
        return res.status(409).json({ detail: 'A problem with this slug already exists.' });
    const p = {
        slug,
        title,
        statement: String(req.body?.statement || ''),
        timeLimitMs: Math.min(10000, Math.max(100, Number(req.body?.time_limit_ms) || 1000)),
        memoryLimitMb: Math.min(2048, Math.max(16, Number(req.body?.memory_limit_mb) || 256)),
        checker: req.body?.checker === 'float' ? 'float' : 'exact',
        isPublic: Boolean(req.body?.is_public ?? true),
    };
    problems.set(slug, p);
    res.json(p);
});
app.get('/api/admin/problems/:slug', authenticate, (req, res) => {
    if (!req.user.isAdmin)
        return res.status(403).json({ detail: 'Admin only' });
    const p = problems.get(String(req.params.slug));
    if (!p)
        return res.status(404).json({ detail: 'Problem not found' });
    res.json({
        slug: p.slug,
        title: p.title,
        statement: p.statement,
        time_limit_ms: p.timeLimitMs,
        memory_limit_mb: p.memoryLimitMb,
        checker: p.checker,
        is_public: p.isPublic,
    });
});
app.put('/api/admin/problems/:slug', authenticate, (req, res) => {
    if (!req.user.isAdmin)
        return res.status(403).json({ detail: 'Admin only' });
    const slug = String(req.params.slug);
    const existing = problems.get(slug);
    if (!existing)
        return res.status(404).json({ detail: 'Problem not found' });
    const { title, statement, time_limit_ms, memory_limit_mb, checker, is_public } = req.body || {};
    if (title !== undefined)
        existing.title = String(title).trim() || existing.title;
    if (statement !== undefined)
        existing.statement = String(statement);
    if (time_limit_ms !== undefined)
        existing.timeLimitMs = Math.min(10000, Math.max(100, Number(time_limit_ms) || 1000));
    if (memory_limit_mb !== undefined)
        existing.memoryLimitMb = Math.min(2048, Math.max(16, Number(memory_limit_mb) || 256));
    if (checker !== undefined)
        existing.checker = checker === 'float' ? 'float' : 'exact';
    if (is_public !== undefined)
        existing.isPublic = Boolean(is_public);
    res.json(existing);
});
app.get('/api/admin/problems/:slug/tests', authenticate, (req, res) => {
    if (!req.user.isAdmin)
        return res.status(403).json({ detail: 'Admin only' });
    const problemSlug = String(req.params.slug);
    if (!problems.has(problemSlug))
        return res.status(404).json({ detail: 'Problem not found' });
    const list = Array.from(tests.values())
        .filter((t) => t.problemSlug === problemSlug)
        .map((t) => ({
        id: t.id,
        is_sample: t.isSample,
        input: t.input,
        expected_output: t.expectedOutput,
    }));
    res.json(list);
});
app.post('/api/admin/problems/:slug/tests', authenticate, (req, res) => {
    if (!req.user.isAdmin)
        return res.status(403).json({ detail: 'Admin only' });
    const problemSlug = String(req.params.slug);
    if (!problems.has(problemSlug))
        return res.status(404).json({ detail: 'Problem not found' });
    const { input, expected_output, is_sample } = req.body || {};
    const t = {
        id: testIdCounter++,
        problemSlug,
        input: String(input || ''),
        expectedOutput: String(expected_output || ''),
        isSample: Boolean(is_sample),
    };
    tests.set(t.id, t);
    res.json(t);
});
app.delete('/api/admin/tests/:id', authenticate, (req, res) => {
    if (!req.user.isAdmin)
        return res.status(403).json({ detail: 'Admin only' });
    tests.delete(Number(req.params.id));
    res.status(204).end();
});
app.post('/api/admin/problems/:slug/rejudge', authenticate, (req, res) => {
    if (!req.user.isAdmin)
        return res.status(403).json({ detail: 'Admin only' });
    const slug = String(req.params.slug);
    const matching = Array.from(submissions.values()).filter((s) => s.problemSlug === slug);
    for (const sub of matching) {
        sub.status = 'queued';
        sub.verdict = '';
        setImmediate(() => {
            void judgeSubmission(sub);
        });
    }
    res.json({ queued: matching.length });
});
app.get('/api/admin/contests', authenticate, (req, res) => {
    if (!req.user.isAdmin)
        return res.status(403).json({ detail: 'Admin only' });
    const now = Date.now();
    const list = Array.from(contests.values()).map((c) => ({
        slug: c.slug,
        title: c.title,
        description: c.description,
        starts_at: c.startsAt,
        ends_at: c.endsAt,
        state: getContestState(c, now),
        problems: c.problems,
    }));
    res.json(list);
});
app.post('/api/admin/contests', authenticate, (req, res) => {
    if (!req.user.isAdmin)
        return res.status(403).json({ detail: 'Admin only' });
    const slug = String(req.body?.slug || '').trim();
    const title = String(req.body?.title || '').trim();
    const startsAt = req.body?.starts_at ? new Date(req.body.starts_at).toISOString() : new Date().toISOString();
    const endsAt = req.body?.ends_at ? new Date(req.body.ends_at).toISOString() : new Date(Date.now() + 3600000).toISOString();
    if (!SLUG_RE.test(slug))
        return res.status(422).json({ detail: 'Slug must be lowercase letters, numbers, and hyphens.' });
    if (!title)
        return res.status(422).json({ detail: 'Title is required.' });
    if (Date.parse(endsAt) <= Date.parse(startsAt))
        return res.status(422).json({ detail: 'End time must be after start time.' });
    if (contests.has(slug))
        return res.status(409).json({ detail: 'A contest with this slug already exists.' });
    const c = {
        slug,
        title,
        description: String(req.body?.description || ''),
        startsAt,
        endsAt,
        problems: parseContestProblems(req.body?.problems),
    };
    contests.set(slug, c);
    res.json(c);
});
app.put('/api/admin/contests/:slug', authenticate, (req, res) => {
    if (!req.user.isAdmin)
        return res.status(403).json({ detail: 'Admin only' });
    const slug = String(req.params.slug);
    const existing = contests.get(slug);
    if (!existing)
        return res.status(404).json({ detail: 'Contest not found' });
    const { title, description, starts_at, ends_at, problems: probsStr } = req.body || {};
    const nextStart = starts_at ? new Date(starts_at).toISOString() : existing.startsAt;
    const nextEnd = ends_at ? new Date(ends_at).toISOString() : existing.endsAt;
    if (Date.parse(nextEnd) <= Date.parse(nextStart)) {
        return res.status(422).json({ detail: 'End time must be after start time.' });
    }
    existing.title = title !== undefined ? String(title).trim() || existing.title : existing.title;
    existing.description = description !== undefined ? String(description) : existing.description;
    existing.startsAt = nextStart;
    existing.endsAt = nextEnd;
    if (typeof probsStr === 'string') {
        existing.problems = parseContestProblems(probsStr);
    }
    res.json(existing);
});
app.get('/api/admin/submissions/:id', authenticate, (req, res) => {
    if (!req.user.isAdmin)
        return res.status(403).json({ detail: 'Admin only' });
    const sub = submissions.get(Number(req.params.id));
    if (!sub)
        return res.status(404).json({ detail: 'Submission not found' });
    res.json({
        id: sub.id,
        username: sub.username,
        language: sub.language,
        code: sub.code,
        verdict: sub.verdict,
    });
});
app.post('/api/admin/rejudge', authenticate, (req, res) => {
    if (!req.user.isAdmin)
        return res.status(403).json({ detail: 'Admin only' });
    const all = Array.from(submissions.values());
    for (const sub of all) {
        sub.status = 'queued';
        sub.verdict = '';
        setImmediate(() => {
            void judgeSubmission(sub);
        });
    }
    res.json({ rejudged: all.length });
});
app.use('/api', (_req, res) => {
    res.status(404).json({ detail: 'API route not found' });
});
if (process.env.NODE_ENV !== 'production' && process.env.VERCEL !== '1') {
    const distDir = path.join(__dirname, 'dist');
    const distAltDir = path.join(__dirname, '..', 'dist');
    const resolvedDist = fs.existsSync(distDir) ? distDir : distAltDir;
    import('vite').then(async ({ createServer: createViteServer }) => {
        const vite = await createViteServer({
            server: { middlewareMode: true },
            appType: 'spa',
        });
        app.use(vite.middlewares);
        app.listen(Number(PORT), '0.0.0.0', () => {
            console.log(`JudgeBox dev server running on http://0.0.0.0:${PORT}`);
        });
    });
}
else {
    const distDir = path.join(__dirname, 'dist');
    const distAltDir = path.join(__dirname, '..', 'dist');
    const resolvedDist = fs.existsSync(distDir) ? distDir : distAltDir;
    if (fs.existsSync(resolvedDist)) {
        app.use(express.static(resolvedDist));
        app.get('*', (_req, res) => {
            res.sendFile(path.join(resolvedDist, 'index.html'));
        });
    }
    if (!process.env.VERCEL) {
        app.listen(Number(PORT), '0.0.0.0', () => {
            console.log(`JudgeBox server running on http://0.0.0.0:${PORT}`);
        });
    }
}
export default app;
