'use client';

import { useEffect, useId, useState } from 'react';
import { useAuth } from '@/context/AuthContext';
import { useNowMinute } from '@/lib/hooks/useNow';
import { useBackdropClose } from '@/lib/hooks/useBackdropClose';
import BrandMark from './BrandMark';
import DialRings from './home/DialRings';
import { DEFAULT_SKY, localHour, skyColor } from './home/dialGeometry';
import { EyeIcon, EyeOffIcon } from './icons';
import { MIN_PASSWORD_LENGTH } from '@/lib/validation/auth';

const MODES = ['login', 'register'];

const COPY = {
  login: {
    label: 'Acceso',
    title: (
      <>
        Hola de <span className="text-(--sky)">nuevo.</span>
      </>
    ),
    text: 'Entra y sigue donde lo dejaste: tu cartera, con los precios al día.',
    submit: 'Entrar',
    busy: 'Entrando…',
    question: '¿Aún no tienes cuenta?',
    action: 'Créala',
  },
  register: {
    label: 'Cuenta nueva',
    title: (
      <>
        Empieza tu <span className="text-(--sky)">registro.</span>
      </>
    ),
    text: 'Apuntas tus operaciones y la app hace las cuentas, sin conectar ningún bróker.',
    submit: 'Crear cuenta',
    busy: 'Creando cuenta…',
    question: '¿Ya tienes cuenta?',
    action: 'Entra',
  },
};

const LABEL = 'font-mono text-[11px] uppercase tracking-[0.18em] text-zinc-500';
const FIELD_LABEL = 'font-mono text-[10.5px] uppercase tracking-[0.16em] text-zinc-400';
const INPUT =
  'h-12 w-full rounded-xl border border-zinc-800 bg-zinc-900/60 px-4 text-[15px] text-zinc-100 outline-none transition-[border-color,box-shadow] duration-200 placeholder:text-zinc-600 hover:border-zinc-700 focus:border-[color-mix(in_oklab,var(--sky)_55%,transparent)] focus:ring-4 focus:ring-[color-mix(in_oklab,var(--sky)_12%,transparent)] disabled:opacity-60';

/**
 * Acceso a la app (iniciar sesión o crear cuenta). Se monta solo mientras está abierto, así que
 * cada apertura empieza con el formulario vacío.
 */
export default function AuthModal() {
  const { isAuthModalOpen, closeAuthModal } = useAuth();
  return isAuthModalOpen ? <AuthDialog onClose={closeAuthModal} /> : null;
}

/**
 * Mismo lenguaje que la página de inicio: titulares serif, etiquetas en mono y el acento
 * `--sky`, el color del cielo a la hora real (el mismo que la barra de navegación).
 *
 * Los textos que cambian con el modo ocupan la misma celda de grid (el inactivo, invisible):
 * cambiar de modo o enviar no mueve nada. Lo único que cambia de alto es el campo "Nombre",
 * que se despliega; por eso el diálogo se ancla por arriba y crece hacia abajo.
 */
