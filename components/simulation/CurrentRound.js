'use client';

import { useEffect, useRef, useState } from 'react';
import { IMPORT_SPREAD_WARNING_HOURS, MAX_CHOSEN_MODEL_LENGTH } from '@/lib/simulation/rules';
import { formatSignedPercent, formatUsd } from '@/lib/utils/formatters';
import BetList from './BetList';
import { CARD, formatFees, formatMoment, formatPoints, formatShortMoment, formatWeekRange, formatWeekday, modelLabel, toneClass } from './simulationText';

/** Punto de color + nombre del participante */
export function ModelName({ model, className = '' }) {
  return (
    <span className={`flex min-w-0 items-center gap-2 font-semibold text-zinc-100 ${className}`.trim()}>
      <span aria-hidden="true" className="h-2.5 w-2.5 shrink-0 rounded-[3px]" style={{ backgroundColor: model.color }} />
      <span className="truncate">{model.name}</span>
    </span>
  );
}

/** Botón que copia un texto y lo confirma un par de segundos, sin cambiar de ancho */
export function CopyButton({ text, label, className = 'btn-secondary min-w-34 px-3 py-1.5 text-xs' }) {
  const [state, setState] = useState('idle');
  const timer = useRef(null);

  useEffect(() => () => clearTimeout(timer.current), []);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setState('copied');
    } catch {
      setState('failed');
    }
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setState('idle'), 2000);
  };

  return (
    <button type="button" onClick={copy} className={className}>
      {state === 'copied' ? 'Copiado' : state === 'failed' ? 'No se pudo copiar' : label}
    </button>
  );
}

/**
 * Copiar el prompt, pegar la respuesta e importarla. «Modelo y modo» es lo que se eligió al
 * preguntar: el modelo solo declara lo que cree ser. Se rellena con lo de la última vez.
 */
