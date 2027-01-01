'use client';

import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useAuth } from '@/context/AuthContext';
import { useNowMinute } from '@/lib/hooks/useNow';
import { DEFAULT_SKY, localHour, skyColor } from '@/components/home/dialGeometry';
import BrandMark from './BrandMark';
import DashboardLink from './DashboardLink';
import MarketStrip from './markets/MarketStrip';

// Sin `display`: lo pone cada uso (`inline-flex`, o `hidden sm:inline-flex`). Con un `inline-flex` aquí,
// `hidden` no ocultaría nada: en el CSS generado va antes y pierde.
// `whitespace-nowrap`: el bloque de la derecha puede encoger (reparte el hueco con la marca), pero
// nunca por debajo de lo que ocupan sus botones en una línea.
const PILL_SHAPE =
  'h-9 shrink-0 items-center gap-2 whitespace-nowrap rounded-full border px-4 text-sm font-medium outline-none transition-colors focus-visible:ring-1 focus-visible:ring-zinc-400';
const PILL = `${PILL_SHAPE} border-zinc-700/80 text-zinc-100 hover:border-zinc-500 hover:bg-white/5`;
const MENU_ITEM =
  'block w-full px-4 py-2.5 text-left text-sm text-zinc-200 outline-none transition-colors hover:bg-white/5 focus-visible:bg-white/5';

function subscribeToScroll(callback) {
  window.addEventListener('scroll', callback, { passive: true });
  return () => window.removeEventListener('scroll', callback);
}

/**
 * Barra de navegación de toda la app: marca, estado de los mercados y acceso.
 *
 * Los acentos (arco de la marca, puntos de mercado abierto) toman `--sky`, el color del cielo a
 * la hora real. Los mercados que se muestran son los que el usuario eligió en su perfil; sin
 * sesión, todos.
 */
