import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PRIVACY_HTML_ATTR, PRIVACY_INIT_SCRIPT, PRIVACY_STORAGE_KEY } from '@/lib/privacyMode';

/** Ejecuta el script inline con un localStorage y un <html> simulados. */
function runInitScript(stored, { throws = false } = {}) {
  const attributes = {};
  const localStorage = {
    getItem(key) {
      if (throws) throw new Error('SecurityError');
      return stored[key] ?? null;
    },
  };
  const document = {
    documentElement: {
      setAttribute(name, value) {
        attributes[name] = value;
      },
    },
  };

  new Function('localStorage', 'document', PRIVACY_INIT_SCRIPT)(localStorage, document);
  return attributes;
}

describe('modo privacidad: script previo al primer pintado', () => {
  test('las constantes son cadenas y el script las lleva incrustadas', () => {
    expect(typeof PRIVACY_STORAGE_KEY).toBe('string');
    expect(typeof PRIVACY_HTML_ATTR).toBe('string');
    expect(PRIVACY_INIT_SCRIPT).toContain(JSON.stringify(PRIVACY_STORAGE_KEY));
    expect(PRIVACY_INIT_SCRIPT).toContain(JSON.stringify(PRIVACY_HTML_ATTR));
  });

  test('marca <html> cuando el modo estaba activo', () => {
    expect(runInitScript({ [PRIVACY_STORAGE_KEY]: 'on' })).toEqual({ [PRIVACY_HTML_ATTR]: 'on' });
  });

  test('no toca nada si estaba desactivado o nunca se usó', () => {
    expect(runInitScript({ [PRIVACY_STORAGE_KEY]: 'off' })).toEqual({});
    expect(runInitScript({})).toEqual({});
  });

  test('no lanza si localStorage no es accesible', () => {
    expect(runInitScript({}, { throws: true })).toEqual({});
  });

  test('el módulo de constantes no es un módulo de cliente', () => {
    // app/layout.js (servidor) interpola estas constantes: desde un módulo 'use client'
    // llegarían como referencias de cliente y el script generado sería JavaScript inválido.
    const source = readFileSync(join(process.cwd(), 'lib', 'privacyMode.js'), 'utf8');
    expect(source).not.toMatch(/^\s*['"]use client['"]/m);
  });
});
