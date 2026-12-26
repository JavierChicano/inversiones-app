import { fail, ok } from './common.js';

export const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
// Mínimo para contraseñas NUEVAS (registro y cambio). El login no lo aplica: quien ya tenga una
// más corta debe poder seguir entrando para cambiarla.
export const MIN_PASSWORD_LENGTH = 8;
export const MAX_PASSWORD_LENGTH = 128;
export const MAX_NAME_LENGTH = 100;
// Longitud máxima de una dirección de correo según el estándar (RFC 5321)
export const MAX_EMAIL_LENGTH = 254;
// Tope de lo que se acepta como contraseña al iniciar sesión, más holgado que el de las nuevas
export const MAX_LOGIN_PASSWORD_LENGTH = 1024;

export function normalizeEmail(value) {
  return typeof value === 'string' ? value.trim().toLowerCase() : '';
}

export function validateRegistration(body = {}) {
  const email = normalizeEmail(body.email);
  const password = typeof body.password === 'string' ? body.password : '';
  const name = typeof body.name === 'string' ? body.name.trim().slice(0, MAX_NAME_LENGTH) : '';

  if (!email || !password) {
    return fail('Email y contraseña son requeridos');
  }

  if (email.length > MAX_EMAIL_LENGTH || !EMAIL_REGEX.test(email)) {
    return fail('Formato de email inválido');
  }

  if (password.length < MIN_PASSWORD_LENGTH) {
    return fail(`La contraseña debe tener al menos ${MIN_PASSWORD_LENGTH} caracteres`);
  }

  if (password.length > MAX_PASSWORD_LENGTH) {
    return fail(`La contraseña no puede superar ${MAX_PASSWORD_LENGTH} caracteres`);
  }

  return ok({ email, password, name: name || null });
}

export function validateLogin(body = {}) {
  const email = normalizeEmail(body.email);
  const password = typeof body.password === 'string' ? body.password : '';

  if (!email || !password) {
    return fail('Email y contraseña son requeridos');
  }

  // El email forma parte de la clave del contador de intentos y la contraseña pasa por scrypt:
  // sin estos topes, cualquiera sin sesión podría guardar claves enormes en la base de datos o
  // hacer trabajar al servidor con textos de megas. Ningún usuario real queda fuera, así que se
  // responde igual que ante una contraseña equivocada.
  if (email.length > MAX_EMAIL_LENGTH || !EMAIL_REGEX.test(email) || password.length > MAX_LOGIN_PASSWORD_LENGTH) {
    return fail('Credenciales inválidas', 401);
  }

  return ok({ email, password });
}

export function validatePasswordChange(body = {}) {
  const currentPassword = typeof body.currentPassword === 'string' ? body.currentPassword : '';
  const newPassword = typeof body.newPassword === 'string' ? body.newPassword : '';
  const confirmPassword = typeof body.confirmPassword === 'string' ? body.confirmPassword : '';

  if (!currentPassword || !newPassword || !confirmPassword) {
    return fail('Todos los campos son obligatorios');
  }

  if (newPassword.length < MIN_PASSWORD_LENGTH) {
    return fail(`La nueva contraseña debe tener al menos ${MIN_PASSWORD_LENGTH} caracteres`);
  }

  if (newPassword.length > MAX_PASSWORD_LENGTH) {
    return fail(`La contraseña no puede superar ${MAX_PASSWORD_LENGTH} caracteres`);
  }

  if (newPassword !== confirmPassword) {
    return fail('La confirmación no coincide con la nueva contraseña');
  }

  if (currentPassword === newPassword) {
    return fail('La nueva contraseña no puede ser igual a la actual');
  }

  return ok({ currentPassword, newPassword });
}
