"use client";

import { useEffect, useState } from "react";

const POLL_INTERVAL_MS = 5 * 60 * 1000;

/** "las 14:05" si el fallo empezó hoy; "el 13 dic a las 22:40" si viene de otro día */
function formatSince(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";

  const time = date.toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" });
  if (date.toDateString() === new Date().toDateString()) return `las ${time}`;

  return `el ${date.toLocaleDateString("es-ES", { day: "numeric", month: "short" })} a las ${time}`;
}

/**
 * Aviso de que los precios salen del sistema de respaldo porque el proveedor principal lleva
 * varias ejecuciones seguidas fallando. Consulta /api/system/status al montar, cada 5 minutos y
 * tras pulsar "Actualizar" (`refreshVersion`).
 *
 * Va en posición absoluta, colgado bajo la cabecera en el hueco que la separa de las pestañas:
 * aparece y desaparece sin mover nada del panel.
 */
export default function PriceFeedAlert({ refreshVersion = 0 }) {
  const [feed, setFeed] = useState(null);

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
    const intervalId = setInterval(load, POLL_INTERVAL_MS);

    return () => {
      cancelled = true;
      clearInterval(intervalId);
    };
  }, [refreshVersion]);

  if (!feed?.usingFallback) return null;

  const since = feed.since ? formatSince(feed.since) : "";
  const detail = [
    `${feed.provider} no responde${since ? ` desde ${since}` : ""}`,
    feed.reason,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <p
      role="status"
      title={detail}
      className="absolute right-0 top-full mt-1 flex max-w-full items-center gap-2 text-xs leading-4 text-red-400"
    >
      <span className="h-2 w-2 shrink-0 rounded-full bg-red-500" aria-hidden="true" />
      <span className="shrink-0 font-semibold">Usando el sistema de respaldo</span>
      <span className="hidden min-w-0 truncate text-red-400/80 sm:inline">{detail}</span>
    </p>
  );
}