export default function Navbar() {
  const { user, isAuthenticated, isHydrated, logout, openAuthModal } = useAuth();
  const pathname = usePathname();
  const now = useNowMinute();
  const isScrolled = useSyncExternalStore(
    subscribeToScroll,
    () => window.scrollY > 8,
    () => false
  );
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const menuRef = useRef(null);

  const inDashboard = pathname?.startsWith('/dashboard') ?? false;
  const inSimulation = pathname === '/simulacion';
  // La simulación usa el mismo ancho que el panel, para que la barra no se mueva al pasar de uno a otra
  const isWide = inDashboard || inSimulation;
  // Solo en la cuenta de la simulación (el servidor manda `simulationAccess`)
  const hasSimulation = user?.simulationAccess === true;

  // Cerrar el menú al pulsar fuera o con Escape
  useEffect(() => {
    if (!isMenuOpen) return undefined;

    const onPointerDown = (event) => {
      if (menuRef.current && !menuRef.current.contains(event.target)) setIsMenuOpen(false);
    };
    const onKeyDown = (event) => {
      if (event.key === 'Escape') setIsMenuOpen(false);
    };

    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [isMenuOpen]);

  const closeMenu = () => setIsMenuOpen(false);
  const initial = (user?.name || user?.email || '').trim().charAt(0);

  // El enlace contextual: desde el dashboard se vuelve al inicio; desde fuera, se entra
  const contextLink = inDashboard ? (
    <Link href="/" className={`${PILL} hidden sm:inline-flex`}>
      Inicio
    </Link>
  ) : (
    <DashboardLink className={`${PILL} hidden sm:inline-flex`}>
      Dashboard
      <Arrow />
    </DashboardLink>
  );

  return (
    <nav
      aria-label="Principal"
      className={`sky-tint sticky top-0 z-50 border-b transition-[background-color,border-color,box-shadow] duration-300 ${
        isScrolled
          ? 'border-zinc-800/80 bg-zinc-950/85 shadow-[0_12px_30px_rgba(0,0,0,0.35)] backdrop-blur-xl'
          : 'border-zinc-900 bg-zinc-950/70 backdrop-blur-md'
      }`}
      style={{ '--sky': now === null ? DEFAULT_SKY : skyColor(localHour(now)) }}
    >
      <div
        className={`mx-auto flex h-16 items-center gap-2 sm:gap-5 ${
          isWide ? 'max-w-480 px-4 sm:px-6 lg:px-8' : 'max-w-400 px-6 sm:px-8 lg:px-10'
        }`}
      >
        {/* De md en adelante la marca y el acceso ocupan el mismo ancho (`flex-1` los dos): así los
            mercados quedan en el centro de la pantalla y no en el centro del hueco que sobra entre
            ambos, que se desplaza según lo que ocupen los botones de la derecha */}
        <div className="flex shrink-0 md:flex-1">
          <Link
            href="/"
            aria-label="TrackStocks, ir al inicio"
            className="group flex shrink-0 items-center gap-2.5 rounded-lg outline-none focus-visible:ring-1 focus-visible:ring-zinc-400"
          >
            <BrandMark className="h-8 w-8 transition-transform duration-700 ease-out group-hover:rotate-45" />
            {/* En los móviles más estrechos (< 360 px) el nombre encoge para dejar sitio al resto */}
            <span className="font-display text-[1.25rem] leading-none tracking-[-0.015em] text-zinc-50 min-[360px]:text-[1.4rem]">
              TrackStocks
            </span>
          </Link>
        </div>

        {isHydrated ? (
          <MarketStrip marketIds={user?.navbarMarkets ?? null} now={now} canCustomize={isAuthenticated} />
        ) : (
          <div className="flex-1" />
        )}

        {/* Hasta saber si hay sesión no se pinta el acceso: evita ver "Entrar" un instante */}
        <div
          className={`flex shrink-0 items-center gap-2 transition-opacity duration-300 md:flex-1 md:justify-end ${
            isHydrated ? 'opacity-100' : 'opacity-0'
          }`}
        >
          {isAuthenticated ? (
            <>
              {contextLink}

              {/* Siempre en el mismo sitio, también dentro de la simulación: ahí va marcada */}
              {hasSimulation && (
                <DashboardLink
                  href="/simulacion"
                  aria-current={inSimulation ? 'page' : undefined}
                  className={`${inSimulation ? `${PILL_SHAPE} sky-selected` : PILL} hidden md:inline-flex`}
                >
                  Simulación IA
                </DashboardLink>
              )}

              <div className="relative" ref={menuRef}>
                <button
                  type="button"
                  aria-label="Menú de usuario"
                  aria-expanded={isMenuOpen}
                  aria-haspopup="menu"
                  onClick={() => setIsMenuOpen((open) => !open)}
                  className={`flex h-9 w-9 items-center justify-center rounded-full border bg-zinc-900 font-mono text-[13px] uppercase text-zinc-100 outline-none transition-colors hover:border-zinc-500 focus-visible:ring-1 focus-visible:ring-zinc-400 ${
                    isMenuOpen ? 'border-zinc-500' : 'border-zinc-700'
                  }`}
                >
                  {initial || <UserGlyph />}
                </button>

                {isMenuOpen && (
                  <div
                    role="menu"
                    className="absolute right-0 top-full z-50 mt-3 w-64 overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-950 shadow-[0_24px_60px_rgba(0,0,0,0.6)]"
                  >
                    <div className="border-b border-zinc-800/80 px-4 py-3.5">
                      <p className="truncate text-sm font-medium text-zinc-100">{user?.name || 'Usuario'}</p>
                      <p className="mt-0.5 truncate text-xs text-zinc-500">{user?.email}</p>
                    </div>

                    <div className="py-1.5">
                      {/* En móvil el enlace contextual vive aquí */}
                      {inDashboard ? (
                        <Link href="/" role="menuitem" onClick={closeMenu} className={`${MENU_ITEM} sm:hidden`}>
                          Inicio
                        </Link>
                      ) : (
                        <DashboardLink role="menuitem" onClick={closeMenu} className={`${MENU_ITEM} sm:hidden`}>
                          Dashboard
                        </DashboardLink>
                      )}
                      <DashboardLink
                        href="/dashboard/profile"
                        role="menuitem"
                        onClick={closeMenu}
                        className={MENU_ITEM}
                      >
                        Perfil
                      </DashboardLink>
                      <DashboardLink
                        href="/dashboard/profile#mercados"
                        role="menuitem"
                        onClick={closeMenu}
                        className={MENU_ITEM}
                      >
                        Mercados de la barra
                      </DashboardLink>
                      {/* Sin sitio en la barra (pantallas estrechas), el enlace a la simulación vive aquí */}
                      {hasSimulation && (
                        <DashboardLink href="/simulacion" role="menuitem" onClick={closeMenu} className={`${MENU_ITEM} md:hidden`}>
                          Simulación IA
                        </DashboardLink>
                      )}
                    </div>

                    <div className="border-t border-zinc-800/80 py-1.5">
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          closeMenu();
                          logout();
                        }}
                        className={`${MENU_ITEM} text-rose-300`}
                      >
                        Cerrar sesión
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </>
          ) : (
            <button type="button" onClick={openAuthModal} className={`${PILL} inline-flex`}>
              Entrar
            </button>
          )}
        </div>
      </div>
    </nav>
  );
}

function Arrow() {
  return (
    <svg viewBox="0 0 16 16" fill="none" className="h-3.5 w-3.5 text-zinc-400" aria-hidden="true">
      <path d="M3 8h10m0 0L9 4m4 4l-4 4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** Silueta para cuentas sin nombre ni email legible */
function UserGlyph() {
  return (
    <svg viewBox="0 0 20 20" fill="none" className="h-4 w-4" aria-hidden="true">
      <circle cx="10" cy="7" r="3.25" stroke="currentColor" strokeWidth="1.5" />
      <path d="M3.75 17a6.25 6.25 0 0 1 12.5 0" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}
