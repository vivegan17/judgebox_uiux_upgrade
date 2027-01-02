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
  } = {}
): Promise<{ status: number; headers: http.IncomingHttpHeaders; body: any }> {
  return new Promise((resolve, reject) => {
    const url = new URL(path, baseUrl);
    const reqHeaders: Record<string, string> = { ...(options.headers || {}) };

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

async function runTests() {
  console.log('--- Starting JudgeBox Backend Security Hardening & Audit Verification ---');

  // Start test server on random ephemeral port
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

    // 2. Malformed JSON Body Handling (Prevention of stack trace exposure)
    console.log('\n[TEST 2] Malformed JSON Body Handling');
    const malformed = await request('POST', '/api/auth/login', {
      rawBody: '{"invalid": json syntax',
      headers: { 'Content-Type': 'application/json' },
    });
    assert.strictEqual(malformed.status, 400, 'Malformed JSON must return HTTP 400');
    assert.strictEqual(malformed.body?.detail, 'Invalid JSON payload.');
    console.log('✓ Malformed JSON rejected cleanly with 400 and safe error detail');

    // 3. Admin Authentication & Stateless HMAC-SHA256 Token
    console.log('\n[TEST 3] Admin Authentication & Session Token');
    const adminLogin = await request('POST', '/api/auth/login', {
      body: { username: 'maryemrakhshaan0715', password: 'july15', expected_role: 'admin' },
    });
    assert.strictEqual(adminLogin.status, 200, 'Admin login must succeed');
    assert.ok(adminLogin.body?.access_token, 'Token returned');
    assert.strictEqual(adminLogin.body?.user?.is_admin, true);
    const adminToken = adminLogin.body.access_token;
    console.log('✓ Seeded admin user maryemrakhshaan0715 authenticated successfully');

    // 4. Token Tampering Prevention
    console.log('\n[TEST 4] Session Token Tampering Verification');
    const [tData, tSig] = adminToken.split('.');
    const tamperedToken = `${tData}.invalidSignature1234567890`;
    const tamperedRes = await request('GET', '/api/me', {
      headers: { Authorization: `Bearer ${tamperedToken}` },
    });
    assert.strictEqual(tamperedRes.status, 401);
    assert.strictEqual(tamperedRes.body?.detail, 'Invalid or expired session');
    console.log('✓ Tampered HMAC signature rejected with 401');

    // 5. User Enumeration Mitigation (Constant-time dummy verify)
    console.log('\n[TEST 5] Timing enumeration mitigation for non-existent users');
    const nonExistent = await request('POST', '/api/auth/login', {
      body: { username: 'user_that_does_not_exist_at_all', password: 'wrongpassword123' },
    });
    assert.strictEqual(nonExistent.status, 401);
    assert.strictEqual(nonExistent.body?.detail, 'Incorrect username or password.');
    console.log('✓ Non-existent user login returns uniform 401 error message');

    // 6. Student Login & Role Enforcement
    console.log('\n[TEST 6] Student User Login & Role Boundary Enforcement');
    const studentLogin = await request('POST', '/api/auth/login', {
      body: { username: 'student', password: 'student123', expected_role: 'user' },
    });
    assert.strictEqual(studentLogin.status, 200);
    const studentToken = studentLogin.body.access_token;

    // Student trying to access admin endpoint
    const forbiddenAdmin = await request('GET', '/api/admin/overview', {
      headers: { Authorization: `Bearer ${studentToken}` },
    });
    assert.strictEqual(forbiddenAdmin.status, 403, 'Regular student must not access admin endpoints');
    console.log('✓ Student correctly blocked with 403 from admin routes');

    // 7. Input Validation & Constraints
    console.log('\n[TEST 7] Input Validation (Slug, Password size, Code size)');
    // Invalid slug traversal attempt
    const pathTraversalSlug = await request('GET', '/api/problems/..%2f..%2fetc%2fpasswd', {
      headers: { Authorization: `Bearer ${studentToken}` },
    });
    assert.strictEqual(pathTraversalSlug.status, 400, 'Invalid slug format must return 400');

    // Oversized password (DoS protection)
    const giantPassword = 'A'.repeat(200);
    const giantPassRes = await request('POST', '/api/auth/register', {
      body: { username: 'testuser_safe', password: giantPassword },
    });
    assert.strictEqual(giantPassRes.status, 422, 'Oversized password must return 422');

    // Oversized code run (Memory/Disk DoS protection)
    const giantCode = 'x = 1\n'.repeat(100000);
    const giantCodeRes = await request('POST', '/api/problems/two-sum/runs', {
      headers: { Authorization: `Bearer ${studentToken}` },
      body: { language: 'python', code: giantCode, input: '' },
    });
    assert.strictEqual(giantCodeRes.status, 422, 'Oversized code must return 422');
    console.log('✓ Path traversal slug, oversized password, and oversized code safely rejected');

    // 8. Hidden Problem Access Control (Authz Bypass Prevention)
    console.log('\n[TEST 8] Hidden Problem Authorization (Runs & Submissions bypass fix)');
    const hiddenSlug = 'secret-contest-problem';
    // Admin creates hidden problem
    const createHidden = await request('POST', '/api/admin/problems', {
      headers: { Authorization: `Bearer ${adminToken}` },
      body: {
        slug: hiddenSlug,
        title: 'Secret Contest Problem',
        statement: 'Hidden from public',
        is_public: false,
      },
    });
    assert.strictEqual(createHidden.status, 200);

    // Student tries GET hidden problem -> 403
    const studentGetHidden = await request('GET', `/api/problems/${hiddenSlug}`, {
      headers: { Authorization: `Bearer ${studentToken}` },
    });
    assert.strictEqual(studentGetHidden.status, 403, 'Student cannot view hidden problem');

    // Student tries POST /runs against hidden problem -> 403 (Secured!)
    const studentRunHidden = await request('POST', `/api/problems/${hiddenSlug}/runs`, {
      headers: { Authorization: `Bearer ${studentToken}` },
      body: { language: 'python', code: 'print(42)', input: '' },
    });
    assert.strictEqual(studentRunHidden.status, 403, 'Student cannot execute runs on hidden problem');

    // Student tries POST /submissions against hidden problem -> 403 (Secured!)
    const studentSubHidden = await request('POST', `/api/problems/${hiddenSlug}/submissions`, {
      headers: { Authorization: `Bearer ${studentToken}` },
      body: { language: 'python', code: 'print(42)' },
    });
    assert.strictEqual(studentSubHidden.status, 403, 'Student cannot submit to hidden problem');
    console.log('✓ Hidden contest problem fully protected against unauthorized inspection, runs, and submissions');

    // 9. IDOR Submission Protection
    console.log('\n[TEST 9] IDOR Protection on Submissions');
    // Admin creates sample submission for two-sum
    const subRes = await request('POST', '/api/problems/two-sum/submissions', {
      headers: { Authorization: `Bearer ${adminToken}` },
      body: { language: 'python', code: 'print(0, 1)' },
    });
    assert.strictEqual(subRes.status, 200);
    const adminSubId = subRes.body.id;

    // Student attempts to view admin submission
    const idorCheck = await request('GET', `/api/submissions/${adminSubId}`, {
      headers: { Authorization: `Bearer ${studentToken}` },
    });
    assert.strictEqual(idorCheck.status, 403, 'User cannot view another user submission');

    // Invalid non-numeric ID check
    const badIdCheck = await request('GET', '/api/submissions/abc_not_number', {
      headers: { Authorization: `Bearer ${studentToken}` },
    });
    assert.strictEqual(badIdCheck.status, 400, 'Non-integer ID must return 400');
    console.log('✓ IDOR and invalid ID handling verified');

    // 10. Invalid Date Input Handling (RangeError Server Crash Prevention)
    console.log('\n[TEST 10] Contest Creation with Invalid Date Format (Server Crash Prevention)');
    const badDateContest = await request('POST', '/api/admin/contests', {
      headers: { Authorization: `Bearer ${adminToken}` },
      body: {
        slug: 'invalid-date-contest',
        title: 'Broken Date Contest',
        starts_at: 'completely-invalid-date-string',
        ends_at: '2027-12-31T23:59:59Z',
      },
    });
    assert.strictEqual(badDateContest.status, 422, 'Invalid date string must return 422, not crash');
    assert.strictEqual(badDateContest.body?.detail, 'Invalid start or end date format.');
    console.log('✓ Invalid date formats safely rejected without RangeError crash');

    // 11. Code Execution Sandboxing & Timeout
    console.log('\n[TEST 11] Safe Execution & Timeout Handling');
    const runFast = await request('POST', '/api/problems/two-sum/runs', {
      headers: { Authorization: `Bearer ${adminToken}` },
      body: {
        language: 'python',
        code: 'import sys\nline = sys.stdin.read().split()\nprint("0 1")',
        input: '4 9\n2 7 11 15\n',
      },
    });
    assert.strictEqual(runFast.status, 200);
    assert.strictEqual(runFast.body.verdict, 'Finished');
    assert.strictEqual(runFast.body.stdout.trim(), '0 1');

    // Timeout execution
    const runTimeout = await request('POST', '/api/problems/two-sum/runs', {
      headers: { Authorization: `Bearer ${adminToken}` },
      body: {
        language: 'python',
        code: 'import time\nwhile True:\n    time.sleep(0.1)',
        input: '',
      },
    });
    assert.strictEqual(runTimeout.status, 200);
    assert.strictEqual(runTimeout.body.verdict, 'Time Limit Exceeded');
    console.log('✓ Normal run and infinite loop timeout verified');

    // 12. Rate Limiting Protection
    console.log('\n[TEST 12] Rate Limiter Trigger');
    let throttled = false;
    for (let i = 0; i < 35; i++) {
      const res = await request('POST', '/api/auth/token', {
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
    console.log('ALL 12 BACKEND SECURITY TESTS PASSED! 🎉');
    console.log('========================================\n');
  } finally {
    server.close();
  }
}

runTests().catch((err) => {
  console.error('Test suite failed:', err);
  process.exit(1);
});