function ImportForm({ model, prompt, lastChosen, onImport, onShowPrompt }) {
  const [text, setText] = useState('');
  const [chosen, setChosen] = useState(lastChosen ?? '');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState(null);

  const submit = async (event) => {
    event.preventDefault();
    setBusy(true);
    setProblem(null);
    const result = await onImport(model.key, text, chosen);
    // Si va bien, la tarjeta pasa a enseñar las apuestas y este formulario se desmonta
    if (!result.ok) {
      setProblem(result);
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="space-y-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <CopyButton text={prompt} label="Copiar prompt" />
        <button type="button" onClick={() => onShowPrompt(model.key)} className="text-xs text-zinc-400 underline underline-offset-2 hover:text-zinc-200">
          Ver prompt
        </button>
      </div>

      <label className="block">
        <span className="sr-only">Respuesta de {model.name}</span>
        <textarea
          value={text}
          onChange={(event) => setText(event.target.value)}
          rows={6}
          spellCheck={false}
          placeholder={`Pega aquí la respuesta de ${model.name}`}
          className="block w-full resize-y rounded-lg border border-zinc-700 bg-zinc-800 px-3 py-2 font-mono text-xs text-zinc-100 placeholder:font-sans placeholder:text-sm placeholder:text-zinc-500 focus:border-zinc-500 focus:outline-none"
        />
      </label>

      <label className="block">
        <span className="mb-1 block text-xs text-zinc-500">Modelo y modo que has elegido (opcional)</span>
        <input
          type="text"
          value={chosen}
          onChange={(event) => setChosen(event.target.value)}
          maxLength={MAX_CHOSEN_MODEL_LENGTH}
          placeholder="El que marcaste en el chat y su nivel de razonamiento"
          className="block w-full rounded-lg border border-zinc-700 bg-zinc-800 px-3 py-1.5 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-zinc-500 focus:outline-none"
        />
      </label>

      <button type="submit" disabled={busy || text.trim() === ''} className="btn-primary w-full">
        {busy ? 'Importando…' : 'Importar respuesta'}
      </button>

      {problem && (
        <div role="alert" className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-200">
          <p className="font-medium">{problem.error}</p>
          {problem.errors.length > 0 && (
            <ul className="mt-1 list-disc space-y-0.5 pl-4 text-[13px]">
              {problem.errors.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          )}
        </div>
      )}
    </form>
  );
}

/**
 * Lo que costó operar y lo que hicieron las órdenes en la semana, en puntos sobre el capital con el
 * que empezó. Solo con resultado: antes de la apertura no hay nada que sumar.
 */
function WeekCosts({ entry }) {
  const rotation = entry.rotationPct >= 0.005 ? ` De ellas, ${formatFees(entry.rotationPct)} por vender, al empezar la semana, lo que no repitió de la anterior.` : '';
  const hasDividends = Math.abs(entry.dividendPct ?? 0) >= 0.005;

  return (
    <p className="mt-3 flex flex-wrap gap-x-4 gap-y-1 border-t border-zinc-800/60 pt-2.5 text-xs tabular-nums text-zinc-500">
      <span title={`Comisiones de compra y de venta de la semana, en puntos sobre su capital.${rotation}`}>
        Comisiones <span className="text-zinc-300">{formatFees(entry.feesPct)}</span>
      </span>
      {entry.ordersPct === null ? (
        <span title="No ha fijado ningún precio de entrada, stop ni objetivo">Sin órdenes</span>
      ) : (
        <span title="Lo que sus precios de entrada, stops y objetivos han sumado o restado frente a jugar estas mismas apuestas sin ninguna orden">
          Órdenes <span className={toneClass(entry.ordersPct)}>{formatPoints(entry.ordersPct)}</span>
        </span>
      )}
      {hasDividends && (
        <span title="Dividendos cobrados por sus largos y pagados por sus cortos; ya van en el resultado">
          Dividendos <span className={toneClass(entry.dividendPct)}>{formatPoints(entry.dividendPct)}</span>
        </span>
      )}
    </p>
  );
}

/**
 * Lo que el modelo se deja escrito para la semana siguiente: su razonamiento, y lo único que
 * conserva de una conversación a otra. Debajo, plegada, la nota con la que llegó a esta semana,
 * para ver si hace lo que se dijo.
 */
function ModelNotes({ model, notes, previous }) {
  const [showPrevious, setShowPrevious] = useState(false);
  if (!notes && !previous) return null;

  return (
    <div className="mt-3 rounded-lg border border-l-2 border-zinc-800 bg-zinc-950/40 px-3 py-2.5" style={{ borderLeftColor: model.color }}>
      <div className="flex items-baseline gap-3">
        <p className="text-[11px] font-medium uppercase tracking-[0.08em] text-zinc-500">Notas para la semana siguiente</p>
        {previous && (
          <button
            type="button"
            onClick={() => setShowPrevious((shown) => !shown)}
            aria-expanded={showPrevious}
            className="ml-auto shrink-0 text-xs text-zinc-400 underline underline-offset-2 hover:text-zinc-200"
          >
            {showPrevious ? 'Ocultar la anterior' : 'Ver la anterior'}
          </button>
        )}
      </div>
      <p className={`mt-1 text-sm ${notes ? 'text-zinc-300' : 'text-zinc-500'}`}>{notes ?? 'Esta semana no dejó ninguna.'}</p>
      {showPrevious && (
        <p className="mt-2 border-t border-zinc-800/60 pt-2 text-sm text-zinc-400">
          <span className="block text-[11px] font-medium uppercase tracking-[0.08em] text-zinc-500">Llegó con esta, del {formatWeekRange(previous.firstSession, previous.lastSession)}</span>
          {previous.notes}
        </p>
      )}
    </div>
  );
}

function ModelCard({ model, entry, isOpen, settled, prompt, referencePrices, lastChosen, previousNotes, onImport, onRemove, onShowPrompt }) {
  const hasCapital = entry?.capitalBefore !== undefined;

  return (
    // min-w-0: sin él, una línea larga sin partir (la versión del modelo) ensancha la tarjeta en móvil
    <article className={`${CARD} min-w-0 p-4`}>
      <header className="mb-3 flex min-h-7 items-center gap-3">
        <ModelName model={model} />
        {entry ? (
          entry.netPct !== null ? (
            <span className={`ml-auto shrink-0 font-semibold tabular-nums ${toneClass(entry.netPct)}`}>{formatSignedPercent(entry.netPct)}</span>
          ) : (
            isOpen && (
              <button type="button" onClick={() => onRemove(entry, model)} className="ml-auto shrink-0 text-xs text-zinc-400 underline underline-offset-2 hover:text-zinc-200">
                Quitar
              </button>
            )
          )
        ) : (
          <span className="ml-auto shrink-0 text-xs text-zinc-500">{isOpen ? 'Pendiente' : 'No jugó'}</span>
        )}
      </header>

      {entry ? (
        <>
          <div className="mb-3 space-y-0.5 text-xs text-zinc-500">
            {/* Lo que se eligió al preguntar va primero; lo que el modelo dice de sí mismo, debajo */}
            {entry.chosenModel && (
              <p className="truncate text-zinc-300" title={`Lo que elegiste: ${entry.chosenModel}`}>
                {entry.chosenModel}
              </p>
            )}
            <p className="truncate" title={modelLabel(entry)}>
              {entry.chosenModel ? `Se declara ${modelLabel(entry)}` : modelLabel(entry)}
            </p>
            <p className="truncate tabular-nums">
              {entry.importedAt && `Importada ${formatShortMoment(entry.importedAt)}`}
              {hasCapital &&
                (settled && Number.isFinite(entry.capitalAfter)
                  ? ` · ${formatUsd(entry.capitalBefore)} → ${formatUsd(entry.capitalAfter)}`
                  : ` · ${formatUsd(entry.capitalBefore)} en juego`)}
            </p>
          </div>
          <BetList entry={entry} referencePrices={referencePrices} settled={settled} />
          {entry.netPct !== null && Number.isFinite(entry.feesPct) && <WeekCosts entry={entry} />}
          <ModelNotes model={model} notes={entry.notes} previous={previousNotes} />
        </>
      ) : isOpen ? (
        <ImportForm model={model} prompt={prompt} lastChosen={lastChosen} onImport={onImport} onShowPrompt={onShowPrompt} />
      ) : (
        <p className="text-sm text-zinc-500">No se importó su respuesta antes de la apertura.</p>
      )}
    </article>
  );
}

const ARROW = 'rounded-lg border border-zinc-800 p-1.5 text-zinc-300 outline-none transition-colors hover:border-zinc-600 hover:text-zinc-100 focus-visible:ring-1 focus-visible:ring-zinc-500 disabled:pointer-events-none disabled:opacity-35';

function Arrow({ flipped = false }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 16 16" className={`h-4 w-4 ${flipped ? 'rotate-180' : ''}`} fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
      <path d="M10 4L6 8l4 4" />
    </svg>
  );
}

/** Elegir la semana que se mira: flechas para ir a la anterior o la siguiente y una lista con todas */
function WeekPicker({ weeks, viewed, onSelect }) {
  const index = weeks.findIndex((week) => week.weekStart === viewed.weekStart);

  return (
    <div className="flex items-center gap-1.5">
      <button type="button" disabled={index <= 0} onClick={() => onSelect(weeks[index - 1].weekStart)} aria-label="Semana anterior" className={ARROW}>
        <Arrow />
      </button>
      <label>
        <span className="sr-only">Semana que se muestra</span>
        <select
          value={viewed.weekStart}
          onChange={(event) => onSelect(event.target.value)}
          className="min-w-56 rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-1.5 text-base font-semibold text-zinc-100 outline-none hover:border-zinc-600 focus-visible:ring-1 focus-visible:ring-zinc-500"
        >
          {[...weeks].reverse().map((week) => (
            <option key={week.weekStart} value={week.weekStart}>
              Semana {week.number} · {formatWeekRange(week.firstSession, week.lastSession)}
              {week.isCurrent ? ' (actual)' : ''}
            </option>
          ))}
        </select>
      </label>
      <button type="button" disabled={index >= weeks.length - 1} onClick={() => onSelect(weeks[index + 1].weekStart)} aria-label="Semana siguiente" className={ARROW}>
        <Arrow flipped />
      </button>
    </div>
  );
}

const STATUS_CHIP = { running: 'En curso', closing: 'Pendiente de liquidar', settled: 'Liquidada' };

/**
 * La semana que se está mirando. Por defecto, la actual: abierta (copiar el prompt y pegar cada
 * respuesta) o en curso (cómo va cada apuesta). Con el selector se vuelve a cualquier semana ya
 * jugada, que se enseña igual, con sus tesis y con cómo quedó cada apuesta.
 * @param {{ state: object, selected: string|null, onSelect: (weekStart: string|null) => void,
 *   onImport: (model: string, text: string, chosenModel: string) => Promise<{ ok: boolean, error?: string, errors?: string[] }>,
 *   onRemove: (entry: object, model: object) => void }} props - `selected`: lunes de la semana
 *   que se mira; null = la actual
 */
export default function CurrentRound({ state, selected, onSelect, onImport, onRemove }) {
  const { phase, models, rounds, prompts } = state;
  const [shownPrompt, setShownPrompt] = useState(null);

  // Todas las semanas jugadas y la actual, que puede no tener aún ninguna respuesta
  const weeks = rounds.map((round) => ({ ...round, isCurrent: round.weekStart === phase.weekStart }));
  if (!weeks.some((week) => week.isCurrent)) {
    weeks.push({ weekStart: phase.weekStart, firstSession: phase.firstSession, lastSession: phase.lastSession, number: rounds.length + 1, status: phase.type, isCurrent: true });
  }
  const viewed = weeks.find((week) => week.weekStart === selected) ?? weeks.find((week) => week.isCurrent);
  const round = rounds.find((item) => item.weekStart === viewed.weekStart) ?? null;
  const isOpen = viewed.isCurrent && phase.type === 'open';
  const settled = round?.status === 'settled';
  const shownModel = isOpen ? (models.find((model) => model.key === shownPrompt) ?? null) : null;
  const imported = round ? round.entries.length : 0;

  // No todos deciden con la misma información si entre la primera respuesta y la última pasan horas
  const importTimes = (round?.entries ?? []).map((entry) => Date.parse(entry.importedAt)).filter(Number.isFinite);
  const importSpreadHours = importTimes.length > 1 ? (Math.max(...importTimes) - Math.min(...importTimes)) / 3_600_000 : 0;

  // De semanas anteriores a la que se mira: la última nota de cada modelo y el modelo que se eligió
  const earlier = rounds.filter((item) => item.weekStart < viewed.weekStart).reverse();
  const lastOf = (modelKey, pick) => {
    for (const item of earlier) {
      const entry = item.entries.find((candidate) => candidate.model === modelKey);
      if (entry && pick(entry)) return { round: item, entry };
    }
    return null;
  };
  const previousNotes = (modelKey) => {
    const found = lastOf(modelKey, (entry) => entry.notes);
    return found ? { notes: found.entry.notes, firstSession: found.round.firstSession, lastSession: found.round.lastSession } : null;
  };

  return (
    // scroll-mt: al llegar aquí desde el historial, la barra fija no tapa el selector
    <section id="semana" aria-label={viewed.isCurrent ? 'Semana actual' : 'Semana pasada'} className="scroll-mt-24">
      <header className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-2">
        {weeks.length > 1 ? (
          <>
            <h2 className="sr-only">Semana del {formatWeekRange(viewed.firstSession, viewed.lastSession)}</h2>
            <WeekPicker weeks={weeks} viewed={viewed} onSelect={onSelect} />
          </>
        ) : (
          <h2 className="text-lg font-semibold text-zinc-100">Semana del {formatWeekRange(viewed.firstSession, viewed.lastSession)}</h2>
        )}
        <span className="sky-selected rounded-full border px-2.5 py-0.5 text-xs font-medium">
          {isOpen ? `Abierta · ${imported} de ${models.length} respuestas` : (STATUS_CHIP[round?.status ?? viewed.status] ?? 'En curso')}
        </span>
        {!viewed.isCurrent && (
          <button type="button" onClick={() => onSelect(null)} className="text-xs text-zinc-400 underline underline-offset-2 hover:text-zinc-200">
            Volver a la semana actual
          </button>
        )}
        {(round?.benchmark || round?.owner) && (
          <span className="flex gap-x-4 text-sm text-zinc-400 sm:ml-auto">
            {round.benchmark && (
              <span>
                {state.benchmark.name} <span className={`font-semibold tabular-nums ${toneClass(round.benchmark.pct)}`}>{formatSignedPercent(round.benchmark.pct)}</span>
              </span>
            )}
            {round.owner && (
              <span>
                {state.owner.name} <span className={`font-semibold tabular-nums ${toneClass(round.owner.pct)}`}>{formatSignedPercent(round.owner.pct)}</span>
              </span>
            )}
          </span>
        )}
        <p className="w-full text-sm text-zinc-400">
          {isOpen
            ? `Se entra en la apertura del ${formatWeekday(phase.firstSession)} y se sale en el cierre del ${formatWeekday(phase.lastSession)}; lo que un modelo repita de la semana anterior sigue abierto. Puedes importar hasta el ${formatMoment(phase.lockAt)}; después no se toca nada.`
            : settled
              ? `Semana liquidada con el cierre del ${formatWeekday(viewed.lastSession)}. Así quedó cada apuesta; pulsa una para ver su tesis.`
              : viewed.isCurrent
                ? `Se liquida con el cierre del ${formatMoment(phase.closeAt)}. Los resultados de ahora son provisionales, con unos 15 minutos de retraso y como si se vendiera todo ya.`
                : 'La semana ya ha cerrado, pero faltan sus precios definitivos: los resultados aún son provisionales.'}
        </p>
        {importSpreadHours > IMPORT_SPREAD_WARNING_HOURS && (
          <p className="w-full text-xs text-amber-200/90">
            Entre la primera respuesta y la última {isOpen ? 'han pasado' : 'pasaron'} {Math.round(importSpreadHours)} horas: no todos {isOpen ? 'deciden' : 'decidieron'} con la
            misma información.
          </p>
        )}
      </header>

      {viewed.isCurrent && state.pendingSettlement && (
        <p className="mb-4 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-sm text-amber-200">
          La semana anterior todavía no está liquidada, así que los prompts aún no incluyen su resultado. Recarga la página en unos minutos antes de copiarlos.
        </p>
      )}

      {!isOpen && !round ? (
        <div className={`${CARD} p-8 text-center`}>
          <p className="text-zinc-100">Esta semana no se importó ninguna respuesta.</p>
          <p className="mt-1 text-sm text-zinc-400">La ventana de la semana siguiente se abre el {formatMoment(phase.closeAt)}.</p>
        </div>
      ) : (
        <div className="grid items-start gap-4 md:grid-cols-2 2xl:grid-cols-4">
          {models.map((model) => (
            <ModelCard
              // Al cambiar de semana las tarjetas se montan de nuevo: no arrastran tesis desplegadas de otra
              key={`${viewed.weekStart}-${model.key}`}
              model={model}
              entry={round?.entries.find((entry) => entry.model === model.key) ?? null}
              isOpen={isOpen}
              settled={settled}
              prompt={prompts?.[model.key] ?? ''}
              referencePrices={isOpen ? state.referencePrices : null}
              lastChosen={lastOf(model.key, (entry) => entry.chosenModel)?.entry.chosenModel ?? ''}
              previousNotes={previousNotes(model.key)}
              onImport={onImport}
              onRemove={onRemove}
              onShowPrompt={(key) => setShownPrompt((current) => (current === key ? null : key))}
            />
          ))}
        </div>
      )}

      {isOpen && shownModel && (
        <div className={`${CARD} mt-4 p-4`}>
          <div className="mb-3 flex flex-wrap items-center gap-3">
            <h3 className="text-sm font-semibold text-zinc-100">Prompt de {shownModel.name} para esta semana</h3>
            <span className="text-xs text-zinc-500">versión {state.rules.promptVersion}</span>
            <span className="ml-auto flex items-center gap-3">
              <CopyButton text={prompts[shownModel.key]} label="Copiar prompt" />
              <button type="button" onClick={() => setShownPrompt(null)} className="text-xs text-zinc-400 underline underline-offset-2 hover:text-zinc-200">
                Cerrar
              </button>
            </span>
          </div>
          <pre className="max-h-96 overflow-auto rounded-lg border border-zinc-800 bg-zinc-950/60 p-3 font-mono text-xs leading-relaxed whitespace-pre-wrap text-zinc-300">
            {prompts[shownModel.key]}
          </pre>
        </div>
      )}
    </section>
  );
}
