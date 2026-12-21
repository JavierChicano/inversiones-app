import { db } from '../db/index.ts';
import { users } from '../db/schema.js';
import { eq } from 'drizzle-orm';
import { randomUUID } from 'crypto';
import { hashPassword, isLegacyHash, verifyPassword } from '../auth/password.js';

function generateUserId() {
  return `user_${randomUUID()}`;
}

// Hash de relleno para que comprobar un email inexistente cueste lo mismo que uno real
// (si no, el tiempo de respuesta del login delata qué emails están registrados).
let dummyPasswordHash = null;
function getDummyPasswordHash() {
  dummyPasswordHash ??= hashPassword(randomUUID());
  return dummyPasswordHash;
}

function isUniqueViolation(error) {
  const text = `${error?.code || ''} ${error?.message || ''} ${error?.cause?.message || ''}`;
  return /UNIQUE|SQLITE_CONSTRAINT/i.test(text);
}

function withoutPassword(user) {
  if (!user) return null;
  const { password: _password, ...rest } = user;
  return rest;
}

/**
 * Buscar usuario por email
 * @param {string} email - Email del usuario
 * @returns {Promise<Object|null>} Usuario encontrado o null
 */
export async function findUserByEmail(email) {
  const result = await db.select().from(users).where(eq(users.email, email)).limit(1);
  return result.length > 0 ? result[0] : null;
}

/**
 * Buscar usuario por ID
 * @param {string} userId - ID del usuario
 * @returns {Promise<Object|null>} Usuario encontrado o null
 */
export async function findUserById(userId) {
  const result = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  return result.length > 0 ? result[0] : null;
}

/**
 * Crear nuevo usuario
 * @param {Object} userData - Datos del usuario
 * @param {string} userData.email - Email del usuario
 * @param {string} userData.password - Contraseña sin hashear
 * @param {string} [userData.name] - Nombre del usuario (opcional)
 * @returns {Promise<Object>} Usuario creado (sin contraseña)
 */
export async function createUser({ email, password, name }) {
  const existingUser = await findUserByEmail(email);
  if (existingUser) {
    throw new Error('El usuario ya existe');
  }

  const newUser = {
    id: generateUserId(),
    email,
    password: hashPassword(password),
    name: name || null,
    // Moneda principal del panel (ver Perfil); la columna tiene DEFAULT 'USD' por herencia
    currencyPreference: 'EUR',
    createdAt: new Date(),
  };

  try {
    await db.insert(users).values(newUser);
  } catch (error) {
    // Dos registros simultáneos del mismo email: el segundo choca con el índice único
    if (isUniqueViolation(error)) throw new Error('El usuario ya existe');
    throw error;
  }

  return withoutPassword(newUser);
}

/**
 * Validar credenciales de usuario. Si el hash almacenado es del formato antiguo,
 * se migra a scrypt de forma transparente tras un login correcto.
 * @param {string} email - Email del usuario
 * @param {string} password - Contraseña sin hashear
 * @returns {Promise<Object|null>} Usuario sin contraseña si es válido, null si no
 */
export async function validateUserCredentials(email, password) {
  const user = await findUserByEmail(email);

  if (!user) {
    verifyPassword(password, getDummyPasswordHash());
    return null;
  }

  if (!verifyPassword(password, user.password)) {
    return null;
  }

  if (isLegacyHash(user.password)) {
    try {
      await db.update(users).set({ password: hashPassword(password) }).where(eq(users.id, user.id));
    } catch (error) {
      console.error('No se pudo migrar el hash de contraseña:', error);
    }
  }

  return withoutPassword(user);
}

/**
 * Actualizar información del usuario
 * @param {string} userId - ID del usuario
 * @param {Object} updates - Campos a actualizar
 * @returns {Promise<Object>} Usuario actualizado
 */
export async function updateUser(userId, updates) {
  const safeUpdates = { ...updates };
  if (safeUpdates.password) {
    safeUpdates.password = hashPassword(safeUpdates.password);
  }

  await db.update(users).set(safeUpdates).where(eq(users.id, userId));

  return withoutPassword(await findUserById(userId));
}

/**
 * Guardar las preferencias de visualización del usuario. Solo se tocan las que vienen.
 * @param {string} userId - ID del usuario
 * @param {{ navbarMarkets?: string[]|null, currencyPreference?: 'EUR'|'USD' }} preferences - ya validadas;
 *   `navbarMarkets: null` vuelve al valor por defecto (todos los mercados)
 * @returns {Promise<Object|null>} Usuario actualizado (sin contraseña) o null si no existe
 */
export async function setUserPreferences(userId, { navbarMarkets, currencyPreference } = {}) {
  const changes = {};
  if (navbarMarkets !== undefined) {
    changes.navbarMarkets = navbarMarkets === null ? null : JSON.stringify(navbarMarkets);
  }
  if (currencyPreference !== undefined) changes.currencyPreference = currencyPreference;

  if (Object.keys(changes).length > 0) {
    await db.update(users).set(changes).where(eq(users.id, userId));
  }

  return withoutPassword(await findUserById(userId));
}

/**
 * Verificar contraseña actual del usuario
 * @param {string} userId - ID del usuario
 * @param {string} password - Contraseña en texto plano
 * @returns {Promise<boolean>} true si coincide
 */
export async function verifyUserPassword(userId, password) {
  const user = await findUserById(userId);
  if (!user) return false;

  return verifyPassword(password, user.password);
}

/**
 * Cambiar contraseña del usuario. Los tokens emitidos antes de `changedAt` dejan de ser válidos.
 * @param {string} userId - ID del usuario
 * @param {string} newPassword - Nueva contraseña en texto plano
 * @param {Date} [changedAt] - Instante del cambio
 * @returns {Promise<void>}
 */
export async function changeUserPassword(userId, newPassword, changedAt = new Date()) {
  await db
    .update(users)
    .set({ password: hashPassword(newPassword), passwordChangedAt: changedAt })
    .where(eq(users.id, userId));
}

/**
 * IDs de todos los usuarios (para los cron jobs)
 * @returns {Promise<string[]>}
 */
export async function findAllUserIds() {
  const rows = await db.select({ id: users.id }).from(users);
  return rows.map((row) => row.id);
}
