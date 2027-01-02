import http from 'http';
import app from '../server.js';
import assert from 'assert';

let server: http.Server;
let baseUrl: string;

function request(
  method: string,
  path: string,
  options: {
    headers?: Record<string, string>;
    body?: any;
    rawBody?: string;
    cookie?: string;
  } = {}
): Promise<{ status: number; headers: http.IncomingHttpHeaders; body: any }> {
  return new Promise((resolve, reject) => {
    const url = new URL(path, baseUrl);
    const reqHeaders: Record<string, string> = { ...(options.headers || {}) };
    if (options.cookie) {
      reqHeaders.Cookie = options.cookie;
    }

    let payload = options.rawBody;
    if (options.body !== undefined && payload === undefined) {
      payload = JSON.stringify(options.body);
      reqHeaders['Content-Type'] = 'application/json';
    }
    if (payload !== undefined) {
      reqHeaders['Content-Length'] = Buffer.byteLength(payload).toString();
    }

    const req = http.request(
      url,
      {
        method,
        headers: reqHeaders,
      },
      (res) => {
        let rawData = '';
        res.on('data', (chunk) => {
          rawData += chunk;
        });
        res.on('end', () => {
          let parsed: any = rawData;
          try {
            parsed = JSON.parse(rawData);
          } catch {
            // keep raw string
          }
          resolve({ status: res.statusCode || 0, headers: res.headers, body: parsed });
        });
      }
    );

    req.on('error', reject);
    if (payload !== undefined) {
      req.write(payload);
    }
    req.end();
  });
}

function getSetCookieHeader(headers: http.IncomingHttpHeaders): string {
  const raw = headers['set-cookie'];
  if (!raw) return '';
  return Array.isArray(raw) ? raw.join('; ') : raw;
}

function extractSessionCookiePair(headers: http.IncomingHttpHeaders): string {
  const raw = headers['set-cookie'];
  const list = Array.isArray(raw) ? raw : raw ? [raw] : [];
  for (const cookie of list) {
    const firstPart = cookie.split(';')[0].trim();
    if (firstPart.startsWith('jb_session=')) {
      return firstPart;
    }
  }
  return '';
}

