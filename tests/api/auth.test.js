import { beforeEach, describe, expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { NextRequest } from 'next/server';
import { db } from '@/lib/db/index';
import { users } from '@/lib/db/schema';
import { POST as register } from '@/app/api/auth/register/route';
import { POST as login } from '@/app/api/auth/login/route';
import { POST as logout } from '@/app/api/auth/logout/route';
import { GET as verifyGet, POST as verifyPost } from '@/app/api/auth/verify/route';
import { POST as changePassword } from '@/app/api/auth/change-password/route';
import { generateToken, verifyToken } from '@/lib/auth/jwt';
import { requireSimulationOwner } from '@/lib/auth/request';
import { isLegacyHash } from '@/lib/auth/password';
import { createTestUser, query, resetDatabase } from '../helpers/db.js';
import { call, makeRequest, readJson } from '../helpers/http.js';

beforeEach(resetDatabase);

describe('POST /api/auth/register', () => {
  test('crea el usuario, devuelve token y fija la cookie', async () => {
    const request = makeRequest('/api/auth/register', {
      method: 'POST',
      body: { email: 'Nuevo@Test.com', password: 'secret123', name: 'Nuevo' },
    });
    const response = await register(request);
    const { status, json } = await readJson(response);

    expect(status).toBe(201);
    expect(json.success).toBe(true);
    expect(json.user).toMatchObject({ email: 'nuevo@test.com', name: 'Nuevo', currencyPreference: 'EUR' });
    expect(json.user.password).toBeUndefined();
    expect(verifyToken(json.token).userId).toBe(json.user.id);
    expect(response.headers.get('set-cookie')).toContain(`auth_token=${json.token}`);

    const rows = await query('SELECT password FROM users WHERE email = ?', ['nuevo@test.com']);
    expect(rows[0].password).toMatch(/^scrypt\$/);
  });

  test('rechaza emails duplicados y datos inválidos', async () => {
    await createTestUser({ email: 'dup@test.com' });

    const dup = await call(register, '/api/auth/register', { method: 'POST', body: { email: 'dup@test.com', password: 'secret123' } });
    expect(dup.status).toBe(409);

    const invalid = await call(register, '/api/auth/register', { method: 'POST', body: { email: 'nope', password: 'secret123' } });
    expect(invalid.status).toBe(400);
    expect(invalid.json.error).toBe('Formato de email inválido');

    const short = await call(register, '/api/auth/register', { method: 'POST', body: { email: 'a@b.com', password: '123' } });
    expect(short.status).toBe(400);

    const malformed = await call(register, '/api/auth/register', { method: 'POST', body: '{not json' });
    expect(malformed.status).toBe(400);
  });
});

describe('POST /api/auth/login', () => {
  test('login correcto', async () => {
    const { user } = await createTestUser({ email: 'login@test.com', password: 'secret123' });
    const { status, json } = await call(login, '/api/auth/login', { method: 'POST', body: { email: 'LOGIN@test.com', password: 'secret123' } });

    expect(status).toBe(200);
    expect(json.user.id).toBe(user.id);
    expect(verifyToken(json.token).userId).toBe(user.id);
  });

  test('credenciales incorrectas devuelven 401 sin revelar si existe el usuario', async () => {
    await createTestUser({ email: 'login@test.com', password: 'secret123' });
    const wrong = await call(login, '/api/auth/login', { method: 'POST', body: { email: 'login@test.com', password: 'bad' } });
    const missing = await call(login, '/api/auth/login', { method: 'POST', body: { email: 'other@test.com', password: 'bad' } });

    expect(wrong.status).toBe(401);
    expect(missing.status).toBe(401);
    expect(wrong.json.error).toBe(missing.json.error);
  });

  test('migra hashes SHA-256 antiguos a scrypt tras un login correcto', async () => {
    const legacyHash = createHash('sha256').update('secret123').digest('hex');
    await db.insert(users).values({ id: 'user_legacy', email: 'legacy@test.com', password: legacyHash, createdAt: new Date() });

    const first = await call(login, '/api/auth/login', { method: 'POST', body: { email: 'legacy@test.com', password: 'secret123' } });
    expect(first.status).toBe(200);

    const rows = await query('SELECT password FROM users WHERE id = ?', ['user_legacy']);
    expect(isLegacyHash(rows[0].password)).toBe(false);
    expect(rows[0].password).toMatch(/^scrypt\$/);

    const second = await call(login, '/api/auth/login', { method: 'POST', body: { email: 'legacy@test.com', password: 'secret123' } });
    expect(second.status).toBe(200);
  });

  test('faltan campos', async () => {
    const { status } = await call(login, '/api/auth/login', { method: 'POST', body: { email: 'a@b.com' } });
    expect(status).toBe(400);
  });
});

describe('/api/auth/verify', () => {
  test('GET con cabecera y POST con cuerpo', async () => {
    const { user, token, authHeaders } = await createTestUser();

    const viaHeader = await call(verifyGet, '/api/auth/verify', { headers: authHeaders });
    expect(viaHeader.status).toBe(200);
    expect(viaHeader.json.user.id).toBe(user.id);
    expect(viaHeader.json.valid).toBe(true);

    const viaBody = await call(verifyPost, '/api/auth/verify', { method: 'POST', body: { token } });
    expect(viaBody.status).toBe(200);
  });

  test('GET alinea la cookie de sesión con el token cuando falta o es distinta', async () => {
    const { token, authHeaders } = await createTestUser();
    const verify = (cookie) => verifyGet(new NextRequest('http://localhost:3000/api/auth/verify', {
      headers: { ...authHeaders, ...(cookie ? { cookie } : {}) },
    }));

    const withoutCookie = await verify();
    expect(withoutCookie.status).toBe(200);
    const setCookie = withoutCookie.headers.get('set-cookie');
    expect(setCookie).toContain(`auth_token=${token}`);
    expect(setCookie).toMatch(/HttpOnly/i);

    // La cookie no vive más que el token (7 días recién emitido).
    const maxAge = Number(/Max-Age=(\d+)/i.exec(setCookie)[1]);
    expect(maxAge).toBeGreaterThan(604800 - 60);
    expect(maxAge).toBeLessThanOrEqual(604800);

    const staleCookie = await verify('auth_token=otro-token');
    expect(staleCookie.headers.get('set-cookie')).toContain(`auth_token=${token}`);

    const inSync = await verify(`auth_token=${token}`);
    expect(inSync.status).toBe(200);
    expect(inSync.headers.get('set-cookie')).toBeNull();
  });

  test('un token rechazado o enviado en el cuerpo nunca toca la cookie', async () => {
    const { token } = await createTestUser();

    const rejected = await verifyGet(new NextRequest('http://localhost:3000/api/auth/verify', {
      headers: { Authorization: 'Bearer nope', cookie: `auth_token=${token}` },
    }));
    expect(rejected.status).toBe(401);
    expect(rejected.headers.get('set-cookie')).toBeNull();

    const viaBody = await verifyPost(makeRequest('/api/auth/verify', { method: 'POST', body: { token } }));
    expect(viaBody.status).toBe(200);
    expect(viaBody.headers.get('set-cookie')).toBeNull();
  });

  test('token ausente, inválido o de usuario borrado', async () => {
    expect((await call(verifyGet, '/api/auth/verify')).status).toBe(401);
    expect((await call(verifyGet, '/api/auth/verify', { headers: { Authorization: 'Bearer nope' } })).status).toBe(401);
    expect((await call(verifyPost, '/api/auth/verify', { method: 'POST', body: {} })).status).toBe(401);

    const { user, authHeaders } = await createTestUser();
    await query('DELETE FROM users WHERE id = ?', [user.id]);
    expect((await call(verifyGet, '/api/auth/verify', { headers: authHeaders })).status).toBe(404);
  });
});

describe('acceso a la simulación (SIMULATION_OWNER_EMAIL)', () => {
  test('solo la cuenta de la simulación recibe `simulationAccess`', async () => {
    const owner = await createTestUser({ email: 'owner@test.com', password: 'secret123' });
    const other = await createTestUser({ email: 'other@test.com' });

    const ownerVerify = await call(verifyGet, '/api/auth/verify', { headers: owner.authHeaders });
    expect(ownerVerify.json.user.simulationAccess).toBe(true);

    const ownerLogin = await call(login, '/api/auth/login', { method: 'POST', body: { email: 'owner@test.com', password: 'secret123' } });
    expect(ownerLogin.json.user.simulationAccess).toBe(true);

    // Al resto no se le envía ni el campo
    const otherVerify = await call(verifyGet, '/api/auth/verify', { headers: other.authHeaders });
    expect(otherVerify.status).toBe(200);
    expect('simulationAccess' in otherVerify.json.user).toBe(false);
  });

  test('requireSimulationOwner: 401 sin sesión, 404 a otra cuenta y paso a la de la simulación', async () => {
    const owner = await createTestUser({ email: 'owner@test.com' });
    const other = await createTestUser({ email: 'other@test.com' });
    const request = (headers) => makeRequest('/api/simulation', { headers });

    const anonymous = await requireSimulationOwner(request());
    expect(anonymous.error.status).toBe(401);

    const forbidden = await requireSimulationOwner(request(other.authHeaders));
    expect(forbidden.userId).toBeUndefined();
    expect(forbidden.error.status).toBe(404);

    const allowed = await requireSimulationOwner(request(owner.authHeaders));
    expect(allowed.error).toBeUndefined();
    expect(allowed.userId).toBe(owner.user.id);
  });

  test('un token de la cuenta de la simulación deja de valer al cerrar sesión', async () => {
    const owner = await createTestUser({ email: 'owner@test.com' });
    await logout(makeRequest('/api/auth/logout', { method: 'POST', headers: owner.authHeaders }));

    const revoked = await requireSimulationOwner(makeRequest('/api/simulation', { headers: owner.authHeaders }));
    expect(revoked.error.status).toBe(401);
  });

  test('el email del token no basta: cuenta el de la base de datos', async () => {
    const other = await createTestUser({ email: 'other@test.com' });
    const forged = generateToken({ userId: other.user.id, email: 'owner@test.com' });

    const result = await requireSimulationOwner(makeRequest('/api/simulation', { headers: { Authorization: `Bearer ${forged}` } }));
    expect(result.error.status).toBe(404);
  });
});

describe('POST /api/auth/change-password', () => {
  test('cambia la contraseña y permite el login con la nueva', async () => {
    const { authHeaders } = await createTestUser({ email: 'pw@test.com', password: 'secret123' });

    const { status, json } = await call(changePassword, '/api/auth/change-password', {
      method: 'POST',
      headers: authHeaders,
      body: { currentPassword: 'secret123', newPassword: 'newpass456', confirmPassword: 'newpass456' },
    });
    expect(status).toBe(200);
    expect(json.success).toBe(true);

    expect((await call(login, '/api/auth/login', { method: 'POST', body: { email: 'pw@test.com', password: 'newpass456' } })).status).toBe(200);
    expect((await call(login, '/api/auth/login', { method: 'POST', body: { email: 'pw@test.com', password: 'secret123' } })).status).toBe(401);
  });

  test('contraseña actual incorrecta y validaciones', async () => {
    const { authHeaders } = await createTestUser({ password: 'secret123' });

    const wrong = await call(changePassword, '/api/auth/change-password', {
      method: 'POST',
      headers: authHeaders,
      body: { currentPassword: 'bad', newPassword: 'newpass456', confirmPassword: 'newpass456' },
    });
    expect(wrong.status).toBe(401);

    const mismatch = await call(changePassword, '/api/auth/change-password', {
      method: 'POST',
      headers: authHeaders,
      body: { currentPassword: 'secret123', newPassword: 'newpass456', confirmPassword: 'other' },
    });
    expect(mismatch.status).toBe(400);

    expect((await call(changePassword, '/api/auth/change-password', { method: 'POST', body: {} })).status).toBe(401);
  });
});

describe('POST /api/auth/logout', () => {
  test('borra la cookie', async () => {
    const response = await logout();
    expect(response.status).toBe(200);
    expect(response.headers.get('set-cookie')).toMatch(/auth_token=;.*Max-Age=0/);
  });
});
