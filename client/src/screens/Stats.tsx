import { useEffect, useRef, useState } from 'react';
import { api, isRefusal, type DayLoad, type Person, type SchedulerPrefs, type Stats as StatsData, type StuckCard } from '../api.ts';
import { readSince, saveLanded } from '../draft.ts';
import { kept } from '../kept.ts';
import { Masthead, plural } from '../ui.tsx';
import { GuidedSettings } from '../GuidedSettings.tsx';

const DAY_NAMES = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];

/**
 * Is this working, and what would you like changed?
 *
 * Two things on one page on purpose. A dial with no measurement beside it is a
 * guess, and a measurement with no dial beside it is a complaint.
 */
export function Stats({ me }: { me: Person }) {
  const [data, setData] = useState<StatsData | null>(() => kept(() => api.stats()) ?? null);
  const [prefs, setPrefs] = useState<SchedulerPrefs | null>(() => kept(() => api.prefs()) ?? null);
  const [stuck, setStuck] = useState<StuckCard[]>(() => kept(() => api.stuck())?.stuck ?? []);
  const [saving, setSaving] = useState(false);
  // An answer to a read sent before the last successful dial change never lands: it is read again (draft.ts). The
  // lighter days are built from the dials on screen, so an older answer there would be written back on the next tap.
  const saves = useRef(0);

  useEffect(() => {
    // A failed re-read keeps what the copy showed; a refused one takes it down (ISC-36, ISC-94).
    readSince(saves, () => api.stats()).then(setData).catch((error) => { if (isRefusal(error)) setData(null); });
    readSince(saves, () => api.prefs()).then(setPrefs).catch((error) => { if (isRefusal(error)) setPrefs(null); });
    api.stuck().then((s) => setStuck(s.stuck)).catch((error) => { if (isRefusal(error)) setStuck([]); });
  }, []);

  async function change(patch: Partial<Omit<SchedulerPrefs, 'user_id'>>) {
    setSaving(true);
    try {
      const next = await api.setPrefs(patch);
      saveLanded(saves);
      setPrefs(next);
      setData(await api.stats());
    } catch {
      /* The dial simply does not move. Nothing is lost. */
    } finally {
      setSaving(false);
    }
  }

  if (!data || !prefs) {
    return (
      <div className="touch scripture-page stats-page">
        <Masthead title="Cómo vamos" sub="contando" />
      </div>
    );
  }

  const { retention: r, forecast, effort, shelf } = data;
  const peak = Math.max(1, ...forecast.map((f) => f.household));
  const worked = effort.filter((e) => e.reviews > 0);
  const minutes = effort.reduce((a, e) => a + e.minutes, 0);

  return (
    <div className="wide scripture-page stats-page">
      <Masthead title="Cómo vamos" sub={me.name.toLowerCase()} />

      <div className="pad stack">
        {/* ── the number that says whether any of it works ── */}
        <div className="card">
          <p className="label">Retención real</p>
          {r.all.retention === null ? (
            <p className="meta">
              Todavía no volvió ninguna. Esto se llena cuando los versículos empiecen a volver
              después de una pausa real — una tarjeta respondida diez minutos después de verla
              por primera vez no dice nada sobre si la vas a recordar en un mes, así que a propósito no se cuentan.
            </p>
          ) : (
            <>
              <div className="row">
                <div className="num">
                  {pct(r.all.retention)}
                  <small>recordados</small>
                </div>
                <div className="num">
                  {pct(data.target)}
                  <small>lo que pediste</small>
                </div>
                <span className="grow" />
                <span className={`pill ${verdict(r.all.retention, data.target)}`}>
                  {verdictWord(r.all.retention, data.target)}
                </span>
              </div>
              <div className="divider" />
              <div className="row">
                <Bucket label="Sabidos hace rato" b={r.mature} />
                <Bucket label="Todavía nuevos" b={r.young} />
              </div>
              <p className="meta">
                De {plural(r.all.reviewed, 'versículo')} que volvieron, {r.all.passed} fueron
                recordados. Solo <i>Otra vez</i> cuenta como olvido — <i>Difícil</i> es un acierto que costó,
                y para eso está <i>Difícil</i>.
              </p>
            </>
          )}
        </div>

        {/* ── what is coming ── */}
        <div className="card">
          <p className="label">Las próximas tres semanas</p>
          <div className="bars">
            {forecast.map((f) => (
              <div className="bar" key={f.day} title={`${f.day}: ${f.due} for you, ${f.household} in the house`}>
                <span className="house" style={{ height: `${(f.household / peak) * 100}%` }} />
                <span className="mine" style={{ height: `${(f.due / peak) * 100}%` }} />
              </div>
            ))}
          </div>
          <div className="stats-axis" aria-label="Fechas del pronóstico">
            {[forecast[0], forecast[Math.floor(forecast.length / 2)], forecast.at(-1)].filter((f) => f !== undefined).map((f, i) => (
              <time key={`${f.day}-${i}`} dateTime={f.day}>{new Date(`${f.day}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })}</time>
            ))}
          </div>
          <div className="row stats-legend">
            <span className="pill due">tuyas</span>
            <span className="pill">toda la casa</span>
            <span className="grow" />
            <span className="meta">día más cargado: {peak}</span>
          </div>
          <p className="meta">
            Lo que ya está atrasado se ubica en hoy, porque ahí es donde realmente está. La línea
            de la casa es la razón por la que se mueven tus fechas — nadie quiere la noche en que
            los seis tienen cuarenta tarjetas, justo la noche de las devociones.
          </p>
        </div>

        {/* ── what it has cost ── */}
        <div className="card">
          <p className="label">Las últimas cuatro semanas</p>
          <div className="row">
            <div className="num">{worked.length}<small>días estudiados</small></div>
            <div className="num">{Math.round(minutes)}<small>minutos</small></div>
            <div className="num">{shelf.mastered}<small>sabidos de memoria</small></div>
            <span className="grow" />
          </div>
          <div className="divider" />
          <div className="row">
            <span className="pill">{shelf.new} todavía sin conocer</span>
            <span className="pill">{shelf.review} en circulación</span>
            {shelf.suspended ? <span className="pill">{shelf.suspended} guardados</span> : null}
            {shelf.leech ? <span className="pill due">{shelf.leech} difíciles</span> : null}
          </div>
        </div>

        {/* ── who is stuck, for the grown-ups ── */}
        {stuck.length ? (
          <div className="card">
            <p className="label">Vale la pena sentarse juntos</p>
            {stuck.map((s) => (
              <div className="row" key={`${s.user_id}${s.card_id}`}>
                <div className="grow">
                  <div className="name">{s.person}</div>
                  <div className="meta">{s.reference}</div>
                </div>
                <span className="pill due">{s.lapses} errores</span>
                {s.days > 0 ? <span className="meta">{plural(s.days, 'día')}</span> : null}
              </div>
            ))}
            <p className="meta">
              No se ocultó ni se suspendió nada — estos versículos siguen en la rotación. Están
              acá porque la respuesta para un chico trabado en un pasaje es una persona, no un
              programador.
            </p>
          </div>
        ) : null}

        {/* ── the dials ── */}
        <div className="card">
          <p className="label">Tus ajustes{saving ? ' · guardando' : ''}</p>
          <GuidedSettings key={me.id} keeper={false} />

          <Dial
            label="Cuánto querés recordar"
            value={`${pct(prefs.desired_retention)}`}
            hint="Más alto significa ver un versículo más seguido. El valor por defecto de Anki es 90%."
          >
            <input
              className="slider"
              type="range" min={70} max={98} step={1}
              value={Math.round(prefs.desired_retention * 100)}
              onChange={(e) => change({ desired_retention: Number(e.target.value) / 100 })}
            />
          </Dial>

          <Dial label="Versículos nuevos por día" value={String(prefs.new_per_day)} hint="Lo que más pesa para que esto sea un hábito y no una obligación.">
            <input
              className="slider"
              type="range" min={0} max={40} step={1}
              value={prefs.new_per_day}
              onChange={(e) => change({ new_per_day: Number(e.target.value) })}
            />
          </Dial>

          <Dial label="Máximo de repasos por día" value={String(prefs.max_reviews_per_day)} hint="Un techo, para que quince días de ausencia no se vuelvan un muro.">
            <input
              className="slider"
              type="range" min={10} max={200} step={5}
              value={prefs.max_reviews_per_day}
              onChange={(e) => change({ max_reviews_per_day: Number(e.target.value) })}
            />
          </Dial>

          <div className="divider" />
          <p className="label">Días más livianos</p>
          <div className="days">
            {DAY_NAMES.map((d, i) => {
              const level = prefs.easy_days[i] ?? 0;
              return (
                <button
                  key={d}
                  className={`day l${level}`}
                  aria-pressed={level > 0}
                  onClick={() => {
                    const next = [...prefs.easy_days] as DayLoad[];
                    next[i] = (((level + 1) % 3) as DayLoad);
                    change({ easy_days: next });
                  }}
                >
                  <span className="dn">{d}</span>
                  <span className="dl">{['normal', 'lighter', 'least'][level]}</span>
                </button>
              );
            })}
          </div>
          <p className="meta">
            Tocá un día para hacerlo más liviano. El trabajo no desaparece — se mueve un día o dos
            para cada lado, dentro del margen que el programador ya permite, así que ningún intervalo se
            distorsiona. Los siete empiezan normales a propósito: en esta casa el domingo puede ser el
            día más pesado de Escritura y no el más liviano.
          </p>
        </div>
      </div>
    </div>
  );
}

function Bucket({ label, b }: { label: string; b: { reviewed: number; retention: number | null } }) {
  return (
    <div className="grow">
      <div className="name">{b.retention === null ? '—' : pct(b.retention)}</div>
      <div className="meta">{label} · {plural(b.reviewed, 'review')}</div>
    </div>
  );
}

function Dial({ label, value, hint, children }: { label: string; value: string; hint: string; children: React.ReactNode }) {
  return (
    <div className="dial">
      <div className="row">
        <span className="grow name">{label}</span>
        <span className="num" style={{ fontSize: 18 }}>{value}</span>
      </div>
      {children}
      <p className="meta">{hint}</p>
    </div>
  );
}

const pct = (n: number) => `${Math.round(n * 100)}%`;

/** 82% is a problem against a target of 90 and a triumph against 80. */
function verdict(actual: number, target: number): string {
  if (actual >= target - 0.03) return 'done';
  if (actual >= target - 0.1) return '';
  return 'due';
}
function verdictWord(actual: number, target: number): string {
  if (actual >= target - 0.03) return 'en la meta';
  if (actual >= target - 0.1) return 'un poquito por debajo';
  return 'más difícil de lo que pediste';
}
