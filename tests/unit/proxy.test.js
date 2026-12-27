import { describe, expect, test } from 'bun:test';
import { NextRequest } from 'next/server';
import { config, proxy } from '@/proxy';
import { generateToken } from '@/lib/auth/jwt';
import { buildContentSecurityPolicy } from '@/lib/security/csp';

function request(path, cookie) {
  return new NextRequest(`http://localhost:3000${path}`, cookie ? { headers: { cookie } } : undefined);
}

function dashboardRequest(cookie) {
  return request('/dashboard/transactions', cookie);
}

describe('proxy (protección de /dashboard)', () => {
  test('se ejecuta en las páginas, no en la API ni en los estáticos', () => {
    expect(config.matcher).toEqual(['/((?!api|_next/static|_next/image|favicon.ico).*)']);

    const matches = (path) => new RegExp(`^${config.matcher[0]}$`).test(path);
    expect(['/', '/dashboard', '/dashboard/transactions', '/no-existe'].every(matches)).toBe(true);
    expect(['/api/transactions', '/_next/static/chunks/a.js', '/_next/image', '/favicon.ico'].some(matches)).toBe(false);
  });

  test('sin cookie redirige al inicio', () => {
    for (const path of ['/dashboard', '/dashboard/transactions', '/simulacion', '/simulacion/rondas']) {
      const response = proxy(request(path));
      expect(response.status).toBe(307);
      expect(response.headers.get('location')).toBe('http://localhost:3000/');
    }
  });

  test('con token inválido redirige y borra la cookie', () => {
    const response = proxy(dashboardRequest('auth_token=not-a-token'));
    expect(response.status).toBe(307);
    expect(response.headers.get('set-cookie')).toMatch(/auth_token=;.*Max-Age=0/);
  });

  test('con token expirado redirige', () => {
    const expired = generateToken({ userId: 'u1' }, '-1s');
    expect(proxy(dashboardRequest(`auth_token=${expired}`)).status).toBe(307);
  });

  test('con token válido deja pasar sin tocar la cookie', () => {
    const token = generateToken({ userId: 'u1' });
    const response = proxy(dashboardRequest(`auth_token=${token}`));
    expect(response.status).toBe(200);
    expect(response.headers.get('x-middleware-next')).toBe('1');
    expect(response.headers.get('set-cookie')).toBeNull();
  });

  test('las páginas públicas no piden sesión', () => {
    // '/simulacion-x' no es la sección privada: solo cuentan '/simulacion' y lo que cuelga de ella
    for (const path of ['/', '/simulacion-x', '/dashboardx']) {
      const response = proxy(request(path));
      expect(response.status).toBe(200);
      expect(response.headers.get('x-middleware-next')).toBe('1');
    }
  });

  test('la simulación exige sesión como el panel (que sea de una sola cuenta lo decide su página)', () => {
    expect(proxy(request('/simulacion', 'auth_token=not-a-token')).status).toBe(307);

    const token = generateToken({ userId: 'u1' });
    expect(proxy(request('/simulacion', `auth_token=${token}`)).headers.get('x-middleware-next')).toBe('1');
  });
});

describe('proxy (Content-Security-Policy)', () => {
  const nonceOf = (response) => /'nonce-([^']+)'/.exec(response.headers.get('content-security-policy'))?.[1];

  test('cada respuesta lleva la política con un nonce distinto', () => {
    const token = generateToken({ userId: 'u1' });
    const home = proxy(request('/'));
    const dashboard = proxy(dashboardRequest(`auth_token=${token}`));

    expect(nonceOf(home)).toBeTruthy();
    expect(nonceOf(dashboard)).toBeTruthy();
    expect(nonceOf(home)).not.toBe(nonceOf(dashboard));
  });

  test('el nonce llega también a la petición, que es de donde lo lee Next.js al renderizar', () => {
    const response = proxy(request('/'));
    const nonce = nonceOf(response);

    // NextResponse.next({ request: { headers } }) reenvía las cabeceras con este prefijo
    expect(response.headers.get('x-middleware-request-x-nonce')).toBe(nonce);
    expect(response.headers.get('x-middleware-request-content-security-policy')).toContain(`'nonce-${nonce}'`);
  });

  test('en producción no se permiten scripts en línea ni eval, ni conexiones a otros orígenes', () => {
    const policy = buildContentSecurityPolicy('abc', { isDev: false });
    const directive = (name) => policy.split('; ').find((part) => part.startsWith(`${name} `));

    expect(directive('script-src')).toBe("script-src 'self' 'nonce-abc' 'strict-dynamic'");
    expect(directive('connect-src')).toBe("connect-src 'self'");
    expect(directive('default-src')).toBe("default-src 'self'");
    expect(policy).toContain("object-src 'none'");
    expect(policy).toContain("base-uri 'self'");
    expect(policy).toContain("form-action 'self'");
    expect(policy).toContain("frame-ancestors 'none'");
    expect(policy).toContain('upgrade-insecure-requests');
  });

  test('en desarrollo se añade lo que necesitan React y la recarga en caliente', () => {
    const policy = buildContentSecurityPolicy('abc', { isDev: true });
    expect(policy).toContain("'unsafe-eval'");
    expect(policy).toContain('ws:');
    expect(policy).not.toContain('upgrade-insecure-requests');
  });
});
