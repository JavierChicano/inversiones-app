"use client";

import { useEffect, useState } from "react";
import { useNowMinute } from "@/lib/hooks/useNow";

/** El cron refresca cada 5 minutos; consultando cada minuto la antigüedad nunca se queda atrás */
const POLL_INTERVAL_MS = 60 * 1000;

/** "las 14:05" si el fallo empezó hoy; "el 13 dic a las 22:40" si viene de otro día */
function formatSince(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";

  const time = date.toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" });
  if (date.toDateString() === new Date().toDateString()) return `las ${time}`;

  return `el ${date.toLocaleDateString("es-ES", { day: "numeric", month: "short" })} a las ${time}`;
}

/** "Precios de hace 2 min", "… de hace 3 h", "… del 13 dic" */
function formatAge(iso, now) {
  const time = new Date(iso).getTime();
  if (!Number.isFinite(time) || now === null) return "";

  const minutes = Math.max(0, Math.floor((now - time) / 60_000));
  if (minutes < 1) return "Precios de hace un momento";
  if (minutes < 60) return `Precios de hace ${minutes} min`;
  if (minutes < 24 * 60) return `Precios de hace ${Math.floor(minutes / 60)} h`;
  return `Precios del ${new Date(time).toLocaleDateString("es-ES", { day: "numeric", month: "short" })}`;
}

/**
 * Antigüedad de los precios, junto a «Actualizar» en la cabecera del panel: la hora del último
 * refresco correcto del proveedor principal (Alpaca), contada en minutos. Si el proveedor lleva
 * varias ejecuciones seguidas fallando, en su lugar avisa en rojo de que los precios salen del
 * sistema de respaldo, con el motivo y desde cuándo.
 *
 * Consulta /api/system/status al montar, cada minuto (con la pestaña a la vista) y tras pulsar «Actualizar» (`refreshVersion`).
 * Ocupa siempre una línea de alto fijo y se recorta: aparecer, cambiar o desaparecer no mueve nada.
 */
export default function PriceFeedStatus({ refreshVersion = 0, className = "" }) {
  const [feed, setFeed] = useState(null);
  const now = useNowMinute();

  useEffect(() => {
    let cancelled = false;

    const load = async () => {
      try {
        const token = localStorage.getItem("auth_token");
        if (!token) return;

        const response = await fetch("/api/system/status", {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!response.ok) return;

        const data = await response.json();
        if (!cancelled) setFeed(data.priceFeed ?? null);
      } catch {
        // Sin conexión: se vuelve a intentar en la siguiente consulta
      }
    };

    load();
    // Con la pestaña en segundo plano no se consulta
    const intervalId = setInterval(() => {
      if (!document.hidden) load();
    }, POLL_INTERVAL_MS);

    return () => {
      cancelled = true;
      clearInterval(intervalId);
    };
  }, [refreshVersion]);

  const base = `flex h-4 min-w-0 items-center gap-2 whitespace-nowrap text-xs leading-4 ${className}`;

  if (feed?.usingFallback) {
    const since = feed.since ? formatSince(feed.since) : "";
    const detail = [`${feed.provider} no responde${since ? ` desde ${since}` : ""}`, feed.reason]
      .filter(Boolean)
      .join(" · ");

    return (
      <p role="status" title={detail} className={`${base} text-red-400`}>
        <span className="h-2 w-2 shrink-0 rounded-full bg-red-500" aria-hidden="true" />
        <span className="shrink-0 font-semibold">Usando el sistema de respaldo</span>
        <span className="hidden min-w-0 truncate text-red-400/80 xl:inline">{detail}</span>
      </p>
    );
  }

  const age = feed?.lastSuccessAt ? formatAge(feed.lastSuccessAt, now) : "";

  return (
    <p
      className={`${base} text-zinc-500`}
      title={feed?.lastSuccessAt ? `Último refresco: ${new Date(feed.lastSuccessAt).toLocaleString("es-ES")}` : undefined}
    >
      {age && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-(--sky)" aria-hidden="true" />}
      <span className="min-w-0 truncate">{age || "\u00A0"}</span>
    </p>
  );
}
