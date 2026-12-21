"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useRefresh } from "@/app/dashboard/layout";
import { usePrivacy } from "@/context/PrivacyContext";
import PriceFeedStatus from "./PriceFeedStatus";
import {
  GridIcon,
  ClipboardListIcon,
  BarChartIcon,
  UserIcon,
  RefreshIcon,
  WatchlistIcon,
  CurrencyIcon,
  CoinStackIcon,
  LeverageIcon,
  EyeIcon,
  EyeOffIcon,
} from "../icons";

const REFRESH_COOLDOWN_SECONDS = 30;
const REFRESH_COOLDOWN_STORAGE_KEY = "dashboard-refresh-cooldown-until";

/**
 * Secciones del panel. `short` es la etiqueta de la barra inferior del móvil; `primary`, las
 * cuatro que van en ella (el resto, en «Más").
 */
const SECTIONS = [
  { id: "overview", name: "Vista general", short: "General", href: "/dashboard", Icon: GridIcon, primary: true },
  { id: "transactions", name: "Transacciones", short: "Operaciones", href: "/dashboard/transactions", Icon: ClipboardListIcon, primary: true },
  { id: "divisas", name: "Divisas", href: "/dashboard/divisas", Icon: CurrencyIcon },
  { id: "staking", name: "Staking", href: "/dashboard/staking", Icon: CoinStackIcon },
  { id: "apalancar", name: "Apalancar", href: "/dashboard/apalancar", Icon: LeverageIcon },
  { id: "analytics", name: "Análisis", short: "Análisis", href: "/dashboard/analytics", Icon: BarChartIcon, primary: true },
  { id: "watchlist", name: "Watchlist", short: "Watchlist", href: "/dashboard/watchlist", Icon: WatchlistIcon, primary: true },
  { id: "profile", name: "Perfil", href: "/dashboard/profile", Icon: UserIcon },
];

const PRIMARY_SECTIONS = SECTIONS.filter((section) => section.primary);
const MORE_SECTIONS = SECTIONS.filter((section) => !section.primary);

/**
 * Cabecera del panel, en una sola fila: pestañas a la izquierda; a la derecha, la antigüedad de
 * los precios y las acciones (la principal de cada página, que pinta HeaderAction en el hueco
 * `actionSlotRef`, «Ocultar» y «Actualizar»). No hay título ni ruta: la pestaña activa ya dice
 * dónde estás, y cada página deja su acción principal en el hueco en lugar de tener cabecera propia.
 *
 * Por debajo de `lg` las ocho pestañas no caben: arriba quedan el nombre de la sección, la
 * antigüedad de los precios y las acciones como iconos, y abajo una barra fija con las cuatro
 * secciones más usadas y «Más» para el resto.
 *
 * Es una sola rejilla que se reordena por tamaño, para que el hueco de la acción principal y la
 * antigüedad de los precios existan una única vez.
 *
 * @param {{ actionSlotRef?: (node: HTMLElement|null) => void }} props
 */