async function runTests() {
  console.log('--- Starting JudgeBox Cookie Auth & Backend Security Verification ---');

  await new Promise<void>((resolve) => {
    server = app.listen(0, '127.0.0.1', () => {
      const addr = server.address() as any;
      baseUrl = `http://127.0.0.1:${addr.port}`;
      console.log(`Test server running at ${baseUrl}`);
      resolve();
    });
  });

  try {
    // 1. Security Headers
    console.log('\n[TEST 1] Security Headers & X-Powered-By check');
    const health = await request('GET', '/healthz');
    assert.strictEqual(health.status, 200);
    assert.strictEqual(health.headers['x-powered-by'], undefined, 'x-powered-by must be disabled');
    assert.strictEqual(health.headers['x-content-type-options'], 'nosniff');
    assert.strictEqual(health.headers['x-frame-options'], 'SAMEORIGIN');
    assert.strictEqual(health.headers['referrer-policy'], 'strict-origin-when-cross-origin');
    console.log('✓ Security headers verified');

    // 2. Malformed JSON Body Handling
    console.log('\n[TEST 2] Malformed JSON Body Handling');
    const malformed = await request('POST', '/api/auth/login', {
      rawBody: '{"invalid": json syntax',
      headers: { 'Content-Type': 'application/json' },
    });
    assert.strictEqual(malformed.status, 400, 'Malformed JSON must return HTTP 400');
    assert.strictEqual(malformed.body?.detail, 'Invalid JSON payload.');
    console.log('✓ Malformed JSON rejected cleanly with 400 and safe error detail');

    // 3. Admin Login & HttpOnly Signed Cookie Attributes
    console.log('\n[TEST 3] Admin Login & HttpOnly SameSite=Lax Cookie');
    const adminLogin = await request('POST', '/api/auth/login', {
      body: { username: 'maryemrakhshaan0715', password: 'july15', expected_role: 'admin' },
    });
    assert.strictEqual(adminLogin.status, 200, 'Admin login must succeed');
    assert.strictEqual(adminLogin.body?.access_token, undefined, 'Must not expose raw token in JSON body');
    assert.strictEqual(adminLogin.body?.user?.is_admin, true);

    const setCookie = getSetCookieHeader(adminLogin.headers);
    assert.ok(setCookie.includes('jb_session='), 'Set-Cookie must include jb_session');
    assert.ok(setCookie.includes('HttpOnly'), 'Cookie must be HttpOnly');
    assert.ok(setCookie.includes('Path=/'), 'Cookie must have Path=/');
    assert.ok(setCookie.includes('SameSite=Lax'), 'Cookie must be SameSite=Lax');
    assert.ok(setCookie.includes('Max-Age=604800'), 'Cookie must have 7-day Max-Age');

    const adminCookie = extractSessionCookiePair(adminLogin.headers);
    assert.ok(adminCookie, 'Must extract jb_session cookie pair');

    // Verify /api/me accepts valid signed cookie
    const meRes = await request('GET', '/api/me', { cookie: adminCookie });
    assert.strictEqual(meRes.status, 200);
    assert.strictEqual(meRes.body?.username, 'maryemrakhshaan0715');
    assert.strictEqual(meRes.body?.is_admin, true);

    // Verify Secure flag is set behind HTTPS proxy
    const httpsLogin = await request('POST', '/api/auth/login', {
      headers: { 'X-Forwarded-Proto': 'https' },
      body: { username: 'maryemrakhshaan0715', password: 'july15', expected_role: 'admin' },
    });
    assert.strictEqual(httpsLogin.status, 200);
    assert.ok(getSetCookieHeader(httpsLogin.headers).includes('Secure'), 'Cookie must include Secure over HTTPS');
    console.log('✓ HttpOnly SameSite=Lax 7-day signed cookie verified (Secure over HTTPS)');

    // 4. Register Sets Cookie & Bearer Header Without Cookie Is Rejected
    console.log('\n[TEST 4] Registration Cookie & Cookie-Only Auth Enforcement');
    const regRes = await request('POST', '/api/auth/register', {
      body: { username: 'cookie_user_1', password: 'StrongPassword123!' },
    });
    assert.strictEqual(regRes.status, 200);
    assert.strictEqual(regRes.body?.access_token, undefined, 'Register must not return raw token in JSON body');
    const regCookie = extractSessionCookiePair(regRes.headers);
    assert.ok(regCookie, 'Register must set jb_session cookie');
    const regMe = await request('GET', '/api/me', { cookie: regCookie });
    assert.strictEqual(regMe.status, 200);
    assert.strictEqual(regMe.body?.username, 'cookie_user_1');

    // Raw Bearer header without cookie must be rejected
    const rawBearerValue = decodeURIComponent(adminCookie.slice('jb_session='.length));
    const bearerRes = await request('GET', '/api/me', {
      headers: { Authorization: `Bearer ${rawBearerValue}` },
    });
    assert.strictEqual(bearerRes.status, 401, 'Bearer header without cookie must not authenticate');
    console.log('✓ Registration cookie and cookie-only auth verified');

    // 5. Cookie Signature Tampering Prevention & Cleanup
    console.log('\n[TEST 5] Session Cookie Tampering Verification');
    const [tData] = rawBearerValue.split('.');
    const tamperedCookie = `jb_session=${encodeURIComponent(`${tData}.invalidSignature1234567890`)}`;
    const tamperedRes = await request('GET', '/api/me', { cookie: tamperedCookie });
    assert.strictEqual(tamperedRes.status, 401);
    assert.strictEqual(tamperedRes.body?.detail, 'Invalid or expired session');
    assert.ok(getSetCookieHeader(tamperedRes.headers).includes('Max-Age=0'), 'Invalid cookie must be cleared');
    console.log('✓ Tampered HMAC signature rejected with 401 and cookie cleared');

    // 6. Logout Clears Cookie Cleanly
    console.log('\n[TEST 6] Logout Clears Session Cookie');
    const logoutRes = await request('POST', '/api/auth/logout', { cookie: regCookie });
    assert.strictEqual(logoutRes.status, 204);
    const logoutCookie = getSetCookieHeader(logoutRes.headers);
    assert.ok(logoutCookie.includes('jb_session='), 'Logout must send Set-Cookie for jb_session');
    assert.ok(logoutCookie.includes('Max-Age=0'), 'Logout must expire cookie immediately');
    assert.ok(logoutCookie.includes('HttpOnly'), 'Logout cookie must remain HttpOnly');
    assert.ok(logoutCookie.includes('SameSite=Lax'), 'Logout cookie must remain SameSite=Lax');
    console.log('✓ Logout endpoint clears cookie cleanly');

    // 7. CORS & CSRF Origin Protection
    console.log('\n[TEST 7] CORS & Cross-Origin CSRF Protection');
    const badOriginRes = await request('POST', '/api/problems/two-sum/submissions', {
      cookie: adminCookie,
      headers: { Origin: 'https://evil.example.com' },
      body: { language: 'python', code: 'print(0, 1)' },
    });
    assert.strictEqual(badOriginRes.status, 403, 'Cross-origin mutation must be rejected with 403');
    assert.strictEqual(badOriginRes.headers['access-control-allow-origin'], undefined, 'Must not emit wildcard CORS');

    const sameOriginRes = await request('GET', '/api/me', {
      cookie: adminCookie,
      headers: { Origin: baseUrl },
    });
    assert.strictEqual(sameOriginRes.status, 200);
    assert.strictEqual(sameOriginRes.headers['access-control-allow-origin'], baseUrl);
    assert.strictEqual(sameOriginRes.headers['access-control-allow-credentials'], 'true');
    console.log('✓ Same-origin credentialed CORS and cross-origin CSRF guard verified');

    // 8. User Enumeration Mitigation
    console.log('\n[TEST 8] Timing enumeration mitigation for non-existent users');
    const nonExistent = await request('POST', '/api/auth/login', {
      body: { username: 'user_that_does_not_exist_at_all', password: 'wrongpassword123' },
    });
    assert.strictEqual(nonExistent.status, 401);
    assert.strictEqual(nonExistent.body?.detail, 'Incorrect username or password.');
    console.log('✓ Non-existent user login returns uniform 401 error message');

    // 9. Student Login & Role Boundary Enforcement
    console.log('\n[TEST 9] Student User Login & Role Boundary Enforcement');
    const studentLogin = await request('POST', '/api/auth/login', {
      body: { username: 'student', password: 'student123', expected_role: 'user' },
    });
    assert.strictEqual(studentLogin.status, 200);
    const studentCookie = extractSessionCookiePair(studentLogin.headers);
    assert.ok(studentCookie);

    const forbiddenAdmin = await request('GET', '/api/admin/overview', { cookie: studentCookie });
    assert.strictEqual(forbiddenAdmin.status, 403, 'Regular student must not access admin endpoints');
    console.log('✓ Student correctly blocked with 403 from admin routes');

    // 10. Input Validation & Hidden Contest Problem Authorization
    console.log('\n[TEST 10] Input Validation & Hidden Problem Authorization');
    const pathTraversalSlug = await request('GET', '/api/problems/..%2f..%2fetc%2fpasswd', {
      cookie: studentCookie,
    });
    assert.strictEqual(pathTraversalSlug.status, 400);

    const giantCode = 'x = 1\n'.repeat(100000);
    const giantCodeRes = await request('POST', '/api/problems/two-sum/runs', {
      cookie: studentCookie,
      body: { language: 'python', code: giantCode, input: '' },
    });
    assert.strictEqual(giantCodeRes.status, 422);

    const hiddenSlug = 'secret-contest-problem';
    const createHidden = await request('POST', '/api/admin/problems', {
      cookie: adminCookie,
      body: {
        slug: hiddenSlug,
        title: 'Secret Contest Problem',
        statement: 'Hidden from public',
        is_public: false,
      },
    });
    assert.strictEqual(createHidden.status, 200);

    assert.strictEqual(
      (await request('GET', `/api/problems/${hiddenSlug}`, { cookie: studentCookie })).status,
      403
    );
    assert.strictEqual(
      (
        await request('POST', `/api/problems/${hiddenSlug}/runs`, {
          cookie: studentCookie,
          body: { language: 'python', code: 'print(42)', input: '' },
        })
      ).status,
      403
    );
    assert.strictEqual(
      (
        await request('POST', `/api/problems/${hiddenSlug}/submissions`, {
          cookie: studentCookie,
          body: { language: 'python', code: 'print(42)' },
        })
      ).status,
      403
    );
    console.log('✓ Input validation and hidden contest problem authz verified');

    // 11. IDOR Protection & Invalid Date Handling
    console.log('\n[TEST 11] IDOR Protection & Invalid Date Format Handling');
    const subRes = await request('POST', '/api/problems/two-sum/submissions', {
      cookie: adminCookie,
      body: { language: 'python', code: 'print(0, 1)' },
    });
    assert.strictEqual(subRes.status, 200);
    const idorCheck = await request('GET', `/api/submissions/${subRes.body.id}`, { cookie: studentCookie });
    assert.strictEqual(idorCheck.status, 403);
    const badIdCheck = await request('GET', '/api/submissions/abc_not_number', { cookie: studentCookie });
    assert.strictEqual(badIdCheck.status, 400);

    const badDateContest = await request('POST', '/api/admin/contests', {
      cookie: adminCookie,
      body: {
        slug: 'invalid-date-contest',
        title: 'Broken Date Contest',
        starts_at: 'completely-invalid-date-string',
        ends_at: '2027-12-31T23:59:59Z',
      },
    });
    assert.strictEqual(badDateContest.status, 422);
    console.log('✓ IDOR protection and invalid date handling verified');

    // 12. Sandboxed Execution & Timeout
    console.log('\n[TEST 12] Safe Execution & Timeout Handling');
    const runFast = await request('POST', '/api/problems/two-sum/runs', {
      cookie: adminCookie,
      body: {
        language: 'python',
        code: 'import sys\n_ = sys.stdin.read()\nprint("0 1")',
        input: '4 9\n2 7 11 15\n',
      },
    });
    assert.strictEqual(runFast.status, 200);
    assert.strictEqual(runFast.body.verdict, 'Finished');
    assert.strictEqual(runFast.body.stdout.trim(), '0 1');

    const runTimeout = await request('POST', '/api/problems/two-sum/runs', {
      cookie: adminCookie,
      body: {
        language: 'python',
        code: 'import time\nwhile True:\n    time.sleep(0.1)',
        input: '',
      },
    });
    assert.strictEqual(runTimeout.status, 200);
    assert.strictEqual(runTimeout.body.verdict, 'Time Limit Exceeded');
    console.log('✓ Normal run and infinite loop timeout verified');

    // 13. Rate Limiting Protection on Login
    console.log('\n[TEST 13] Rate Limiter Trigger on /api/auth/login');
    let throttled = false;
    for (let i = 0; i < 35; i++) {
      const res = await request('POST', '/api/auth/login', {
        body: { username: 'maryemrakhshaan0715', password: 'wrong' },
      });
      if (res.status === 429) {
        throttled = true;
        assert.ok(res.headers['retry-after'], 'Retry-After header present');
        break;
      }
    }
    assert.strictEqual(throttled, true, 'Rapid-fire requests must trigger 429 rate limit');
    console.log('✓ Rate limiting verified with 429 and Retry-After header');

    console.log('\n========================================');
    console.log('ALL 13 BACKEND SECURITY TESTS PASSED! 🎉');
    console.log('========================================\n');
  } finally {
    server.close();
  }
}

runTests().catch((err) => {
  console.error('Test suite failed:', err);
  process.exit(1);
});
