import express from 'express';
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
app.disable('x-powered-by');
app.set('trust proxy', 1);
// Security headers middleware
app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('X-XSS-Protection', '0');
    if (process.env.NODE_ENV === 'production') {
        res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    next();
});
const ALLOWED_ORIGINS = new Set((process.env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean));
function isAllowedOrigin(origin, req) {
    if (!origin)
        return true;
    if (ALLOWED_ORIGINS.has(origin))
        return true;
    try {
        const parsed = new URL(origin);
        const forwardedHost = typeof req.headers['x-forwarded-host'] === 'string'
            ? req.headers['x-forwarded-host'].split(',')[0].trim()
            : '';
        const host = forwardedHost || req.headers.host || '';
        if (host && parsed.host === host)
            return true;
    }
    catch {
        return false;
    }
    return false;
}
const STATE_CHANGING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
// Strict same-origin / allowlisted CORS with credentials + CSRF Origin check on mutations
app.use((req, res, next) => {
    const origin = typeof req.headers.origin === 'string' ? req.headers.origin : undefined;
    const originAllowed = isAllowedOrigin(origin, req);
    if (origin && originAllowed) {
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Access-Control-Allow-Credentials', 'true');
        res.setHeader('Vary', 'Origin');
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Requested-With');
    }
    if (req.method === 'OPTIONS') {
        return res.status(origin && !originAllowed ? 403 : 204).end();
    }
    if (origin && !originAllowed && STATE_CHANGING_METHODS.has(req.method)) {
        return res.status(403).json({ detail: 'Cross-origin request forbidden.' });
    }
    next();
});
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true, limit: '1mb' }));
// Catch malformed JSON payload errors cleanly with a 400 response
app.use((err, _req, res, next) => {
    if (err instanceof SyntaxError && 'status' in err && err.status === 400) {
        return res.status(400).json({ detail: 'Invalid JSON payload.' });
    }
    next(err);
});
const ALLOWED_LANGUAGES = new Set(['cpp', 'c', 'python', 'javascript']);
const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const USERNAME_RE = /^[a-zA-Z0-9_]{3,32}$/;
const MAX_CODE_CHARS = 65536; // 64 KB
const MAX_INPUT_CHARS = 65536; // 64 KB
const MAX_STATEMENT_CHARS = 65536;
const MAX_TITLE_CHARS = 120;
function isValidSlug(slug) {
    return typeof slug === 'string' && slug.length <= 64 && SLUG_RE.test(slug);
}
function parsePositiveInt(val) {
    const n = Number(val);
    if (Number.isInteger(n) && n > 0 && n <= 2147483647)
        return n;
    return null;
}
function parseDateIso(raw) {
    if (!raw || typeof raw !== 'string' && typeof raw !== 'number')
        return null;
    const parsed = Date.parse(String(raw));
    if (Number.isNaN(parsed))
        return null;
    return new Date(parsed).toISOString();
}
const asyncHandler = (fn) => {
    return (req, res, next) => {
        Promise.resolve(fn(req, res, next)).catch(next);
    };
};
function createRateLimiter(windowMs, maxRequests, message) {
    const hits = new Map();
    const timer = setInterval(() => {
        const now = Date.now();
        for (const [key, entry] of hits.entries()) {
            if (now > entry.resetTime) {
                hits.delete(key);
            }
        }
    }, Math.max(10000, windowMs));
    timer.unref();
    return (req, res, next) => {
        const ip = req.ip || req.socket.remoteAddress || 'unknown-client';
        const now = Date.now();
        let record = hits.get(ip);
        if (!record || now > record.resetTime) {
            record = { count: 1, resetTime: now + windowMs };
            hits.set(ip, record);
            return next();
        }
        record.count++;
        if (record.count > maxRequests) {
            const retryAfterSeconds = Math.ceil((record.resetTime - now) / 1000);
            res.setHeader('Retry-After', String(retryAfterSeconds));
            return res.status(429).json({ detail: message });
        }
        next();
    };
}
const authRateLimiter = createRateLimiter(60000, 30, 'Too many requests. Please try again in a minute.');
const runRateLimiter = createRateLimiter(60000, 45, 'Too many code execution requests. Please wait a minute.');
// Password hashing & timing attack safeguards
const DUMMY_SALT = '00000000000000000000000000000000';
const DUMMY_HASH = crypto.scryptSync('dummy-password', DUMMY_SALT, 64);
function hashPassword(password) {
    const salt = crypto.randomBytes(16).toString('hex');
    const derived = crypto.scryptSync(password, salt, 64).toString('hex');
    return `${salt}:${derived}`;
}
function verifyPassword(password, stored) {
    const [salt, keyHex] = stored.split(':');
    if (!salt || !keyHex) {
        dummyVerifyPassword(password);
        return false;
    }
    const derived = crypto.scryptSync(password, salt, 64);
    const storedBuf = Buffer.from(keyHex, 'hex');
    if (derived.length !== storedBuf.length) {
        dummyVerifyPassword(password);
        return false;
    }
    return crypto.timingSafeEqual(derived, storedBuf);
}
function dummyVerifyPassword(password = 'dummy') {
    const derived = crypto.scryptSync(password, DUMMY_SALT, 64);
    crypto.timingSafeEqual(derived, DUMMY_HASH);
    return false;
}
const users = new Map();
// Use configured secret or an in-memory random 32-byte secret fallback
const RUNTIME_SECRET_FALLBACK = crypto.randomBytes(32).toString('hex');
const SESSION_SECRET = process.env.SESSION_SECRET ||
    process.env.JWT_SECRET ||
    process.env.SECRET_KEY ||
    RUNTIME_SECRET_FALLBACK;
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
const SESSION_COOKIE_NAME = 'jb_session';
const SESSION_MAX_AGE_SECONDS = 7 * 24 * 60 * 60; // 7 days
const FORBIDDEN_COOKIE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
function parseCookies(cookieHeader) {
    const out = Object.create(null);
    if (!cookieHeader || typeof cookieHeader !== 'string')
        return out;
    for (const pair of cookieHeader.split(';')) {
        const eqIdx = pair.indexOf('=');
        if (eqIdx === -1)
            continue;
        const key = pair.slice(0, eqIdx).trim();
        if (!key || FORBIDDEN_COOKIE_KEYS.has(key))
            continue;
        const rawVal = pair.slice(eqIdx + 1).trim();
        try {
            out[key] = decodeURIComponent(rawVal);
        }
        catch {
            out[key] = rawVal;
        }
    }
    return out;
}
function isSecureCookieRequest(req) {
    if (process.env.NODE_ENV === 'production' || process.env.VERCEL === '1')
        return true;
    const proto = req.headers['x-forwarded-proto'];
    if (typeof proto === 'string' && proto.split(',')[0].trim() === 'https')
        return true;
    return req.secure === true;
}
function buildCookieString(name, value, maxAgeSeconds, secure) {
    const parts = [
        `${name}=${encodeURIComponent(value)}`,
        'HttpOnly',
        'Path=/',
        'SameSite=Lax',
        `Max-Age=${maxAgeSeconds}`,
    ];
    if (maxAgeSeconds === 0) {
        parts.push('Expires=Thu, 01 Jan 1970 00:00:00 GMT');
    }
    if (secure) {
        parts.push('Secure');
    }
    return parts.join('; ');
}
function setSessionCookie(req, res, token) {
    res.setHeader('Set-Cookie', buildCookieString(SESSION_COOKIE_NAME, token, SESSION_MAX_AGE_SECONDS, isSecureCookieRequest(req)));
}
function clearSessionCookie(req, res) {
    res.setHeader('Set-Cookie', buildCookieString(SESSION_COOKIE_NAME, '', 0, isSecureCookieRequest(req)));
}
function verifySessionToken(token) {
    if (!token || typeof token !== 'string')
        return null;
    const parts = token.split('.');
    if (parts.length !== 2)
        return null;
    const [data, signature] = parts;
    if (!data || !signature)
        return null;
    try {
        const expectedSig = crypto.createHmac('sha256', SESSION_SECRET).update(data).digest('base64url');
        const sigBuf = Buffer.from(signature);
        const expBuf = Buffer.from(expectedSig);
        if (sigBuf.length !== expBuf.length) {
            crypto.timingSafeEqual(DUMMY_HASH, DUMMY_HASH);
            return null;
        }
        if (!crypto.timingSafeEqual(sigBuf, expBuf)) {
            return null;
        }
        const payload = JSON.parse(Buffer.from(data, 'base64url').toString('utf8'));
        if (!payload ||
            typeof payload !== 'object' ||
            typeof payload.username !== 'string' ||
            !USERNAME_RE.test(payload.username) ||
            typeof payload.isAdmin !== 'boolean' ||
            typeof payload.exp !== 'number') {
            return null;
        }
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
    if (problems.size === 0) {
        const sampleSlug = 'two-sum';
        problems.set(sampleSlug, {
            slug: sampleSlug,
            title: 'Two Sum',
            statement: 'Given an array of integers nums and an integer target, return indices of the two numbers such that they add up to target.\n\nInput:\nFirst line: integer N and target\nSecond line: N space-separated integers\n\nOutput:\nTwo 0-based indices on a single line.',
            timeLimitMs: 1000,
            memoryLimitMb: 256,
            checker: 'exact',
            isPublic: true,
        });
        const sampleTestId = testIdCounter++;
        tests.set(sampleTestId, {
            id: sampleTestId,
            problemSlug: sampleSlug,
            input: '4 9\n2 7 11 15\n',
            expectedOutput: '0 1\n',
            isSample: true,
        });
    }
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
            const letter = parts[0].toUpperCase();
            const slug = parts[1];
            if (/^[A-Z0-9]{1,4}$/.test(letter) && isValidSlug(slug)) {
                out.push({ letter, slug });
            }
        }
    }
    return out;
}
function authenticate(req, res, next) {
    const cookies = parseCookies(req.headers.cookie);
    const token = cookies[SESSION_COOKIE_NAME];
    if (!token) {
        return res.status(401).json({ detail: 'Authentication required' });
    }
    const payload = verifySessionToken(token);
    if (!payload) {
        clearSessionCookie(req, res);
        return res.status(401).json({ detail: 'Invalid or expired session' });
    }
    // Look up in-memory user or fall back to verified stateless cookie payload across cold starts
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
app.post('/api/auth/register', authRateLimiter, (req, res) => {
    const username = String(req.body?.username || '').trim();
    const password = String(req.body?.password || '');
    if (!USERNAME_RE.test(username) || password.length < 8 || password.length > 128) {
        return res.status(422).json({ detail: 'Username: 3–32 chars (letters, numbers, _). Password: 8–128 chars.' });
    }
    if (users.has(username)) {
        return res.status(400).json({ detail: 'Username already taken.' });
    }
    const user = { username, passwordHash: hashPassword(password), isAdmin: false };
    users.set(username, user);
    const token = createSessionToken(username, false);
    setSessionCookie(req, res, token);
    res.json({
        user: { username: user.username, is_admin: false, role: 'user' },
    });
});
app.post('/api/auth/login', authRateLimiter, (req, res) => {
    const username = String(req.body?.username || '').trim();
    const password = String(req.body?.password || '');
    const expectedRole = req.body?.expected_role;
    if (password.length > 128) {
        dummyVerifyPassword('dummy');
        return res.status(401).json({ detail: 'Incorrect username or password.' });
    }
    const user = users.get(username);
    if (!user) {
        dummyVerifyPassword(password);
        return res.status(401).json({ detail: 'Incorrect username or password.' });
    }
    if (!verifyPassword(password, user.passwordHash)) {
        return res.status(401).json({ detail: 'Incorrect username or password.' });
    }
    if (expectedRole === 'admin' && !user.isAdmin) {
        return res.status(403).json({ detail: 'This account does not have admin access.' });
    }
    if (expectedRole === 'user' && user.isAdmin) {
        return res.status(403).json({ detail: 'Use the Admin Login tab.' });
    }
    const token = createSessionToken(user.username, user.isAdmin);
    setSessionCookie(req, res, token);
    res.json({
        user: { username: user.username, is_admin: user.isAdmin, role: user.isAdmin ? 'admin' : 'user' },
    });
});
app.post('/api/auth/logout', (req, res) => {
    clearSessionCookie(req, res);
    res.status(204).end();
});
app.post('/api/auth/reset-password', authRateLimiter, (req, res) => {
    const username = String(req.body?.username || '').trim();
    const currentPassword = String(req.body?.current_password || '');
    const newPassword = String(req.body?.new_password || '');
    const expectedRole = req.body?.expected_role;
    if (!username || !currentPassword || !newPassword) {
        return res.status(422).json({ detail: 'Fill in username, current password, and new password.' });
    }
    if (currentPassword.length > 128 || newPassword.length > 128) {
        dummyVerifyPassword('dummy');
        return res.status(422).json({ detail: 'Password must be 128 characters or fewer.' });
    }
    const user = users.get(username);
    if (!user) {
        dummyVerifyPassword(currentPassword);
        return res.status(401).json({ detail: 'Incorrect username or current password.' });
    }
    if (!verifyPassword(currentPassword, user.passwordHash)) {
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
    const slug = String(req.params.slug);
    if (!isValidSlug(slug)) {
        return res.status(400).json({ detail: 'Invalid problem slug format.' });
    }
    const user = req.user;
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
app.post('/api/problems/:slug/runs', authenticate, runRateLimiter, asyncHandler(async (req, res) => {
    const slug = String(req.params.slug);
    if (!isValidSlug(slug)) {
        return res.status(400).json({ detail: 'Invalid problem slug format.' });
    }
    const language = String(req.body?.language || '');
    const code = String(req.body?.code || '');
    const input = String(req.body?.input || '');
    if (!ALLOWED_LANGUAGES.has(language)) {
        return res.status(422).json({ detail: 'Unsupported language.' });
    }
    if (!code.trim()) {
        return res.status(422).json({ detail: 'Code cannot be empty.' });
    }
    if (code.length > MAX_CODE_CHARS) {
        return res.status(422).json({ detail: 'Code exceeds maximum size limit (64 KB).' });
    }
    if (input.length > MAX_INPUT_CHARS) {
        return res.status(422).json({ detail: 'Input exceeds maximum size limit (64 KB).' });
    }
    const problem = problems.get(slug);
    if (!problem) {
        return res.status(404).json({ detail: 'Problem not found' });
    }
    const user = req.user;
    if (!problem.isPublic && !user.isAdmin && !isProblemInVisibleContest(slug)) {
        return res.status(403).json({ detail: 'Problem is not available yet' });
    }
    const timeoutMs = (problem.timeLimitMs || 2000) + 500;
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
            stderr: result.timedOut ? `Time Limit Exceeded (${problem.timeLimitMs || 2000} ms)` : result.stderr,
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
}));
app.post('/api/problems/:slug/submissions', authenticate, runRateLimiter, (req, res) => {
    const problemSlug = String(req.params.slug);
    if (!isValidSlug(problemSlug)) {
        return res.status(400).json({ detail: 'Invalid problem slug format.' });
    }
    const language = String(req.body?.language || '');
    const code = String(req.body?.code || '');
    const contestSlug = req.body?.contest_slug ? String(req.body.contest_slug) : undefined;
    if (!ALLOWED_LANGUAGES.has(language)) {
        return res.status(422).json({ detail: 'Unsupported language.' });
    }
    if (!code.trim()) {
        return res.status(422).json({ detail: 'Code cannot be empty.' });
    }
    if (code.length > MAX_CODE_CHARS) {
        return res.status(422).json({ detail: 'Code exceeds maximum size limit (64 KB).' });
    }
    const p = problems.get(problemSlug);
    if (!p) {
        return res.status(404).json({ detail: 'Problem not found' });
    }
    const user = req.user;
    if (!p.isPublic && !user.isAdmin && !isProblemInVisibleContest(problemSlug)) {
        return res.status(403).json({ detail: 'Problem is not available yet' });
    }
    if (contestSlug) {
        if (!isValidSlug(contestSlug)) {
            return res.status(400).json({ detail: 'Invalid contest slug format.' });
        }
        const c = contests.get(contestSlug);
        if (!c) {
            return res.status(404).json({ detail: 'Contest not found' });
        }
        const state = getContestState(c);
        if (state === 'upcoming' && !user.isAdmin) {
            return res.status(403).json({ detail: 'Contest has not started yet' });
        }
        if (state === 'ended' && !user.isAdmin) {
            return res.status(403).json({ detail: 'Contest has already ended' });
        }
        if (!c.problems.some((prob) => prob.slug === problemSlug)) {
            return res.status(400).json({ detail: 'Problem is not part of this contest.' });
        }
    }
    const subId = subIdCounter++;
    const submission = {
        id: subId,
        username: user.username,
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
    const subId = parsePositiveInt(req.params.id);
    if (!subId) {
        return res.status(400).json({ detail: 'Invalid submission ID format.' });
    }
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
    if (!isValidSlug(contestSlug)) {
        return res.status(400).json({ detail: 'Invalid contest slug format.' });
    }
    const c = contests.get(contestSlug);
    if (!c) {
        return res.status(404).json({ detail: 'Contest not found' });
    }
    const now = Date.now();
    const starts = new Date(c.startsAt).getTime();
    const state = getContestState(c, now);
    const user = req.user;
    const username = user.username;
    const contestProblems = state === 'upcoming' && !user.isAdmin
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
    const statement = String(req.body?.statement || '');
    if (!isValidSlug(slug)) {
        return res.status(422).json({ detail: 'Slug must be lowercase letters, numbers, and hyphens (max 64 chars).' });
    }
    if (!title || title.length > MAX_TITLE_CHARS) {
        return res.status(422).json({ detail: 'Title is required (max 120 chars).' });
    }
    if (statement.length > MAX_STATEMENT_CHARS) {
        return res.status(422).json({ detail: 'Statement exceeds maximum allowed size (64 KB).' });
    }
    if (problems.has(slug)) {
        return res.status(409).json({ detail: 'A problem with this slug already exists.' });
    }
    const p = {
        slug,
        title,
        statement,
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
    const slug = String(req.params.slug);
    if (!isValidSlug(slug)) {
        return res.status(400).json({ detail: 'Invalid problem slug format.' });
    }
    const p = problems.get(slug);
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
    if (!isValidSlug(slug)) {
        return res.status(400).json({ detail: 'Invalid problem slug format.' });
    }
    const existing = problems.get(slug);
    if (!existing)
        return res.status(404).json({ detail: 'Problem not found' });
    const { title, statement, time_limit_ms, memory_limit_mb, checker, is_public } = req.body || {};
    if (title !== undefined) {
        const cleanTitle = String(title).trim();
        if (cleanTitle && cleanTitle.length <= MAX_TITLE_CHARS)
            existing.title = cleanTitle;
    }
    if (statement !== undefined) {
        const cleanStmt = String(statement);
        if (cleanStmt.length <= MAX_STATEMENT_CHARS)
            existing.statement = cleanStmt;
    }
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
    if (!isValidSlug(problemSlug)) {
        return res.status(400).json({ detail: 'Invalid problem slug format.' });
    }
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
    if (!isValidSlug(problemSlug)) {
        return res.status(400).json({ detail: 'Invalid problem slug format.' });
    }
    if (!problems.has(problemSlug))
        return res.status(404).json({ detail: 'Problem not found' });
    const { input, expected_output, is_sample } = req.body || {};
    const inStr = String(input || '');
    const outStr = String(expected_output || '');
    if (inStr.length > MAX_INPUT_CHARS || outStr.length > MAX_INPUT_CHARS) {
        return res.status(422).json({ detail: 'Test data exceeds maximum size limit (64 KB).' });
    }
    const t = {
        id: testIdCounter++,
        problemSlug,
        input: inStr,
        expectedOutput: outStr,
        isSample: Boolean(is_sample),
    };
    tests.set(t.id, t);
    res.json(t);
});
app.delete('/api/admin/tests/:id', authenticate, (req, res) => {
    if (!req.user.isAdmin)
        return res.status(403).json({ detail: 'Admin only' });
    const testId = parsePositiveInt(req.params.id);
    if (!testId) {
        return res.status(400).json({ detail: 'Invalid test ID format.' });
    }
    if (!tests.has(testId)) {
        return res.status(404).json({ detail: 'Test case not found.' });
    }
    tests.delete(testId);
    res.status(204).end();
});
app.post('/api/admin/problems/:slug/rejudge', authenticate, (req, res) => {
    if (!req.user.isAdmin)
        return res.status(403).json({ detail: 'Admin only' });
    const slug = String(req.params.slug);
    if (!isValidSlug(slug)) {
        return res.status(400).json({ detail: 'Invalid problem slug format.' });
    }
    if (!problems.has(slug))
        return res.status(404).json({ detail: 'Problem not found' });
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
    const rawStarts = req.body?.starts_at;
    const rawEnds = req.body?.ends_at;
    const startsAt = rawStarts ? parseDateIso(rawStarts) : new Date().toISOString();
    const endsAt = rawEnds ? parseDateIso(rawEnds) : new Date(Date.now() + 3600000).toISOString();
    if (!startsAt || !endsAt) {
        return res.status(422).json({ detail: 'Invalid start or end date format.' });
    }
    if (!isValidSlug(slug))
        return res.status(422).json({ detail: 'Slug must be lowercase letters, numbers, and hyphens.' });
    if (!title || title.length > MAX_TITLE_CHARS)
        return res.status(422).json({ detail: 'Title is required (max 120 chars).' });
    if (Date.parse(endsAt) <= Date.parse(startsAt))
        return res.status(422).json({ detail: 'End time must be after start time.' });
    if (contests.has(slug))
        return res.status(409).json({ detail: 'A contest with this slug already exists.' });
    const c = {
        slug,
        title,
        description: String(req.body?.description || '').slice(0, 4096),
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
    if (!isValidSlug(slug)) {
        return res.status(400).json({ detail: 'Invalid contest slug format.' });
    }
    const existing = contests.get(slug);
    if (!existing)
        return res.status(404).json({ detail: 'Contest not found' });
    const { title, description, starts_at, ends_at, problems: probsStr } = req.body || {};
    let nextStart = existing.startsAt;
    if (starts_at !== undefined) {
        const parsedStart = parseDateIso(starts_at);
        if (!parsedStart)
            return res.status(422).json({ detail: 'Invalid starts_at date format.' });
        nextStart = parsedStart;
    }
    let nextEnd = existing.endsAt;
    if (ends_at !== undefined) {
        const parsedEnd = parseDateIso(ends_at);
        if (!parsedEnd)
            return res.status(422).json({ detail: 'Invalid ends_at date format.' });
        nextEnd = parsedEnd;
    }
    if (Date.parse(nextEnd) <= Date.parse(nextStart)) {
        return res.status(422).json({ detail: 'End time must be after start time.' });
    }
    existing.title = title !== undefined ? String(title).trim().slice(0, MAX_TITLE_CHARS) || existing.title : existing.title;
    existing.description = description !== undefined ? String(description).slice(0, 4096) : existing.description;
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
    const subId = parsePositiveInt(req.params.id);
    if (!subId) {
        return res.status(400).json({ detail: 'Invalid submission ID format.' });
    }
    const sub = submissions.get(subId);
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
// Central error handling middleware to catch unhandled errors and avoid leaking stack traces
app.use((err, _req, res, _next) => {
    console.error('Unhandled server error:', err?.message || err);
    if (res.headersSent)
        return;
    res.status(500).json({ detail: 'Internal server error.' });
});
app.use('/api', (_req, res) => {
    res.status(404).json({ detail: 'API route not found' });
});
const isTest = process.env.NODE_ENV === 'test' || process.env.TEST === '1';
if (!isTest) {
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
}
export default app;