export default function DashboardNav({ actionSlotRef }) {
  const pathname = usePathname();
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [cooldownRemaining, setCooldownRemaining] = useState(0);
  const { handleRefresh: invalidateCache, refreshVersion } = useRefresh();
  const { hidden: privacyOn, togglePrivacy } = usePrivacy();

  useEffect(() => {
    const syncCooldownState = () => {
      const storedCooldownUntil = Number(localStorage.getItem(REFRESH_COOLDOWN_STORAGE_KEY) || 0);
      const remainingSeconds = storedCooldownUntil
        ? Math.max(0, Math.ceil((storedCooldownUntil - Date.now()) / 1000))
        : 0;

      if (storedCooldownUntil && remainingSeconds === 0) {
        localStorage.removeItem(REFRESH_COOLDOWN_STORAGE_KEY);
      }
      setCooldownRemaining(remainingSeconds);
    };

    syncCooldownState();
    const intervalId = setInterval(syncCooldownState, 1000);
    return () => clearInterval(intervalId);
  }, []);

  const handleRefresh = async () => {
    if (isRefreshing || cooldownRemaining > 0) return;

    const cooldownEndsAt = Date.now() + REFRESH_COOLDOWN_SECONDS * 1000;
    localStorage.setItem(REFRESH_COOLDOWN_STORAGE_KEY, String(cooldownEndsAt));
    setCooldownRemaining(REFRESH_COOLDOWN_SECONDS);
    setIsRefreshing(true);
    try {
      const token = localStorage.getItem("auth_token");

      // Actualizar assets del usuario
      const response = await fetch("/api/assets/refresh-user", {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
      });

      if (response.ok) {
        // Vacía la caché y avisa a la página activa para que recargue sus datos
        invalidateCache();
      } else {
        console.error("Error al actualizar assets");
      }
    } catch (error) {
      console.error("Error:", error);
    } finally {
      setIsRefreshing(false);
    }
  };

  const activeSection = SECTIONS.find((section) => section.href === pathname) ?? SECTIONS[0];
  const isRefreshDisabled = isRefreshing || cooldownRemaining > 0;
  const refreshLabel = isRefreshing
    ? "Actualizando…"
    : cooldownRemaining > 0
      ? `Espera ${cooldownRemaining} s`
      : "Actualizar";

  return (
    <>
      <div className="mb-6 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 lg:grid-cols-[auto_minmax(0,1fr)_auto] lg:gap-x-4">
        {/* Móvil: nombre de la sección (la barra inferior dice el resto) */}
        <h1 className="col-start-1 row-start-1 min-w-0 truncate text-xl font-bold text-zinc-50 lg:hidden">
          {activeSection.name}
        </h1>

        {/* Escritorio: pestañas */}
        <nav aria-label="Secciones del panel" className="hidden lg:col-start-1 lg:row-start-1 lg:block">
          <ul className="flex items-center gap-1 rounded-full border border-zinc-800 bg-zinc-900/50 p-1">
            {SECTIONS.map((section) => {
              const isActive = section.href === pathname;
              return (
                <li key={section.id}>
                  <Link
                    href={section.href}
                    aria-current={isActive ? "page" : undefined}
                    className={`flex h-9 items-center whitespace-nowrap rounded-full border px-3.5 text-sm font-medium transition-colors xl:px-4 ${
                      isActive
                        ? "sky-selected"
                        : "border-transparent text-zinc-400 hover:bg-white/5 hover:text-zinc-100"
                    }`}
                  >
                    {section.name}
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>

        {/* Antigüedad de los precios (o aviso de respaldo): bajo el título en móvil, junto a las acciones en escritorio */}
        <PriceFeedStatus
          refreshVersion={refreshVersion}
          className="col-start-1 row-start-2 lg:hidden xl:col-start-2 xl:row-start-1 xl:flex xl:justify-self-end"
        />

        {/* Acciones */}
        <div className="col-start-2 row-span-2 row-start-1 flex shrink-0 items-center gap-2 lg:col-start-3 lg:row-span-1">
          {/* Acción principal de la página (la pinta HeaderAction). Por debajo de `lg` el hueco
              mide siempre lo mismo, haya botón o no (por debajo de `xl` es solo el icono). */}
          <div ref={actionSlotRef} className="flex h-[38px] w-[42px] items-center justify-end xl:w-auto" />
          <button
            type="button"
            onClick={togglePrivacy}
            aria-pressed={privacyOn}
            aria-label={privacyOn ? "Mostrar importes" : "Ocultar importes"}
            className={`btn-secondary flex items-center gap-2 px-2.5 2xl:px-4 ${privacyOn ? "sky-selected" : ""}`}
            title={privacyOn ? "Mostrar importes" : "Ocultar importes"}
          >
            {privacyOn ? <EyeOffIcon className="h-5 w-5" /> : <EyeIcon className="h-5 w-5" />}
            {/* Las dos etiquetas comparten celda: el botón mide lo mismo en los dos estados */}
            <span className="hidden 2xl:grid">
              <span className={`[grid-area:1/1] ${privacyOn ? "" : "invisible"}`}>Mostrar</span>
              <span className={`[grid-area:1/1] ${privacyOn ? "invisible" : ""}`}>Ocultar</span>
            </span>
          </button>
          <button
            type="button"
            onClick={handleRefresh}
            disabled={isRefreshDisabled}
            aria-label={refreshLabel}
            className="btn-secondary flex items-center gap-2 px-2.5 2xl:px-4"
            title={cooldownRemaining > 0 ? `Espera ${cooldownRemaining} s para volver a actualizar` : "Actualizar datos"}
          >
            <RefreshIcon className={`h-5 w-5 ${isRefreshing ? "animate-spin" : ""}`} />
            {/* Ancho de la etiqueta más larga reservado: la cuenta atrás no mueve los botones de al lado */}
            <span className="hidden tabular-nums 2xl:grid">
              <span className="invisible [grid-area:1/1]">Actualizando…</span>
              <span className="[grid-area:1/1]">{refreshLabel}</span>
            </span>
          </button>
        </div>
      </div>

      <MobileTabBar pathname={pathname} />
    </>
  );
}

/**
 * Barra inferior del móvil y la tableta: las cuatro secciones más usadas y «Más», que abre las
 * otras cuatro encima de la barra. La sección activa (o «Más», si está ahí) toma el color de la hora.
 */
function MobileTabBar({ pathname }) {
  const [isMoreOpen, setIsMoreOpen] = useState(false);
  const moreRef = useRef(null);
  const moreIsActive = MORE_SECTIONS.some((section) => section.href === pathname);

  // Cerrar «Más» al pulsar fuera o con Escape
  useEffect(() => {
    if (!isMoreOpen) return undefined;

    const onPointerDown = (event) => {
      if (moreRef.current && !moreRef.current.contains(event.target)) setIsMoreOpen(false);
    };
    const onKeyDown = (event) => {
      if (event.key === "Escape") setIsMoreOpen(false);
    };

    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [isMoreOpen]);

  const itemClass = (isActive) =>
    `flex h-14 flex-col items-center justify-center gap-1 text-[11px] font-medium transition-colors ${
      isActive ? "text-(--sky)" : "text-zinc-500 hover:text-zinc-200"
    }`;

  return (
    <nav
      aria-label="Secciones del panel"
      ref={moreRef}
      className="fixed inset-x-0 bottom-0 z-40 border-t border-zinc-800 bg-zinc-950/90 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl lg:hidden"
    >
      {isMoreOpen && (
        <ul className="absolute inset-x-3 bottom-full mb-2 grid grid-cols-2 gap-1 rounded-2xl border border-zinc-800 bg-zinc-950 p-2 shadow-[0_-12px_40px_rgba(0,0,0,0.6)]">
          {MORE_SECTIONS.map(({ id, name, href, Icon }) => {
            const isActive = href === pathname;
            return (
              <li key={id}>
                <Link
                  href={href}
                  onClick={() => setIsMoreOpen(false)}
                  aria-current={isActive ? "page" : undefined}
                  className={`flex h-12 items-center gap-3 rounded-xl border px-3 text-sm font-medium transition-colors ${
                    isActive ? "sky-selected" : "border-transparent text-zinc-300 hover:bg-white/5"
                  }`}
                >
                  <Icon className="h-5 w-5" />
                  {name}
                </Link>
              </li>
            );
          })}
        </ul>
      )}

      <ul className="mx-auto grid max-w-xl grid-cols-5">
        {PRIMARY_SECTIONS.map(({ id, short, href, Icon }) => {
          const isActive = href === pathname;
          return (
            <li key={id}>
              <Link href={href} aria-current={isActive ? "page" : undefined} className={itemClass(isActive)}>
                <Icon className="h-5 w-5" />
                {short}
              </Link>
            </li>
          );
        })}
        <li>
          <button
            type="button"
            onClick={() => setIsMoreOpen((open) => !open)}
            aria-expanded={isMoreOpen}
            aria-haspopup="true"
            className={`w-full ${itemClass(moreIsActive || isMoreOpen)}`}
          >
            <MoreGlyph />
            Más
          </button>
        </li>
      </ul>
    </nav>
  );
}

function MoreGlyph() {
  return (
    <svg viewBox="0 0 20 20" fill="currentColor" className="h-5 w-5" aria-hidden="true">
      <circle cx="4.5" cy="10" r="1.6" />
      <circle cx="10" cy="10" r="1.6" />
      <circle cx="15.5" cy="10" r="1.6" />
    </svg>
  );
}
