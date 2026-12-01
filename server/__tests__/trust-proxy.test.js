// The deployment runs behind nginx, so `trust proxy` decides whether the rate
// limiters count the real client or the single proxy connection they all share.
// Asserting app.get('trust proxy') would only pin the setting; this pins the
// behaviour that depends on it — two forwarded clients must not share a bucket.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdtempSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join, resolve } from 'path';
import request from 'supertest';

// Must be set before the app import: middleware/auth.js exits the process
// without it, and chdir below puts us where dotenv finds no .env.
process.env.JWT_SECRET = 'trust-proxy-test-secret-that-is-at-least-32-chars';
const originalCwd = process.cwd();
const tmp = mkdtempSync(join(tmpdir(), 'curriculum-proxy-'));
process.env.DB_PATH = resolve(tmp, 'data.db');
process.chdir(tmp);

// loginLimiter in routes/auth.js: 10 attempts per 15 minutes, per client.
const LOGIN_MAX = 10;

let app;
beforeAll(async () => {
  ({ default: app } = await import('../index.js'));
});

afterAll(() => {
  process.chdir(originalCwd);
  rmSync(tmp, { recursive: true, force: true });
});

describe('trust proxy', () => {
  it('matches the complete public origin behind the TLS proxy', async () => {
    const check = origin => request(app).get('/api/health').set('Host', 'school.example:9443')
      .set('X-Forwarded-Proto', 'https').set('Origin', origin);
    const allowed = await check('https://school.example:9443');
    expect(allowed.headers['access-control-allow-origin']).toBe('https://school.example:9443');
    expect(allowed.headers.vary).toContain('Origin');
    for (const origin of ['http://school.example:9443', 'https://school.example', 'null']) {
      expect((await check(origin)).headers['access-control-allow-origin']).toBeUndefined();
    }
  });

  it('rate-limits per forwarded client, not per proxy connection', async () => {
    const attempt = (ip) => request(app).post('/api/auth/login')
      .set('X-Forwarded-For', ip)
      .send({ username: 'no-such-user', password: 'password123' });

    for (let i = 0; i < LOGIN_MAX; i++) {
      expect((await attempt('203.0.113.1')).status).toBe(401);
    }
    // The 11th proves the limiter counted this client at all.
    expect((await attempt('203.0.113.1')).status).toBe(429);
    // And a different client is unaffected. Without `trust proxy` both are
    // ::ffff:127.0.0.1, so this one is 429 too and the test fails.
    expect((await attempt('198.51.100.7')).status).toBe(401);
  }, 30_000);

  it('only trusts loopback peers on the immediate hop so direct callers cannot spoof X-Forwarded-For', () => {
    const trustFn = app.get('trust proxy');
    expect(typeof trustFn).toBe('function');
    expect(trustFn('127.0.0.1', 0)).toBe(true);
    expect(trustFn('::1', 0)).toBe(true);
    expect(trustFn('::ffff:127.0.0.1', 0)).toBe(true);
    expect(trustFn('127.0.0.1', 1)).toBe(false);
    expect(trustFn('203.0.113.5', 0)).toBe(false);
    expect(trustFn('10.0.0.2', 0)).toBe(false);
  });
});
