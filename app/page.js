import EnterLink from '@/components/home/EnterLink';
import HomeHero from '@/components/home/HomeHero';
import LedgerDemo from '@/components/home/LedgerDemo';

/** Lo que tienen en común todas las operaciones, vengan del bróker que vengan */
const COMMON_GROUND = [
  {
    term: 'Un solo registro',
    text: 'Acciones, cripto, divisas, staking y posiciones apalancadas en el mismo sitio, las hayas hecho donde las hayas hecho.',
  },
  {
    term: 'Las mismas métricas',
    text: 'ROI, P&L realizado y latente y win rate, calculados con las mismas reglas para todo.',
  },
  {
    term: 'Automático',
    text: 'Los precios se refrescan cada 20 minutos y la cartera se fotografía cada hora. Tú solo apuntas.',
  },
  {
    term: 'Informes',
    text: 'Radiografías de tu cartera guardadas, con el periodo que cubre cada una, y exportación de tus datos.',
  },
];

const LABEL = 'font-mono text-[11px] uppercase tracking-[0.18em] text-zinc-500';
const CONTAINER = 'mx-auto max-w-400 px-6 sm:px-8 lg:px-10';

export default function Home() {
  return (
    <main className="overflow-x-clip bg-zinc-950 font-sans text-zinc-100">
      <HomeHero>
        {/* Demostración: lo que se apunta y lo que la app devuelve */}
        <section id="dentro" className="scroll-mt-16 border-t border-zinc-900">
          <div className={`${CONTAINER} py-24 lg:py-36`}>
            <div className="grid gap-x-12 gap-y-8 lg:grid-cols-12">
              <p className={`${LABEL} lg:col-span-3 lg:pt-3`}>Qué hay dentro</p>
              <div className="lg:col-span-9">
                <h2 className="text-balance font-display text-4xl leading-[1.06] tracking-[-0.02em] text-zinc-50 sm:text-5xl lg:text-6xl">
                  Lo que apuntas y lo que te devuelve.
                </h2>
                <p className="mt-6 max-w-2xl text-base leading-relaxed text-zinc-400">
                  Pruébalo aquí mismo: cada operación que marcas enciende su parte, con las mismas cuentas que
                  hace la app. Nada de esto se guarda.
                </p>
              </div>
            </div>

            <div className="mt-16 lg:mt-20">
              <LedgerDemo />
            </div>
          </div>
        </section>

        {/* Cierre: todo junto, con las mismas reglas, sea cual sea el bróker */}
        <section className="relative isolate overflow-hidden border-t border-zinc-900">
          {/* Anclado por la izquierda: el arco queda siempre a la derecha del titular */}
          <ClosingRings className="pointer-events-none absolute left-[58%] top-0 -z-10 hidden h-240 w-240 -translate-y-1/4 md:block" />

          <div className={`${CONTAINER} py-28 lg:py-40`}>
            <p className={LABEL}>Sin atarte a ningún bróker</p>
            <h2 className="mt-6 font-display text-5xl leading-none tracking-[-0.03em] text-zinc-50 sm:text-6xl lg:text-7xl xl:text-[5.25rem]">
              <span className="block text-balance">Opera donde quieras.</span>
              <span className="block text-balance">Mídelo todo aquí.</span>
            </h2>
            <p className="mt-8 max-w-xl text-lg leading-relaxed text-zinc-400">
              Las acciones en un bróker, la cripto en un exchange, los CFD en otro y el staking en su
              plataforma. Aquí comparten registro y se miden igual, sin conectar ninguna cuenta: lo apuntas tú
              y no depende de nadie.
            </p>

            <dl className="mt-16 grid gap-x-10 gap-y-10 sm:grid-cols-2 xl:grid-cols-4">
              {COMMON_GROUND.map((item) => (
                <div key={item.term} className="border-t border-zinc-800 pt-5">
                  <dt className="font-mono text-[11px] uppercase tracking-[0.18em] text-zinc-300">{item.term}</dt>
                  <dd className="mt-3 text-[15px] leading-relaxed text-zinc-400">{item.text}</dd>
                </div>
              ))}
            </dl>

            <div className="mt-14 flex flex-wrap items-center gap-x-6 gap-y-4">
              <EnterLink className="inline-flex items-center rounded-full bg-(--sky) px-6 py-3 text-[15px] font-semibold text-zinc-950 transition-[filter,transform] duration-200 hover:brightness-110 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-zinc-100 active:scale-[0.98]">
                Entrar al dashboard
              </EnterLink>
              <p className="text-sm text-zinc-500">Todas tus operaciones, bajo las mismas cuentas.</p>
            </div>
          </div>
        </section>

        <footer className="border-t border-zinc-900">
          <div
            className={`${CONTAINER} flex flex-col gap-2 py-8 text-xs text-zinc-600 sm:flex-row sm:items-center sm:justify-between`}
          >
            <p>© 2026 TrackStocks</p>
            <p>Datos de mercado de Alpaca, Twelve Data y CoinGecko.</p>
          </div>
        </footer>
      </HomeHero>
    </main>
  );
}

/** Eco del reloj de la cabecera: sus anillos, vacíos, y un único arco del color de la hora */
function ClosingRings({ className }) {
  return (
    <svg viewBox="0 0 680 680" fill="none" className={className} aria-hidden="true">
      {[252, 226, 200, 174, 148].map((radius) => (
        <circle key={radius} cx="340" cy="340" r={radius} className="stroke-zinc-800/80" strokeWidth="0.75" />
      ))}
      <path
        d="M121.76 214A252 252 0 0 0 121.76 466"
        className="stroke-(--sky)"
        strokeWidth="5"
        strokeLinecap="round"
      />
    </svg>
  );
}