function AuthDialog({ onClose }) {
  const { authenticate } = useAuth();
  const now = useNowMinute();
  const [mode, setMode] = useState('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const ids = { title: useId(), name: useId(), email: useId(), password: useId() };

  const isLogin = mode === 'login';
  const close = () => {
    if (!loading) onClose();
  };
  const backdropProps = useBackdropClose(close);

  // Escape cierra (salvo mientras se envía)
  useEffect(() => {
    if (loading) return undefined;
    const onKeyDown = (event) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [loading, onClose]);

  const handleSubmit = async (event) => {
    event.preventDefault();
    setError('');
    setLoading(true);

    try {
      await authenticate(mode, isLogin ? { email, password } : { email, password, name });

      // Entrar al dashboard con una carga completa del documento, no con el router cliente.
      // El router guarda ~5 min la respuesta de cada ruta, incluida la redirección a "/" que
      // devuelve el proxy cuando aún no hay cookie de sesión (y router.refresh() no la borra):
      // una navegación SPA la reutilizaría y devolvería al inicio justo después de iniciar sesión.
      // El diálogo sigue abierto (y bloqueado) hasta que el navegador cambia de página.
      window.location.replace('/dashboard');
    } catch (err) {
      setError(err.message || 'Error inesperado. Por favor, intenta de nuevo.');
      setLoading(false);
    }
  };

  const switchMode = () => {
    setMode(isLogin ? 'register' : 'login');
    setError('');
  };

  return (
    <div
      className="sky-tint fixed inset-0 z-50 animate-fade-in overflow-y-auto bg-zinc-950/80 backdrop-blur-md"
      style={{ '--sky': now === null ? DEFAULT_SKY : skyColor(localHour(now)) }}
    >
      <div
        className="flex min-h-full items-start justify-center px-4 py-10 sm:pt-[max(2.5rem,calc(50svh-18rem))]"
        {...backdropProps}
      >
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby={ids.title}
          className="relative w-full max-w-md animate-rise overflow-hidden rounded-[1.75rem] border border-zinc-800 bg-zinc-950 shadow-[0_40px_120px_rgba(0,0,0,0.7)] md:grid md:max-w-[52rem] md:grid-cols-[minmax(0,0.9fr)_minmax(0,1fr)]"
        >
          <button
            type="button"
            onClick={close}
            disabled={loading}
            aria-label="Cerrar"
            className="absolute right-4 top-4 z-10 flex h-9 w-9 items-center justify-center rounded-full border border-zinc-800 bg-zinc-950/60 text-zinc-400 outline-none transition-colors hover:border-zinc-600 hover:text-zinc-100 focus-visible:ring-1 focus-visible:ring-zinc-400 disabled:opacity-40"
          >
            <CloseGlyph />
          </button>

          {/* Escaparate (solo en pantallas anchas): el eco del reloj de la página de inicio.
              Anclado por arriba: al desplegarse "Nombre" el panel se alarga sin mover su texto. */}
          <aside className="relative isolate hidden flex-col overflow-hidden border-r border-zinc-800/80 bg-zinc-900/30 p-9 md:flex">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -right-28 top-16 -z-10 h-96 w-96 rounded-full bg-[radial-gradient(closest-side,color-mix(in_oklab,var(--sky)_14%,transparent),transparent)]"
            />
            <DialRings className="pointer-events-none absolute -right-40 top-6 -z-10 h-108 w-108" />

            <Brand />

            <div className="mt-68">
              <p className={LABEL}>Tu cartera, un solo sitio</p>
              <p className="mt-5 font-display text-[2.15rem] leading-[1.06] tracking-[-0.02em] text-zinc-50">
                <span className="block">Cada mercado tiene</span>
                <span className="block text-(--sky)">su&nbsp;hora.</span>
              </p>
              <p className="mt-5 max-w-xs text-sm leading-relaxed text-zinc-500">
                Acciones, cripto, divisas, staking y CFD en un único registro, medidos con las mismas
                reglas.
              </p>
            </div>
          </aside>

          {/* Formulario */}
          <div className="px-6 pb-7 pt-6 sm:px-10 sm:pb-9 sm:pt-9">
            <Brand className="md:hidden" />

            <Stack active={mode} className="mt-10 md:mt-0">
              {(key) => <p className={LABEL}>{COPY[key].label}</p>}
            </Stack>

            <h2 id={ids.title} className="mt-4 grid font-display text-[2.4rem] leading-[1.04] tracking-[-0.02em] text-zinc-50">
              {MODES.map((key) => (
                <span key={key} className={stackItem(key === mode)}>
                  {COPY[key].title}
                </span>
              ))}
            </h2>

            <Stack active={mode} className="mt-3">
              {(key) => <p className="text-[15px] leading-relaxed text-zinc-400">{COPY[key].text}</p>}
            </Stack>

            <form onSubmit={handleSubmit} className="mt-8">
              {/* "Nombre" se despliega al crear cuenta. El margen negativo y el relleno dejan sitio
                  al anillo de foco, que el overflow-hidden del pliegue recortaría. */}
              <div
                className={`grid transition-[grid-template-rows,opacity] duration-300 ease-out ${
                  isLogin ? 'grid-rows-[0fr] opacity-0' : 'grid-rows-[1fr] opacity-100'
                }`}
                inert={isLogin}
              >
                <div className="-mx-1 -mt-1 min-h-0 overflow-hidden px-1 pt-1">
                  <div className="pb-5">
                    <div className="flex items-baseline justify-between">
                      <label htmlFor={ids.name} className={FIELD_LABEL}>
                        Nombre
                      </label>
                      <span className="text-xs text-zinc-600">Opcional</span>
                    </div>
                    <input
                      id={ids.name}
                      type="text"
                      value={name}
                      onChange={(event) => setName(event.target.value)}
                      className={`${INPUT} mt-2`}
                      placeholder="Cómo quieres que te saludemos"
                      autoComplete="given-name"
                      disabled={loading}
                    />
                  </div>
                </div>
              </div>

              <div className="space-y-5">
                <div>
                  <label htmlFor={ids.email} className={FIELD_LABEL}>
                    Email
                  </label>
                  <input
                    id={ids.email}
                    type="email"
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    className={`${INPUT} mt-2`}
                    placeholder="tu@email.com"
                    autoComplete="email"
                    autoFocus
                    required
                    disabled={loading}
                  />
                </div>

                <div>
                  <div className="flex items-baseline justify-between">
                    <label htmlFor={ids.password} className={FIELD_LABEL}>
                      Contraseña
                    </label>
                    <span className={`text-xs text-zinc-600 ${isLogin ? 'invisible' : ''}`}>Mínimo {MIN_PASSWORD_LENGTH} caracteres</span>
                  </div>
                  <div className="relative mt-2">
                    <input
                      id={ids.password}
                      type={showPassword ? 'text' : 'password'}
                      value={password}
                      onChange={(event) => setPassword(event.target.value)}
                      className={`${INPUT} pr-12`}
                      placeholder="••••••••"
                      autoComplete={isLogin ? 'current-password' : 'new-password'}
                      required
                      minLength={isLogin ? undefined : MIN_PASSWORD_LENGTH}
                      disabled={loading}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((shown) => !shown)}
                      aria-label={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                      aria-pressed={showPassword}
                      className="absolute inset-y-0 right-0 flex w-12 items-center justify-center rounded-r-xl text-zinc-500 outline-none transition-colors hover:text-zinc-200 focus-visible:text-zinc-100"
                      disabled={loading}
                    >
                      {showPassword ? <EyeOffIcon className="h-[18px] w-[18px]" /> : <EyeIcon className="h-[18px] w-[18px]" />}
                    </button>
                  </div>
                </div>
              </div>

              {error && (
                <p
                  role="alert"
                  className="mt-5 rounded-xl border border-rose-500/25 bg-rose-500/10 px-4 py-3 text-sm leading-relaxed text-rose-200"
                >
                  {error}
                </p>
              )}

              {/* Texto centrado en todo el ancho y la flecha clavada al borde: cambiar el texto
                  (modo, enviando) no mueve nada */}
              <button
                type="submit"
                disabled={loading}
                className="relative mt-7 flex h-12 w-full items-center justify-center rounded-full bg-(--sky) px-12 text-[15px] font-semibold text-zinc-950 transition-[filter,transform] duration-200 hover:brightness-110 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-zinc-100 active:scale-[0.98] disabled:cursor-wait disabled:brightness-90"
              >
                {loading ? COPY[mode].busy : COPY[mode].submit}
                <span className="absolute right-5 top-1/2 -translate-y-1/2">{loading ? <Spinner /> : <Arrow />}</span>
              </button>
            </form>

            <div className="mt-8 border-t border-zinc-800/80 pt-5">
              <button
                type="button"
                onClick={switchMode}
                disabled={loading}
                className="group grid text-left text-sm text-zinc-500 outline-none disabled:opacity-50"
              >
                {MODES.map((key) => (
                  <span key={key} className={stackItem(key === mode)}>
                    {COPY[key].question}{' '}
                    <span className="text-zinc-200 underline decoration-zinc-700 underline-offset-[5px] transition-colors group-hover:decoration-zinc-400 group-focus-visible:decoration-zinc-300">
                      {COPY[key].action}
                    </span>
                  </span>
                ))}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

/** Clase de un elemento apilado en la misma celda de grid que sus alternativas */
function stackItem(isActive) {
  return `[grid-area:1/1] transition-[opacity,visibility] duration-300 ${isActive ? 'visible opacity-100' : 'invisible opacity-0'}`;
}

/** Variantes de un texto por modo, en la misma celda: el bloque mide siempre lo que la más alta */
function Stack({ active, className = '', children }) {
  return (
    <div className={`grid ${className}`}>
      {MODES.map((key) => (
        <div key={key} className={stackItem(key === active)}>
          {children(key)}
        </div>
      ))}
    </div>
  );
}

function Brand({ className = '' }) {
  return (
    <div className={`flex items-center gap-2.5 ${className}`}>
      <BrandMark className="h-8 w-8" />
      <span className="font-display text-[1.4rem] leading-none tracking-[-0.015em] text-zinc-50">TrackStocks</span>
    </div>
  );
}

function CloseGlyph() {
  return (
    <svg viewBox="0 0 16 16" fill="none" className="h-3.5 w-3.5" aria-hidden="true">
      <path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}

function Arrow() {
  return (
    <svg viewBox="0 0 16 16" fill="none" className="h-4 w-4" aria-hidden="true">
      <path d="M3 8h10m0 0L9 4m4 4l-4 4" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function Spinner() {
  return (
    <svg viewBox="0 0 16 16" fill="none" className="h-4 w-4 animate-spin" aria-hidden="true">
      <circle cx="8" cy="8" r="6" stroke="currentColor" strokeOpacity="0.25" strokeWidth="1.75" />
      <path d="M14 8a6 6 0 0 0-6-6" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
    </svg>
  );
}
