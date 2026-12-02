import { useEffect, useRef, useState, type CSSProperties, type FormEvent } from 'react';
import {
  api,
  formatStudiedToday,
  isRefusal,
  type ActivityLogPage,
  type ActivityOverview,
  type AdminBulkAction,
  type AdminIlluminator,
  type AdminOverview,
  type AdminPerson,
  type AdminPersonDraft,
  type Person,
  type AdminSession,
  type AgentToken,
  type AuditRow,
  type CopyworkAssignment,
  type CopyworkPassage,
  type CopyworkRep,
  type DayLoad,
  type Deck,
  type LadderPassage,
  type SchedulerPrefs,
  type ScopeOption,
  waitingLine,
} from '../api.ts';
import { afterSave, edited, editedField, readSince, saveLanded, shown, shownFields, type Edit, type FieldEdits } from '../draft.ts';
import { kept } from '../kept.ts';
import { Masthead, plural } from '../ui.tsx';
import { Icon } from '../icons.tsx';
import { GuidedSettings } from '../GuidedSettings.tsx';
import { KeeperMapArea } from './KeeperMap.tsx';
import { TasksKeeperArea } from './TasksKeeper.tsx';
import { MusicKeeperArea } from './Music.tsx';

type AdminView = 'people' | 'memory' | 'map' | 'tasks' | 'stats' | 'history' | 'keys' | 'music';
type PersonForm = {
  name: string;
  username: string;
  glyph: string;
  role: AdminPerson['role'];
  birthday: string;
  blurb: string;
  sort: string;
  pronoun: 'her' | 'him';
  called: string;
  secret: string;
};
type SecretFlow = {
  step: 'type' | 'confirm' | 'revealed';
  id: string;
  name: string;
  secret: string;
};
type PendingBulk = { action: AdminBulkAction; deck?: string };
export type GuestModuleOption = { id: string; label: string };

const AREAS: { id: AdminView; label: string; note: string }[] = [
  { id: 'people', label: 'Personas y claves', note: 'quién vive acá' },
  { id: 'memory', label: 'El Remembrall', note: 'agendas y estantes' },
  { id: 'map', label: 'El Mapa', note: 'ambientes y marcas en vivo' },
  { id: 'music', label: 'Música', note: 'parlantes de la casa' },
  { id: 'tasks', label: 'Tareas', note: 'listas y hábitos de la familia' },
  { id: 'stats', label: 'Actividad familiar', note: 'cuentas y trabajo reciente' },
  { id: 'history', label: 'Sesiones y registro', note: 'dispositivos y cambios' },
  { id: 'keys', label: 'Claves de agentes', note: 'acceso con cuidado' },
];
const DAY_NAMES = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];

/**
 * `/admin#bread` opens on the bread pane. Only an area that exists is honoured;
 * anything else lands where the desk has always opened.
 */
export function adminViewFromHash(hash: string): AdminView {
  const id = hash.replace(/^#/, '');
  return AREAS.some((area) => area.id === id) ? (id as AdminView) : 'people';
}

export function visibleScopeOptions(options: readonly ScopeOption[]): ScopeOption[] {
  return options.filter((option) => option.scope !== '*' && option.scope !== 'admin');
}

export function labelsForScopes(
  scopes: readonly string[],
  options: readonly ScopeOption[],
): string[] {
  const labels = new Map(options.map((option) => [option.scope, option.label]));
  return scopes.map((scope) => labels.get(scope) ?? 'permiso retirado');
}

export function guestModuleOptions(options: readonly ScopeOption[]): GuestModuleOption[] {
  const scopes = new Set(options.map((option) => option.scope));
  return options.flatMap((option) => {
    const match = /^([^:]+):read$/.exec(option.scope);
    if (!match || match[1] === 'core' || option.family_only || !scopes.has(`${match[1]}:write`)) return [];
    return [{ id: match[1], label: option.label.replace(/\s+—\s+read$/, '') }];
  });
}

export function GuestAccessFields({
  person,
  modules,
  pending,
  onGrantChange,
  onStandingChange,
}: {
  person: AdminPerson;
  modules: readonly GuestModuleOption[];
  pending: boolean;
  onGrantChange: (moduleId: string, granted: boolean) => void;
  onStandingChange: (disabled: boolean) => void;
}) {
  const disabled = person.disabled_at !== null;
  return (
    <>
      <fieldset className="ad-scopes ad-guest-grants">
        <legend>Ambientes a los que puede entrar este invitado</legend>
        {modules.map((module) => (
          <label key={module.id}>
            <input
              type="checkbox"
              value={module.id}
              checked={person.grants.includes(module.id)}
              disabled={pending}
              onChange={(event) => {
                const granted = event.currentTarget.checked;
                onGrantChange(module.id, granted);
              }}
            />
            <span>
              {module.label}
              <small>view &amp; control</small>
            </span>
          </label>
        ))}
      </fieldset>
      <div className="ad-guest-standing">
        <div>
          <strong>{disabled ? 'Este invitado está deshabilitado' : 'Este invitado puede iniciar sesión'}</strong>
          <small>
            {disabled
              ? 'Su acceso guardado queda acá para cuando lo vuelvas a habilitar.'
              : 'Deshabilitar cierra al instante todas las sesiones abiertas.'}
          </small>
        </div>
        <button
          className="ad-button btn btn-quiet"
          type="button"
          disabled={pending}
          onClick={() => onStandingChange(!disabled)}
        >
          {disabled ? 'Habilitar a este invitado' : 'Deshabilitar a este invitado'}
        </button>
      </div>
    </>
  );
}

export function bulkConfirmation(
  action: AdminBulkAction,
  person: string,
  deckName?: string,
): string {
  switch (action) {
    case 'forget-deck':
      return `Volver a nuevo todo el mazo ${deckName ?? 'elegido'} de ${person}: su historial de repasos se mantiene.`;
    case 'forget-all':
      return `Volver a nuevas todas las tarjetas del Remembrall de ${person}: su historial de repasos se mantiene.`;
    case 'unsuspend-all':
      return `Devolver al estante de ${person} todas las tarjetas guardadas: no cambia ninguna otra agenda.`;
    case 'clear-leeches':
      return `Quitar todas las marcas de difíciles de ${person}: las tarjetas siguen en su agenda.`;
    case 'unbury-all':
      return `Traer de vuelta todas las tarjetas postergadas de ${person}: cada fecha de vencimiento queda donde está.`;
  }
}

/**
 * How one rung of a verse's ladder reads on the Keeper's desk.
 *
 * Since Phase 28 there are no bars and no blockers: a verse is one row with
 * one level, so a rung is simply behind her, under her, or ahead of her. The
 * status is a pure function of the server's `status`, and nothing on this desk
 * can say "held back by" any more, because nothing holds anything back.
 */
export function ladderRungPresentation(
  rung: Pick<LadderPassage['rungs'][number], 'status'>,
): { className: string; status: string } {
  if (rung.status === 'done') {
    return { className: 'ad-ladder-rung-done', status: 'superado' };
  }
  if (rung.status === 'current') {
    return { className: 'ad-ladder-rung-current', status: 'escalón actual' };
  }
  return { className: 'ad-ladder-rung-ahead', status: 'todavía no' };
}

export function LadderRungRow({
  rung,
}: {
  rung: LadderPassage['rungs'][number];
}) {
  const presentation = ladderRungPresentation(rung);
  return (
    <li className={presentation.className}>
      <span>{rung.label}</span>
      <small>
        Nivel {rung.index} · {presentation.status}
      </small>
    </li>
  );
}

export function LadderPassageRow({ passage }: { passage: LadderPassage }) {
  return (
    <article className="ad-ladder-passage">
      <header>
        <div>
          <h3>{passage.reference}</h3>
          <p>{passage.deck.name}</p>
        </div>
        <strong>
          {passage.waiting_for ? waitingLine(passage.waiting_for) : (
            <>
              Nivel {passage.level} de {passage.max_level}
              {passage.level < passage.max_level ? ' · creciendo' : ' · completo'}
            </>
          )}
        </strong>
      </header>
      <ol className="ad-ladder-rungs">
        {passage.rungs.map((rung) => (
          <LadderRungRow rung={rung} key={rung.index} />
        ))}
      </ol>
    </article>
  );
}

export function ageSince(value: string, at = Date.now()): string {
  const then = new Date(value).getTime();
  if (!Number.isFinite(then)) return 'edad desconocida';
  const seconds = Math.max(0, Math.floor((at - then) / 1000));
  if (seconds < 60) return 'recién';
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return plural(minutes, 'minuto');
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return plural(hours, 'hora');
  return plural(Math.floor(hours / 24), 'día');
}

/** "hace 5 minutos", but "recién" stays "recién" (never "hace recién"). */
const ageAgo = (value: string): string => { const age = ageSince(value); return age === 'recién' ? age : `hace ${age}`; };

export function createDraftAfterNameChange<T extends { name: string; username: string }>(
  current: T,
  name: string,
): T {
  const previousSuggestion = suggestedUsername(current.name);
  const username =
    current.username === '' || current.username === previousSuggestion
      ? suggestedUsername(name)
      : current.username;
  return { ...current, name, username };
}

export function formatCopyworkDuration(milliseconds: number): string {
  if (!Number.isFinite(milliseconds) || milliseconds <= 0) return '—';
  if (milliseconds < 1_000) return 'menos de un segundo';
  const seconds = Math.round(milliseconds / 1_000);
  if (seconds < 60) return `${seconds} s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes >= 60) {
    const hours = Math.floor(minutes / 60);
    const rest = minutes % 60;
    return rest === 0 ? plural(hours, 'hora') : `${hours} h ${rest} min`;
  }
  const remainder = seconds % 60;
  return remainder === 0 ? plural(minutes, 'minuto') : `${minutes} min ${remainder} s`;
}

export function copyworkWordsPerMinute(
  rep: Pick<CopyworkRep, 'chars' | 'duration_ms'>,
): number {
  if (rep.chars <= 0 || rep.duration_ms <= 0) return 0;
  return Math.round((rep.chars / 5) / (rep.duration_ms / 60_000));
}

function formatCopyworkMoment(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'hora desconocida';
  return date.toLocaleString('es-AR', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hourCycle: 'h23',
  });
}

/**
 * After the Remembrall's switch (P10b; ISC-85, ISC-83) the old dials are gone from the
 * Desk: no guided-learning switch, no minutes, no verse ladders. A deck's options, its verse order
 * and a person's new cards a day live in the Remembrall itself, as they do in Anki.
 */
export function RemembrallMoved() {
  return (
    <section className="ad-section" aria-labelledby="ad-memory-heading">
      <div className="ad-section-head">
        <div>
          <p className="label">El Remembrall</p>
          <h1 id="ad-memory-heading">Los mazos ahora viven en el Remembrall</h1>
        </div>
      </div>
      <div className="card ad-card">
        <p>
          Las opciones de cada mazo, su orden de versículos y las tarjetas nuevas por día de cada persona se fijan desde la
          lista de mazos del Remembrall. Estadísticas muestra cómo le va a cada uno.
        </p>
        <p>
          <a className="cta quiet" href="/remembrall">Abrir la lista de mazos</a>{' '}
          <a className="cta quiet" href="/remembrall/stats">Abrir Estadísticas</a>
        </p>
      </div>
    </section>
  );
}

export function Admin({ remembrall }: { remembrall?: Person['remembrall'] } = {}) {
  const [view, setView] = useState<AdminView>(() =>
    adminViewFromHash(typeof window === 'undefined' ? '' : window.location.hash),
  );
  const areasRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const strip = areasRef.current;
    const tile = strip?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (!strip || !tile || strip.scrollWidth <= strip.clientWidth) return;
    const rail = strip.getBoundingClientRect();
    const selected = tile.getBoundingClientRect();
    const left = rail.left + strip.clientLeft;
    const right = left + strip.clientWidth;
    if (selected.left < left) strip.scrollLeft += selected.left - left;
    else if (selected.right > right) strip.scrollLeft += selected.right - right;
  }, [view]);

  return (
    <main className="touch wide ad-page">
      <Masthead title="El escritorio del Keeper" sub="manejá la familia sin abrir una terminal" />
      <p style={{ margin: '0 0 var(--sp-3)' }}>
        <a className="cta quiet" href="/wall-settings">La pared de la cocina</a>
      </p>
      <nav ref={areasRef} className="ad-areas" aria-label="Áreas del escritorio del Keeper">
        {AREAS.map((area) => (
          <button
            className="ad-area"
            type="button"
            key={area.id}
            data-area={area.id}
            aria-pressed={view === area.id}
            onClick={() => setView(area.id)}
          >
            <span>{area.label}</span>
            <small>{area.note}</small>
          </button>
        ))}
      </nav>

      <div className="ad-work">
        <div hidden={view !== 'people'}><PeopleArea /></div>
        <div hidden={view !== 'memory'}>{remembrall === 'decks' ? <RemembrallMoved /> : <RemembrallArea />}</div>
        <div hidden={view !== 'map'}><KeeperMapArea /></div>
        <div hidden={view !== 'music'}><MusicKeeperArea /></div>
        <div hidden={view !== 'tasks'}><TasksKeeperArea /></div>
        <div hidden={view !== 'stats'}><ActivityStatsArea /></div>
        <div hidden={view !== 'history'}><SessionsLogArea /></div>
        <div hidden={view !== 'keys'}><AgentKeysArea /></div>
      </div>
    </main>
  );
}

function activityWeekLabel(start: string): string {
  const date = new Date(`${start}T12:00:00.000Z`);
  return Number.isNaN(date.getTime())
    ? start
    : date.toLocaleDateString('es-AR', { day: 'numeric', month: 'short' });
}

function activityWeekFill(
  weeks: ActivityOverview['people'][number]['weeks'],
  selected: ActivityOverview['people'][number]['weeks'][number],
): number {
  const count = selected.reviews + selected.letters + selected.copywork + selected.map + selected.other;
  const busiest = Math.max(
    1,
    ...weeks.map((week) => week.reviews + week.letters + week.copywork + week.map + week.other),
  );
  return (count / busiest) * 100;
}

function ActivityStatsArea() {
  const [overview, setOverview] = useState<ActivityOverview | null>(() => kept(() => api.adminActivityOverview()) ?? null);
  const [page, setPage] = useState(1);
  // Each page is its own address, so the rows carry the page they were read for and show only under that page: from
  // the frame the number changes, another page's rows are never drawn under it, and a failed read leaves none up.
  const [pageLog, setPageLog] = useState<{ page: number; rows: ActivityLogPage } | null>(() => {
    const rows = kept(() => api.adminActivityLog(page, 25));
    return rows ? { page, rows } : null;
  });
  const log = pageLog?.page === page ? pageLog.rows : null;
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    let current = true;
    api.adminActivityOverview()
      .then((result) => { if (current) setOverview(result); })
      .catch((error: unknown) => {
        if (!current) return;
        if (isRefusal(error)) setOverview(null);     // a refused page comes down; any other failure keeps it (ISC-94, ISC-36)
        setNotice(message(error));
      });
    return () => { current = false; };
  }, []);

  useEffect(() => {
    let current = true;
    api.adminActivityLog(page, 25)
      .then((result) => { if (current) setPageLog({ page, rows: result }); })
      .catch((error: unknown) => {
        if (!current) return;
        if (isRefusal(error)) setPageLog(null);
        setNotice(message(error));
      });
    return () => { current = false; };
  }, [page]);

  return (
    <section className="ad-section ad-activity" aria-labelledby="ad-activity-heading">
      <div className="ad-section-head">
        <div>
          <p className="label">Actividad familiar</p>
          <h1 id="ad-activity-heading">Lo que viene haciendo la casa</h1>
        </div>
      </div>
      <p className="ad-activity-note">
        Ocho semanas de trabajo con fecha, con las barras de cada persona a escala de su propia semana más activa.
      </p>
      {notice ? <p className="ad-notice" aria-live="polite">{notice}</p> : null}

      <div className="ad-activity-people">
        {overview === null ? <p className="meta">Contando el trabajo de la familia…</p> : null}
        {overview?.people.map((person) => (
          <article className="card ad-card ad-activity-person" key={person.user_id}>
            <header>
              <span aria-hidden="true">{person.glyph}</span>
              <h2>{person.name}</h2>
            </header>
            <div
              className="ad-activity-weeks"
              aria-label={`Últimas ocho semanas de ${person.name}`}
              role="list"
            >
              {person.weeks.map((week) => {
                const count = week.reviews + week.letters + week.copywork + week.map + week.other;
                return (
                  <div
                    className="ad-activity-week"
                    key={week.start}
                    role="listitem"
                    aria-label={`Semana del ${activityWeekLabel(week.start)}: ${count} ${count === 1 ? 'actividad' : 'actividades'}`}
                  >
                    <span>{activityWeekLabel(week.start)}</span>
                    <div className="ad-activity-track" aria-hidden="true">
                      <i
                        style={{ '--ad-activity-fill': `${activityWeekFill(person.weeks, week)}%` } as CSSProperties}
                      />
                    </div>
                    <strong>{count}</strong>
                  </div>
                );
              })}
            </div>
            <ul className="ad-activity-mix">
              <li><strong>{person.totals.reviews}</strong> tarjetas de memoria</li>
              <li><strong>{Number(person.totals.minutes.toFixed(1))}</strong> minutos de estudio</li>
              <li><strong>{person.totals.letters}</strong> cartas</li>
              <li><strong>{person.totals.map}</strong> cambios en el Mapa</li>
              <li><strong>{person.totals.other}</strong> otros cambios</li>
            </ul>
          </article>
        ))}
      </div>

      <section className="card ad-card ad-activity-log" aria-labelledby="ad-activity-log-heading">
        <div className="ad-card-title">
          <div>
            <p className="label">Trabajo reciente</p>
            <h2 id="ad-activity-log-heading">Quién hizo qué</h2>
          </div>
        </div>
        {log === null ? <p className="meta">Abriendo el trabajo reciente…</p> : null}
        {log?.items.length === 0 ? <p className="meta">Todavía no se registró nada.</p> : null}
        {log && log.items.length > 0 ? (
          <ol className="ad-activity-feed">
            {log.items.map((item) => (
              <li key={item.id}>
                <span aria-hidden="true">{item.glyph}</span>
                <p><strong>{item.name}</strong> {item.what}</p>
                <time dateTime={item.when}>{formatCopyworkMoment(item.when)}</time>
              </li>
            ))}
          </ol>
        ) : null}
        <div className="ad-actions">
          <button
            className="ad-button btn btn-quiet"
            type="button"
            disabled={page === 1}
            onClick={() => setPage((current) => Math.max(1, current - 1))}
          >
            Más nuevos
          </button>
          <span className="meta">Página {page}</span>
          <button
            className="ad-button btn btn-quiet"
            type="button"
            disabled={!log?.has_more}
            onClick={() => setPage((current) => current + 1)}
          >
            Más viejos
          </button>
        </div>
      </section>
    </section>
  );
}

function PeopleRoster({
  people,
  pending,
  editingId,
  empty,
  onOpen,
}: {
  people: AdminPerson[] | null;
  pending: boolean;
  editingId: string | null;
  empty: string;
  onOpen: (person: AdminPerson) => void;
}) {
  if (people === null) return <p className="meta">Abriendo la lista de personas…</p>;
  if (people.length === 0) return <p className="meta ad-roster-empty">{empty}</p>;
  return people.map((person) => {
    const disabled = person.disabled_at !== null;
    const state = disabled ? 'disabled' : person.locked ? 'locked' : 'ready';
    const detail = person.role === 'guest'
      ? `${person.grants.length} ${person.grants.length === 1 ? 'ambiente' : 'ambientes'}`
      : person.role === 'admin' ? 'keeper' : 'miembro';
    return (
      <button
        className="ad-person"
        type="button"
        key={person.id}
        disabled={pending}
        aria-pressed={editingId === person.id}
        onClick={() => onOpen(person)}
      >
        <span className="ad-person-glyph" aria-hidden="true">{person.glyph}</span>
        <span className="ad-person-copy">
          <strong>{person.name}</strong>
          <small>
            {detail}
            {' · con contraseña'}
            {!person.has_secret ? ' · sin acceso configurado' : ''}
          </small>
        </span>
        <span className={`ad-state ${state === 'ready' ? '' : 'ad-state-warn'}`}>
          {state === 'ready' ? 'listo' : state === 'locked' ? 'bloqueado' : 'deshabilitado'}
        </span>
      </button>
    );
  });
}

function PeopleArea() {
  const [people, setPeople] = useState<AdminPerson[] | null>(() => kept(() => api.adminPeople()) ?? null);
  const [scopeOptions, setScopeOptions] = useState<ScopeOption[]>(() => kept(() => api.adminScopes()) ?? []);
  const [editingId, setEditingId] = useState<string | null>(null);
  // Only the fields the grown-up changed are held, laid over the person's current row (draft.ts): a card opened on
  // the kept roster follows the fresh one in every field nobody touched, and no answer replaces a typed field.
  const [editFields, setEditFields] = useState<FieldEdits<PersonForm>>(null);
  const [adding, setAdding] = useState<PersonForm | null>(null);
  const [addConfirm, setAddConfirm] = useState(false);
  const [secretFlow, setSecretFlow] = useState<SecretFlow | null>(null);
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  // An answer to a roster read sent before the last successful write here never lands: it is read again (draft.ts).
  const saves = useRef(0);
  const editGeneration = useRef(0);
  const pendingRef = useRef(false);

  function load() {
    readSince(saves, () => Promise.all([api.adminPeople(), api.adminScopes()]))
      .then(([rows, options]) => {
        setPeople(rows);
        setScopeOptions(options);
      })
      .catch((error: unknown) => {
        if (isRefusal(error)) {
          setPeople(null);
          setScopeOptions([]);
        }
        setNotice(message(error));
      });
  }

  useEffect(load, []);

  function openEdit(person: AdminPerson) {
    if (pendingRef.current) return;
    editGeneration.current += 1;
    setEditingId(person.id);
    setEditFields(null);
    setAdding(null);
    setAddConfirm(false);
    setSecretFlow(null);
    setNotice(null);
  }

  function changeEdit<K extends keyof PersonForm>(key: K, value: PersonForm[K]) {
    setEditFields((current) => editedField(current, key, value));
  }

  function changeAdd<K extends keyof PersonForm>(key: K, value: PersonForm[K]) {
    if (key === 'name') {
      setAdding((current) =>
        current ? createDraftAfterNameChange(current, value as PersonForm['name']) : current,
      );
      return;
    }
    setAdding((current) => current ? { ...current, [key]: value } : current);
  }

  async function saveEdit(event: FormEvent) {
    event.preventDefault();
    if (!editingId || !edit || pendingRef.current) return;
    const requestGeneration = ++editGeneration.current;
    const sent = editFields;
    pendingRef.current = true;
    setPending(true);
    setNotice(null);
    try {
      const saved = await api.adminUpdatePerson(editingId, personDraft(edit));
      saveLanded(saves);
      setPeople((current) => current?.map((person) => person.id === saved.id ? saved : person) ?? null);
      if (editGeneration.current === requestGeneration) setEditFields((current) => afterSave(current, sent));
      setNotice(`La ficha de ${saved.name} se guardó.`);
    } catch (error) {
      setNotice(message(error));
    } finally {
      pendingRef.current = false;
      setPending(false);
    }
  }

  async function unlock(person: AdminPerson) {
    if (pendingRef.current) return;
    pendingRef.current = true;
    setPending(true);
    setNotice(null);
    try {
      await api.adminUnlock(person.id);
      saveLanded(saves);
      setPeople((current) =>
        current?.map((row) => row.id === person.id ? { ...row, locked: false } : row) ?? null,
      );
      setNotice(`${person.name} puede intentar de nuevo. Los intentos de este dispositivo también se borraron.`);
    } catch (error) {
      setNotice(message(error));
    } finally {
      pendingRef.current = false;
      setPending(false);
    }
  }

  async function resetSecret() {
    if (!secretFlow || secretFlow.step !== 'confirm' || pendingRef.current) return;
    pendingRef.current = true;
    setPending(true);
    setNotice(null);
    try {
      await api.adminResetSecret(secretFlow.id, secretFlow.secret);
      saveLanded(saves);
      setSecretFlow({ ...secretFlow, step: 'revealed' });
    } catch (error) {
      setNotice(message(error));
    } finally {
      pendingRef.current = false;
      setPending(false);
    }
  }

  async function createPerson() {
    if (!adding || !addConfirm || pendingRef.current) return;
    pendingRef.current = true;
    setPending(true);
    setNotice(null);
    try {
      const created = await api.adminCreatePerson({
        ...personDraft(adding),
        auth_kind: 'password',
        secret: adding.secret,
      });
      saveLanded(saves);
      setPeople((current) => current ? [...current, created].sort(personOrder) : [created]);
      setAdding(null);
      setAddConfirm(false);
      setSecretFlow({
        step: 'revealed',
        id: created.id,
        name: created.name,
        secret: adding.secret,
      });
    } catch (error) {
      setNotice(message(error));
    } finally {
      pendingRef.current = false;
      setPending(false);
    }
  }

  async function changeGuestGrant(
    person: AdminPerson,
    moduleId: string,
    granted: boolean,
  ) {
    if (pendingRef.current) return;
    const selected = new Set(person.grants);
    if (granted) selected.add(moduleId);
    else selected.delete(moduleId);
    const grants = guestModuleOptions(scopeOptions)
      .filter((module) => selected.has(module.id))
      .map((module) => module.id);
    pendingRef.current = true;
    setPending(true);
    setNotice(null);
    try {
      const saved = await api.adminSetGrants(person.id, grants);
      saveLanded(saves);
      setPeople((current) =>
        current?.map((row) => row.id === saved.id ? saved : row) ?? null,
      );
      setNotice(`${saved.name} ahora puede entrar a ${saved.grants.length || 'ningún'} ${saved.grants.length === 1 ? 'ambiente' : 'ambientes'}.`);
    } catch (error) {
      setNotice(message(error));
    } finally {
      pendingRef.current = false;
      setPending(false);
    }
  }

  async function seeBurrowAs(person: AdminPerson) {
    if (pendingRef.current) return;
    pendingRef.current = true;
    setPending(true);
    setNotice(null);
    try {
      await api.impersonate(person.id);
      window.location.assign('/');
    } catch (error) {
      setNotice(message(error));
    } finally {
      pendingRef.current = false;
      setPending(false);
    }
  }

  async function changeGuestStanding(person: AdminPerson, disabled: boolean) {
    if (pendingRef.current) return;
    pendingRef.current = true;
    setPending(true);
    setNotice(null);
    try {
      const saved = disabled
        ? await api.adminDisablePerson(person.id)
        : await api.adminEnablePerson(person.id);
      saveLanded(saves);
      setPeople((current) =>
        current?.map((row) => row.id === saved.id ? saved : row) ?? null,
      );
      setNotice(`${saved.name} está ${disabled ? 'deshabilitado' : 'habilitado'}.`);
    } catch (error) {
      setNotice(message(error));
    } finally {
      pendingRef.current = false;
      setPending(false);
    }
  }

  const editingPerson = people?.find((person) => person.id === editingId) ?? null;
  const edit = editingPerson ? shownFields(editFields, formFrom(editingPerson)) : null;
  const familyPeople = people?.filter((person) => person.role !== 'guest') ?? null;
  const guests = people?.filter((person) => person.role === 'guest') ?? null;
  const modules = guestModuleOptions(scopeOptions);

  if (secretFlow?.step === 'revealed') {
    return (
      <section className="ad-section" aria-labelledby="ad-people-heading">
        <div className="ad-section-head">
          <div>
            <p className="label">Personas y claves</p>
            <h1 id="ad-people-heading">Todos los que viven acá</h1>
          </div>
        </div>
        {notice ? <p className="ad-notice" aria-live="polite">{notice}</p> : null}
        <SecretPanel
          flow={secretFlow}
          pending={pending}
          onChange={(secret) => setSecretFlow((current) => current ? { ...current, secret } : current)}
          onContinue={() => undefined}
          onConfirm={() => undefined}
          onBack={() => undefined}
          onDismiss={() => setSecretFlow(null)}
        />
      </section>
    );
  }

  return (
    <section className="ad-section" aria-labelledby="ad-people-heading">
      <div className="ad-section-head">
        <div>
          <p className="label">Personas y claves</p>
          <h1 id="ad-people-heading">Todos los que viven acá</h1>
        </div>
        <button
          className="ad-button ad-button-primary btn"
          type="button"
          disabled={pending}
          onClick={() => {
            if (pendingRef.current) return;
            editGeneration.current += 1;
            const lastSort = Math.max(0, ...(people ?? []).map((person) => person.sort));
            setAdding(blankPerson(lastSort + 10));
            setEditingId(null);
            setEditFields(null);
            setSecretFlow(null);
            setAddConfirm(false);
          }}
        >
          Agregar una persona
        </button>
      </div>

      {notice ? <p className="ad-notice" aria-live="polite">{notice}</p> : null}

      <div className="card ad-card ad-roster">
        <PeopleRoster
          people={familyPeople}
          pending={pending}
          editingId={editingId}
          empty="Todavía no vive nadie acá."
          onOpen={openEdit}
        />
      </div>

      <section className="card ad-card ad-guest-section" aria-labelledby="ad-guests-heading">
        <div className="ad-guest-head">
          <div>
            <p className="label">Una llave para la puerta</p>
            <h2 id="ad-guests-heading">Invitados</h2>
            <p>Los invitados ven Inicio y solo los ambientes que elijas acá.</p>
          </div>
          <button
            className="ad-button ad-button-primary btn"
            type="button"
            disabled={pending}
            onClick={() => {
              if (pendingRef.current) return;
              editGeneration.current += 1;
              const lastSort = Math.max(0, ...(people ?? []).map((person) => person.sort));
              setAdding(blankGuest(lastSort + 10));
              setEditingId(null);
              setEditFields(null);
              setSecretFlow(null);
              setAddConfirm(false);
            }}
          >
            Agregar un invitado
          </button>
        </div>
        <div className="ad-roster">
          <PeopleRoster
            people={guests}
            pending={pending}
            editingId={editingId}
            empty="Todavía no se hizo ninguna llave de invitado."
            onOpen={openEdit}
          />
        </div>
      </section>

      {editingPerson && edit ? (
        <form className="card ad-card ad-form" onSubmit={saveEdit}>
          <div className="ad-card-title">
            <div>
              <p className="label">Editar una persona</p>
              <h2>{editingPerson.name}</h2>
            </div>
            <button
              className="ad-close"
              type="button"
              aria-label="Cerrar el editor de personas"
              disabled={pending}
              onClick={() => {
                if (pendingRef.current) return;
                editGeneration.current += 1;
                setEditingId(null);
                setEditFields(null);
                setSecretFlow(null);
              }}
            >
              <Icon name="close" />
            </button>
          </div>
          <PersonFields
            value={edit}
            onChange={changeEdit}
            includeSecret={false}
            guest={editingPerson.role === 'guest'}
          />
          {editingPerson.role === 'guest' ? (
            <GuestAccessFields
              person={editingPerson}
              modules={modules}
              pending={pending}
              onGrantChange={(moduleId, granted) =>
                void changeGuestGrant(editingPerson, moduleId, granted)}
              onStandingChange={(disabled) =>
                void changeGuestStanding(editingPerson, disabled)}
            />
          ) : null}
          <div className="ad-actions">
            <button className="ad-button ad-button-primary btn" type="submit" disabled={pending}>
              {pending ? 'Guardando…' : 'Guardar a esta persona'}
            </button>
            <button
              className="ad-button btn btn-quiet"
              type="button"
              onClick={() =>
                setSecretFlow({
                  step: 'type',
                  id: editingPerson.id,
                  name: editingPerson.name,
                  secret: '',
                })
              }
            >
              Restablecer contraseña
            </button>
            {editingPerson.role !== 'admin' && !editingPerson.disabled_at ? (
              <button
                className="ad-button btn btn-quiet"
                type="button"
                style={{ minHeight: 44 }}
                disabled={pending}
                onClick={() => void seeBurrowAs(editingPerson)}
              >
                Ver la Madriguera como {editingPerson.name}
              </button>
            ) : null}
            {editingPerson.locked ? (
              <button className="ad-button btn btn-quiet" type="button" onClick={() => unlock(editingPerson)}>
                Desbloquear · también borra los intentos de este dispositivo
              </button>
            ) : null}
          </div>
        </form>
      ) : null}

      {adding ? (
        <form
          className="card ad-card ad-form"
          onSubmit={(event) => {
            event.preventDefault();
            if (adding.secret.length < 8) {
              setNotice('Una contraseña necesita al menos 8 caracteres.');
              return;
            }
            setAddConfirm(true);
          }}
        >
          <div className="ad-card-title">
            <div>
              <p className="label">{adding.role === 'guest' ? 'Agregar un invitado' : 'Agregar una persona'}</p>
              <h2>
                {addConfirm
                  ? `¿Sumar a ${adding.name || 'esta persona'} a La Madriguera?`
                  : adding.role === 'guest' ? 'Una llave para un invitado' : 'Una ficha nueva de la familia'}
              </h2>
            </div>
            <button
              className="ad-close"
              type="button"
              aria-label="Cerrar el formulario de persona nueva"
              onClick={() => { setAdding(null); setAddConfirm(false); }}
            >
              <Icon name="close" />
            </button>
          </div>
          {addConfirm ? (
            <>
              <p className="ad-confirm-copy">
                Crear a {adding.name} como {adding.role === 'guest' ? 'invitado' : adding.role === 'admin' ? 'keeper' : 'miembro'} que inicia sesión con contraseña.
                La contraseña se muestra una sola vez después de crear la ficha.
              </p>
              <div className="ad-actions">
                <button
                  className="ad-button ad-button-primary btn"
                  type="button"
                  disabled={pending}
                  onClick={createPerson}
                >
                  {pending ? 'Creando la ficha…' : `Sí, agregar a ${adding.name}`}
                </button>
                <button className="ad-button btn btn-quiet" type="button" onClick={() => setAddConfirm(false)}>
                  Volver
                </button>
              </div>
            </>
          ) : (
            <>
              <PersonFields
                value={adding}
                onChange={changeAdd}
                includeSecret
                guest={adding.role === 'guest'}
              />
              <button className="ad-button ad-button-primary btn" type="submit">
                Revisar a esta persona
              </button>
            </>
          )}
        </form>
      ) : null}

      {secretFlow ? (
        <SecretPanel
          flow={secretFlow}
          pending={pending}
          onChange={(secret) => setSecretFlow((current) => current ? { ...current, secret } : current)}
          onContinue={() => {
            if (secretFlow.secret.length < 8) {
              setNotice('Una contraseña necesita al menos 8 caracteres.');
              return;
            }
            setSecretFlow({ ...secretFlow, step: 'confirm' });
          }}
          onConfirm={resetSecret}
          onBack={() => setSecretFlow({ ...secretFlow, step: 'type' })}
          onDismiss={() => setSecretFlow(null)}
        />
      ) : null}
    </section>
  );
}

export function PersonFields({
  value,
  onChange,
  includeSecret,
  guest,
}: {
  value: PersonForm;
  onChange: <K extends keyof PersonForm>(key: K, value: PersonForm[K]) => void;
  includeSecret: boolean;
  guest: boolean;
}) {
  return (
    <div className="ad-fields">
      <Field label="Nombre">
        <input value={value.name} required onChange={(event) => onChange('name', event.currentTarget.value)} />
      </Field>
      <Field label="Usuario">
        <input
          value={value.username}
          required
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          onChange={(event) => onChange('username', event.currentTarget.value)}
        />
      </Field>
      <Field label="Ícono">
        <input value={value.glyph} required onChange={(event) => onChange('glyph', event.currentTarget.value)} />
      </Field>
      {guest ? null : (
        <>
          <Field label="Cumpleaños">
            <input type="date" value={value.birthday} onChange={(event) => onChange('birthday', event.currentTarget.value)} />
          </Field>
          <Field label="Orden">
            <input type="number" value={value.sort} required onChange={(event) => onChange('sort', event.currentTarget.value)} />
          </Field>
          <Field label="Rol">
            <select value={value.role} onChange={(event) => onChange('role', event.currentTarget.value as PersonForm['role'])}>
              <option value="member">Miembro</option>
              <option value="admin">Keeper</option>
            </select>
          </Field>
          <Field label="Se reza por">
            <select value={value.pronoun} onChange={(event) => onChange('pronoun', event.currentTarget.value as PersonForm['pronoun'])}>
              <option value="her">ella</option>
              <option value="him">él</option>
            </select>
          </Field>
          <Field label="Los chicos le dicen">
            <input
              value={value.called}
              maxLength={24}
              placeholder="Papá, Mamá"
              onChange={(event) => onChange('called', event.currentTarget.value)}
            />
          </Field>
          <Field label="Unas palabras" wide>
            <textarea value={value.blurb} rows={3} onChange={(event) => onChange('blurb', event.currentTarget.value)} />
          </Field>
        </>
      )}
      {includeSecret ? (
        <Field label="Primera contraseña · al menos 8 caracteres" wide>
          <input
            type="password"
            minLength={8}
            required
            autoComplete="new-password"
            value={value.secret}
            onChange={(event) => onChange('secret', event.currentTarget.value)}
          />
        </Field>
      ) : null}
    </div>
  );
}

function SecretPanel({
  flow,
  pending,
  onChange,
  onContinue,
  onConfirm,
  onBack,
  onDismiss,
}: {
  flow: SecretFlow;
  pending: boolean;
  onChange: (secret: string) => void;
  onContinue: () => void;
  onConfirm: () => void;
  onBack: () => void;
  onDismiss: () => void;
}) {
  if (flow.step === 'revealed') {
    return (
      <aside className="card ad-card ad-reveal" role="status">
        <p className="label">Se muestra una sola vez</p>
        <h2>Nueva contraseña de {flow.name}: se muestra una sola vez</h2>
        <output className="ad-secret">{flow.secret}</output>
        <p className="meta">Cuando se cierre este panel, La Madriguera no la puede mostrar de nuevo.</p>
        <button className="ad-button ad-button-primary btn" type="button" onClick={onDismiss}>
          Ya la tengo · cerrar
        </button>
      </aside>
    );
  }
  return (
    <aside className="card ad-card ad-confirm">
      <p className="label">Restablecer contraseña</p>
      <h2>{flow.step === 'type' ? `Una contraseña nueva para ${flow.name}` : `¿Cambiar la contraseña de ${flow.name}?`}</h2>
      {flow.step === 'type' ? (
        <>
          <label className="ad-field">
            <span>Contraseña nueva · al menos 8 caracteres</span>
            <input
              type="password"
              minLength={8}
              required
              autoComplete="new-password"
              value={flow.secret}
              onChange={(event) => onChange(event.currentTarget.value)}
            />
          </label>
          <button className="ad-button ad-button-primary btn" type="button" onClick={onContinue}>
            Continuar
          </button>
        </>
      ) : (
        <>
          <p className="ad-confirm-copy">
            La contraseña vieja deja de funcionar al instante. La nueva aparece una sola vez, en esta pantalla.
          </p>
          <div className="ad-actions">
            <button className="ad-button ad-button-primary btn" type="button" disabled={pending} onClick={onConfirm}>
              {pending ? 'Cambiando…' : 'Sí, cambiar la contraseña'}
            </button>
            <button className="ad-button btn btn-quiet" type="button" onClick={onBack}>Volver</button>
          </div>
        </>
      )}
    </aside>
  );
}

function RemembrallArea() {
  const [overview, setOverview] = useState<AdminOverview[] | null>(() => kept(() => api.adminOverview()) ?? null);
  const [decks, setDecks] = useState<Deck[]>(() => kept(() => api.decks()) ?? []);
  // The person showing first is the one the effect below would pick from the same answer (its first row).
  const [selected, setSelected] = useState(() => overview?.[0]?.id ?? '');
  const [prefs, setPrefs] = useState<SchedulerPrefs | null>(() => {
    const user = selected;
    return user ? kept(() => api.prefs(user)) ?? null : null;
  });
  const [ladder, setLadder] = useState<LadderPassage[] | null>(() => (
    selected ? kept(() => api.ladder(selected))?.ladder ?? null : null
  ));
  // The scheduler set and the bulk deck hold only what the grown-up chose (draft.ts): the fields show this person's
  // server value, or the first deck, until then, so no read and no other dial's save replaces a choice.
  const [paramsEdit, setParamsEdit] = useState<Edit<string>>(null);
  const params = shown(paramsEdit, prefs?.params_id ?? '');
  const [pendingBulk, setPendingBulk] = useState<PendingBulk | null>(null);
  const [bulkDeckEdit, setBulkDeckEdit] = useState<Edit<string>>(null);
  // A chosen deck that is no longer on the shelf is not a choice any more.
  const bulkDeck = shown(
    bulkDeckEdit !== null && decks.some((deck) => deck.slug === bulkDeckEdit.value) ? bulkDeckEdit : null,
    decks[0]?.slug ?? '',
  );
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const selectedRef = useRef('');
  const savingRef = useRef(false);
  // An answer to a read sent before the last successful write here never lands: it is read again (draft.ts).
  const saves = useRef(0);

  function loadOverview() {
    readSince(saves, () => api.adminOverview())
      .then((rows) => {
        setOverview(rows);
        if (!selectedRef.current && rows[0]) {
          selectedRef.current = rows[0].id;
          setSelected(rows[0].id);
        }
      })
      .catch((error: unknown) => {
        if (isRefusal(error)) setOverview(null);     // a refused page comes down; any other failure keeps it (ISC-94, ISC-36)
        setNotice(message(error));
      });
  }

  useEffect(() => {
    loadOverview();
    api.decks()
      .then((rows) => {
        setDecks(rows);
      })
      .catch((error: unknown) => {
        if (isRefusal(error)) setDecks([]);
        setNotice(message(error));
      });
  }, []);

  useEffect(() => {
    if (!selected) {
      setPrefs(null);
      setLadder(null);
      return;
    }
    const user = selected;
    selectedRef.current = user;
    // No blanking here: the first visit's copy stays up until the answers replace it, and the picker (and the first
    // selection) have already put this person's copy, or nothing, in place before this runs (ISC-87, ISC-102).
    readSince(saves, () => api.prefs(user))
      .then((next) => {
        if (selectedRef.current !== user) return;
        setPrefs(next);
      })
      .catch((error: unknown) => {
        if (selectedRef.current !== user) return;
        if (isRefusal(error)) setPrefs(null);
        setNotice(message(error));
      });
    readSince(saves, () => api.ladder(selected))
      .then((result) => {
        if (selectedRef.current !== user) return;
        setLadder(result.ladder);
      })
      .catch((error: unknown) => {
        if (selectedRef.current !== user) return;
        if (isRefusal(error)) setLadder(null);
        setNotice(message(error));
      });
  }, [selected]);

  async function changePrefs(patch: Partial<Omit<SchedulerPrefs, 'user_id'>>, sent: Edit<string> = null) {
    if (!selected || savingRef.current) return;
    const user = selected;
    savingRef.current = true;
    setSaving(true);
    setNotice(null);
    try {
      const next = await api.setPrefs(patch, user);
      saveLanded(saves);
      if (selectedRef.current !== user) return;
      setPrefs(next);
      if (patch.params_id !== undefined) setParamsEdit((current) => afterSave(current, sent));
      setNotice(`Los diales de ${selectedPerson()?.name ?? 'esa persona'} se guardaron.`);
      if (patch.gate_days === undefined) return;
      try {
        const ladderResult = await api.ladder(user);
        if (selectedRef.current !== user) return;
        setLadder(ladderResult.ladder);
      } catch {
        if (selectedRef.current !== user) return;
      }
    } catch (error) {
      if (selectedRef.current !== user) return;
      setNotice(message(error));
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  async function runBulk() {
    if (!pendingBulk || !selected || savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    setNotice(null);
    try {
      const result = await api.adminBulk(selected, pendingBulk.action, pendingBulk.deck);
      saveLanded(saves);
      setNotice(`${plural(result.acted, 'tarjeta')} cambiadas para ${selectedPerson()?.name ?? 'esa persona'}.`);
      setPendingBulk(null);
      loadOverview();
    } catch (error) {
      setNotice(message(error));
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  function selectedPerson() {
    return overview?.find((person) => person.id === selected);
  }

  const person = selectedPerson();
  const chosenDeck = decks.find((deck) => deck.slug === (pendingBulk?.deck ?? bulkDeck));

  return (
    <section className="ad-section" aria-labelledby="ad-memory-heading">
      <div className="ad-section-head">
        <div>
          <p className="label">El Remembrall</p>
          <h1 id="ad-memory-heading">Estante por estante, de a uno</h1>
        </div>
      </div>
      {notice ? <p className="ad-notice" aria-live="polite">{notice}</p> : null}

      <div className="card ad-card ad-person-picker">
        <label className="ad-field">
          <span>De quién es el estante</span>
          <select
            value={selected}
            disabled={saving}
            onChange={(event) => {
              if (savingRef.current) return;
              const user = event.currentTarget.value;
              selectedRef.current = user;
              // This person's copy if one is kept, otherwise nothing: never the last person's dials (ISC-87).
              const copy = kept(() => api.prefs(user));
              setPrefs(copy ?? null);
              setParamsEdit(null);
              setLadder(kept(() => api.ladder(user))?.ladder ?? null);
              setSelected(user);
            }}
          >
            {(overview ?? []).map((row) => <option value={row.id} key={row.id}>{row.name}</option>)}
          </select>
        </label>
      </div>

      {prefs && person ? (
        <div className="card ad-card ad-dials">
          <div className="ad-card-title">
            <div>
              <p className="label">Diales de {person.name}{saving ? ' · guardando' : ''}</p>
              <h2>Cuánto vuelve, y cuándo</h2>
            </div>
            <span className="ad-person-glyph" aria-hidden="true">{person.glyph}</span>
          </div>
          <GuidedSettings key={selected} keeper user={selected} />
          <AdminDial label="Con qué frecuencia recordar" value={`${Math.round(prefs.desired_retention * 100)}%`}>
            <input
              className="slider"
              type="range"
              min={70}
              max={98}
              step={1}
              value={Math.round(prefs.desired_retention * 100)}
              onChange={(event) => void changePrefs({ desired_retention: Number(event.currentTarget.value) / 100 })}
            />
          </AdminDial>
          <AdminDial label="Tarjetas nuevas por día" value={String(prefs.new_per_day)}>
            <input
              className="slider"
              type="range"
              min={0}
              max={40}
              step={1}
              value={prefs.new_per_day}
              onChange={(event) => void changePrefs({ new_per_day: Number(event.currentTarget.value) })}
            />
          </AdminDial>
          <AdminDial label="Máximo de repasos en un día" value={String(prefs.max_reviews_per_day)}>
            <input
              className="slider"
              type="range"
              min={5}
              max={200}
              step={5}
              value={prefs.max_reviews_per_day}
              onChange={(event) => void changePrefs({ max_reviews_per_day: Number(event.currentTarget.value) })}
            />
          </AdminDial>
          <div className="ad-dial-pair">
            <AdminDial label="Cuándo una tarjeta se vuelve difícil" value={`${prefs.leech_threshold} errores`}>
              <input
                className="slider"
                type="range"
                min={2}
                max={24}
                step={1}
                value={prefs.leech_threshold}
                onChange={(event) => void changePrefs({ leech_threshold: Number(event.currentTarget.value) })}
              />
            </AdminDial>
            <AdminDial label="Cuándo aparece el próximo nivel" value={plural(prefs.gate_days, 'día')}>
              <input
                className="slider"
                type="range"
                min={1}
                max={21}
                step={1}
                value={prefs.gate_days}
                onChange={(event) => void changePrefs({ gate_days: Number(event.currentTarget.value) })}
              />
            </AdminDial>
          </div>

          {/*
            How many verses she may MEET for the first time today. It lives here,
            beside the gate, because it is the same kind of choice and a
            grown-up's for the same reason: it is not a comfort setting, it is
            how much scripture a child is handed. Zero is legitimate — a
            fortnight away, or a hard week. The server refuses it from anyone
            who is not a grown-up.
          */}
          <AdminDial label="Versículos nuevos por día" value={String(prefs.new_verses_per_day)}>
            <input
              className="slider"
              type="range"
              min={0}
              max={20}
              step={1}
              value={prefs.new_verses_per_day}
              onChange={(event) =>
                void changePrefs({ new_verses_per_day: Number(event.currentTarget.value) })
              }
            />
          </AdminDial>

          <div className="ad-dial">
            <p className="label">Días más livianos</p>
            <div className="days">
              {DAY_NAMES.map((day, index) => {
                const level = prefs.easy_days[index] ?? 0;
                return (
                  <button
                    className={`day l${level}`}
                    type="button"
                    key={day}
                    aria-pressed={level > 0}
                    onClick={() => {
                      const next = [...prefs.easy_days] as DayLoad[];
                      next[index] = ((level + 1) % 3) as DayLoad;
                      void changePrefs({ easy_days: next });
                    }}
                  >
                    <span className="dn">{day}</span>
                    <span className="dl">{['normal', 'lighter', 'least'][level]}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="ad-dial">
            <label className="ad-field">
              <span>Conjunto de agenda ajustado</span>
              <input
                value={params}
                placeholder="Ajustes de fábrica"
                onChange={(event) => setParamsEdit(edited(event.currentTarget.value))}
              />
            </label>
            <p className="meta">Dejalo en blanco para la agenda de fábrica. Un conjunto ajustado tiene que ser de esta persona.</p>
            <button
              className="ad-button ad-button-primary btn"
              type="button"
              disabled={saving}
              onClick={() => void changePrefs({ params_id: params.trim() || null }, paramsEdit)}
            >
              Guardar conjunto de agenda
            </button>
          </div>
        </div>
      ) : null}

      {ladder && person ? (
        <section className="card ad-card ad-ladder" aria-labelledby="ad-ladder-heading">
          <div className="ad-card-title">
            <div>
              <p className="label">Escaleras de pasajes</p>
              <h2 id="ad-ladder-heading">Dónde están creciendo los versículos de {person.name}</h2>
            </div>
          </div>
          <div className="ad-ladder-list">
            {ladder.length === 0 ? (
              <p className="ad-ladder-empty">Todavía no hay pasajes de versículos en este estante.</p>
            ) : null}
            {ladder.map((passage) => (
              <LadderPassageRow passage={passage} key={passage.passage_key} />
            ))}
          </div>
        </section>
      ) : null}

      {person ? (
        <div className="card ad-card ad-bulk">
          <p className="label">Acciones sobre todo el estante</p>
          <h2>Nada se mueve sin un segundo toque</h2>
          <div className="ad-bulk-grid">
            <div className="ad-bulk-deck">
              <label className="ad-field">
                <span>Mazo</span>
                <select value={bulkDeck} onChange={(event) => setBulkDeckEdit(edited(event.currentTarget.value))}>
                  {decks.map((deck) => <option value={deck.slug} key={deck.id}>{deck.name}</option>)}
                </select>
              </label>
              <button
                className="ad-button btn btn-quiet"
                type="button"
                disabled={!bulkDeck}
                onClick={() => setPendingBulk({ action: 'forget-deck', deck: bulkDeck })}
              >
                Volver este mazo a nuevo
              </button>
            </div>
            <button className="ad-button btn btn-quiet" type="button" onClick={() => setPendingBulk({ action: 'forget-all' })}>
              Volver todas las tarjetas a nuevas
            </button>
            <button className="ad-button btn btn-quiet" type="button" onClick={() => setPendingBulk({ action: 'unsuspend-all' })}>
              Devolver todas las tarjetas guardadas
            </button>
            <button className="ad-button btn btn-quiet" type="button" onClick={() => setPendingBulk({ action: 'clear-leeches' })}>
              Quitar todas las marcas de difíciles
            </button>
            <button className="ad-button btn btn-quiet" type="button" onClick={() => setPendingBulk({ action: 'unbury-all' })}>
              Traer de vuelta todas las tarjetas postergadas
            </button>
          </div>
        </div>
      ) : null}

      {pendingBulk && person ? (
        <aside className="card ad-card ad-confirm">
          <p className="label">Confirmá la acción sobre todo el estante</p>
          <h2>Para {person.name}</h2>
          <p className="ad-confirm-copy">
            {bulkConfirmation(pendingBulk.action, person.name, chosenDeck?.name)}
          </p>
          <div className="ad-actions">
            <button className="ad-button ad-button-primary btn" type="button" disabled={saving} onClick={runBulk}>
              {saving ? 'Trabajando…' : 'Sí, hacer exactamente esto'}
            </button>
            <button className="ad-button btn btn-quiet" type="button" onClick={() => setPendingBulk(null)}>Dejarlo como está</button>
          </div>
        </aside>
      ) : null}

      <OverviewTable rows={overview} />
    </section>
  );
}

function AdminDial({ label, value, children }: { label: string; value: string; children: React.ReactNode }) {
  return (
    <label className="ad-dial">
      <span className="ad-dial-head">
        <span>{label}</span>
        <strong>{value}</strong>
      </span>
      {children}
    </label>
  );
}

function OverviewTable({ rows }: { rows: AdminOverview[] | null }) {
  return (
    <div className="card ad-card">
      <p className="label">Cómo está cada uno</p>
      <div className="ad-table-wrap">
        <table className="ad-table">
          <thead>
            <tr>
              <th>Persona</th>
              <th>Para hoy</th>
              <th>Sabidas</th>
              <th>Estudiadas hoy</th>
              <th>Difíciles</th>
              <th>Retención</th>
              <th>Último repaso</th>
            </tr>
          </thead>
          <tbody>
            {rows?.map((row) => (
              <tr key={row.id}>
                <th><span aria-hidden="true">{row.glyph}</span> {row.name}</th>
                <td>{row.due}</td>
                <td>{row.mastered}</td>
                <td>{formatStudiedToday(row.studied_today)}</td>
                <td>{row.leeches}</td>
                <td>{row.retention.all.retention === null ? '—' : `${Math.round(row.retention.all.retention * 100)}%`}</td>
                <td>{row.last_review ? ageSince(row.last_review) : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {rows === null ? <p className="meta">Abriendo los estantes de la familia…</p> : null}
    </div>
  );
}

function SessionsLogArea() {
  const [sessions, setSessions] = useState<AdminSession[] | null>(() => kept(() => api.adminSessions()) ?? null);
  const [rows, setRows] = useState<AuditRow[] | null>(null);
  const [action, setAction] = useState('');
  const [actor, setActor] = useState('');
  const [limit, setLimit] = useState('100');
  const [pending, setPending] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const pendingRef = useRef(false);

  function loadSessions() {
    api.adminSessions().then(setSessions).catch((error: unknown) => {
      if (isRefusal(error)) setSessions(null);     // a refused page comes down; any other failure keeps it (ISC-94, ISC-36)
      setNotice(message(error));
    });
  }

  function loadAudit(event?: FormEvent) {
    event?.preventDefault();
    const parsed = Number(limit);
    api.adminAudit({ limit: Number.isFinite(parsed) ? parsed : 100, action, actor })
      .then(setRows)
      .catch((error: unknown) => setNotice(message(error)));
  }

  useEffect(() => {
    loadSessions();
    loadAudit();
  }, []);

  async function endSession(row: AdminSession) {
    if (pendingRef.current) return;
    pendingRef.current = true;
    setPending(row.id);
    setNotice(null);
    try {
      await api.adminEndSession(row.id);
      setSessions((current) => current?.filter((session) => session.id !== row.id) ?? null);
      setNotice(`El dispositivo de ${row.name} cerró sesión.`);
      loadAudit();
    } catch (error) {
      setNotice(message(error));
    } finally {
      pendingRef.current = false;
      setPending(null);
    }
  }

  return (
    <section className="ad-section" aria-labelledby="ad-history-heading">
      <div className="ad-section-head">
        <div>
          <p className="label">Sesiones y registro</p>
          <h1 id="ad-history-heading">Puertas abiertas y cosas cambiadas</h1>
        </div>
      </div>
      {notice ? <p className="ad-notice" aria-live="polite">{notice}</p> : null}

      <IlluminatorAdminBlock />

      <div className="card ad-card">
        <p className="label">Sesiones activas</p>
        <div className="ad-session-list">
          {sessions?.map((session) => (
            <article className="ad-session" key={session.id}>
              <div className="ad-session-copy">
                <h2>{session.name}</h2>
                <p>{deviceName(session.user_agent)}</p>
                <small>abierta {ageAgo(session.created_at)} · vence {formatDate(session.expires_at)}</small>
              </div>
              <button
                className="ad-button btn btn-quiet btn-danger"
                type="button"
                disabled={pending === session.id}
                onClick={() => endSession(session)}
              >
                {pending === session.id ? 'Cerrando sesión…' : 'Cerrar sesión en este dispositivo'}
              </button>
            </article>
          ))}
          {sessions?.length === 0 ? <p className="meta ad-empty">No hay sesiones activas.</p> : null}
          {sessions === null ? <p className="meta">Abriendo la lista de sesiones…</p> : null}
        </div>
      </div>

      <div className="card ad-card">
        <p className="label">Registro de auditoría</p>
        <form className="ad-filters" onSubmit={loadAudit}>
          <Field label="La acción empieza con">
            <input value={action} placeholder="tasks." onChange={(event) => setAction(event.currentTarget.value)} />
          </Field>
          <Field label="Actor">
            <input value={actor} placeholder="user:…" onChange={(event) => setActor(event.currentTarget.value)} />
          </Field>
          <Field label="Límite">
            <input type="number" min={1} max={500} value={limit} onChange={(event) => setLimit(event.currentTarget.value)} />
          </Field>
          <button className="ad-button btn btn-quiet" type="submit">Leer el registro</button>
        </form>
        <div className="ad-log">
          {rows?.map((row) => (
            <article className="ad-log-row" key={row.id}>
              <div>
                <strong>{row.action}</strong>
                <small>{row.actor} · {formatDate(row.at)}</small>
              </div>
              <p>{row.target ?? '—'}</p>
              {row.meta ? <code>{row.meta}</code> : null}
            </article>
          ))}
          {rows?.length === 0 ? <p className="meta">Nada coincide con esos filtros.</p> : null}
          {rows === null ? <p className="meta">Abriendo el registro…</p> : null}
        </div>
      </div>
    </section>
  );
}

function IlluminatorAdminBlock() {
  const [settings, setSettings] = useState<AdminIlluminator | null>(() => kept(() => api.adminIlluminator()) ?? null);
  // Only the limit the grown-up dialled is held; the dial shows the server's limit until then (draft.ts).
  const [capEdit, setCapEdit] = useState<Edit<number>>(null);
  const cap = shown(capEdit, settings?.image_daily_cap ?? 20);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const savingRef = useRef(false);
  // An answer to a read sent before the last successful save of the limit never lands: it is read again (draft.ts).
  const saves = useRef(0);

  useEffect(() => {
    let live = true;
    readSince(saves, () => api.adminIlluminator())
      .then((next) => {
        if (!live) return;
        setSettings(next);
      })
      .catch((error: unknown) => {
        if (!live) return;
        if (isRefusal(error)) setSettings(null);
        setNotice(message(error));
      });
    return () => {
      live = false;
    };
  }, []);

  async function saveCap() {
    if (savingRef.current || cap === settings?.image_daily_cap) return;
    const sent = capEdit;
    savingRef.current = true;
    setSaving(true);
    setNotice(null);
    try {
      const next = await api.adminSetIlluminatorCap(cap);
      saveLanded(saves);
      setSettings(next);
      setCapEdit((current) => afterSave(current, sent));
      setNotice('La próxima pintura va a usar este límite diario.');
    } catch (error) {
      setCapEdit(null);                       // a limit that did not save goes back to the server's, as it always did
      setNotice(message(error));
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  return (
    <div className="card ad-card ad-dials ad-illuminator">
      <div className="ad-card-title">
        <div>
          <p className="label">El Illuminator</p>
          <h2>El escritorio de pintura de hoy</h2>
        </div>
      </div>
      {notice ? <p className="ad-notice" aria-live="polite">{notice}</p> : null}
      <AdminDial label="Imágenes por persona por día" value={String(cap)}>
        <input
          className="slider"
          type="range"
          min={0}
          max={100}
          step={1}
          value={cap}
          disabled={!settings || saving}
          onChange={(event) => setCapEdit(edited(Number(event.currentTarget.value)))}
        />
      </AdminDial>
      <div className="ad-actions">
        <button
          className="ad-button ad-button-primary btn"
          type="button"
          disabled={!settings || saving || cap === settings.image_daily_cap}
          onClick={() => void saveCap()}
        >
          {saving ? 'Fijando el dial…' : 'Fijar el dial'}
        </button>
      </div>
      <div className="ad-table-wrap">
        <table className="ad-table ad-illuminator-table">
          <thead>
            <tr>
              <th>Persona</th>
              <th>Pinturas logradas hoy</th>
            </tr>
          </thead>
          <tbody>
            {settings?.usage.map((row) => (
              <tr key={row.user_id}>
                <th><span aria-hidden="true">{row.glyph}</span> {row.name}</th>
                <td>{row.generated}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {settings === null ? <p className="meta">Abriendo el registro de pinturas…</p> : null}
      <p className="meta">
        Cada generación y su pedido están en el registro de auditoría de abajo. Poné el filtro de acciones en <code>ai.</code>
      </p>
    </div>
  );
}

type AgentTokenPerson = Pick<
  AdminPerson,
  'id' | 'name' | 'role' | 'disabled_at'
>;

export function AgentTokenPersonPicker({
  people,
  value,
  disabled,
  onChange,
}: {
  people: readonly AgentTokenPerson[];
  value: string;
  disabled: boolean;
  onChange: (userId: string) => void;
}) {
  const available = people.filter(
    ({ role, disabled_at }) => role !== 'guest' && disabled_at === null,
  );
  return (
    <label className="ad-field ad-field-wide">
      Atar esta clave a una persona
      <select
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(event.currentTarget.value)}
      >
        <option value="">No atada a una persona</option>
        {available.map((person) => (
          <option value={person.id} key={person.id}>{person.name}</option>
        ))}
      </select>
      <small>Una clave atada actúa en nombre de esa persona.</small>
    </label>
  );
}

export function AgentTokenBindingDisplay({ token }: { token: AgentToken }) {
  return (
    <p className="ad-token-binding">
      {token.user_id && token.user_name
        ? `Atada a ${token.user_name}`
        : 'Sin atar: clave de la casa'}
    </p>
  );
}

function AgentKeysArea() {
  const [tokens, setTokens] = useState<AgentToken[] | null>(() => kept(() => api.adminTokens()) ?? null);
  const [scopes, setScopes] = useState<ScopeOption[]>(() => visibleScopeOptions(kept(() => api.adminScopes()) ?? []));
  const [people, setPeople] = useState<AdminPerson[]>(() => kept(() => api.adminPeople()) ?? []);
  const [name, setName] = useState('');
  const [chosen, setChosen] = useState<string[]>([]);
  const [boundUserId, setBoundUserId] = useState('');
  const [revealed, setRevealed] = useState<string | null>(null);
  const [revoke, setRevoke] = useState<AgentToken | null>(null);
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const pendingRef = useRef(false);

  // Named apart from PeopleArea's `load`: the sweep resolves a called name file-wide, so two `load`s in one file
  // pool their reads under whichever component's effect names them first.
  function loadKeys() {
    Promise.all([api.adminTokens(), api.adminScopes(), api.adminPeople()])
      .then(([tokenRows, scopeRows, personRows]) => {
        setTokens(tokenRows);
        setScopes(visibleScopeOptions(scopeRows));
        setPeople(personRows);
      })
      .catch((error: unknown) => {
        if (isRefusal(error)) {
          setTokens(null);
          setScopes([]);
          setPeople([]);
        }
        setNotice(message(error));
      });
  }

  useEffect(loadKeys, []);

  function toggleScope(scope: string, checked: boolean) {
    setChosen((current) =>
      checked ? [...new Set([...current, scope])] : current.filter((item) => item !== scope),
    );
  }

  async function mint(event: FormEvent) {
    event.preventDefault();
    if (pendingRef.current) return;
    if (!chosen.length) {
      setNotice('Elegí al menos un permiso con nombre.');
      return;
    }
    pendingRef.current = true;
    setPending(true);
    setNotice(null);
    try {
      const result = await api.adminMintToken(name, chosen, boundUserId || undefined);
      setRevealed(result.token);
      setName('');
      setChosen([]);
      setBoundUserId('');
      setTokens(await api.adminTokens());
    } catch (error) {
      setNotice(message(error));
    } finally {
      pendingRef.current = false;
      setPending(false);
    }
  }

  async function revokeToken() {
    if (!revoke || pendingRef.current) return;
    pendingRef.current = true;
    setPending(true);
    setNotice(null);
    try {
      await api.adminRevokeToken(revoke.id);
      setRevoke(null);
      setTokens(await api.adminTokens());
      setNotice('Esa clave ya no abre La Madriguera.');
    } catch (error) {
      setNotice(message(error));
    } finally {
      pendingRef.current = false;
      setPending(false);
    }
  }

  async function copyToken() {
    if (!revealed) return;
    try {
      await navigator.clipboard.writeText(revealed);
      setNotice('Copiada. Guardala en un lugar hecho para secretos.');
    } catch {
      setNotice('Acá no funcionó copiar. La clave sigue visible arriba.');
    }
  }

  if (revealed) {
    return (
      <section className="ad-section" aria-labelledby="ad-keys-heading">
        <div className="ad-section-head">
          <div>
            <p className="label">Claves de agentes</p>
            <h1 id="ad-keys-heading">Puertas chiquitas con nombre</h1>
          </div>
        </div>
        {notice ? <p className="ad-notice" aria-live="polite">{notice}</p> : null}
        <aside className="card ad-card ad-reveal" role="status">
          <p className="label">Se muestra una sola vez</p>
          <h2>Copiala ahora: La Madriguera guarda solo su huella</h2>
          <output className="ad-secret ad-token">{revealed}</output>
          <div className="ad-actions">
            <button className="ad-button ad-button-primary btn" type="button" onClick={copyToken}>Copiar la clave</button>
            <button className="ad-button btn btn-quiet" type="button" onClick={() => setRevealed(null)}>Cerrar para siempre</button>
          </div>
        </aside>
      </section>
    );
  }

  return (
    <section className="ad-section" aria-labelledby="ad-keys-heading">
      <div className="ad-section-head">
        <div>
          <p className="label">Claves de agentes</p>
          <h1 id="ad-keys-heading">Puertas chiquitas con nombre</h1>
        </div>
      </div>
      {notice ? <p className="ad-notice" aria-live="polite">{notice}</p> : null}

      <form className="card ad-card ad-form" onSubmit={mint}>
        <p className="label">Crear una clave</p>
        <Field label="Nombre de la clave" wide>
          <input value={name} required placeholder="Pantalla de la cocina" onChange={(event) => setName(event.currentTarget.value)} />
        </Field>
        <AgentTokenPersonPicker
          people={people}
          value={boundUserId}
          disabled={pending}
          onChange={setBoundUserId}
        />
        <fieldset className="ad-scopes">
          <legend>Qué puede hacer esta clave</legend>
          {scopes.map((option) => (
            <label key={option.scope}>
              <input
                type="checkbox"
                checked={chosen.includes(option.scope)}
                onChange={(event) => toggleScope(option.scope, event.currentTarget.checked)}
              />
              <span>{option.label}</span>
            </label>
          ))}
        </fieldset>
        <button className="ad-button ad-button-primary btn" type="submit" disabled={pending}>
          {pending ? 'Creando…' : 'Crear esta clave'}
        </button>
      </form>

      <div className="card ad-card">
        <p className="label">Claves existentes</p>
        <div className="ad-token-list">
          {tokens?.map((token) => (
            <article className="ad-token-row" key={token.id}>
              <div>
                <h2>{token.name}</h2>
                <ul>
                  {labelsForScopes(token.scopes, scopes).map((label) => <li key={label}>{label}</li>)}
                </ul>
                <AgentTokenBindingDisplay token={token} />
                <p>
                  creada {formatDate(token.created_at)}
                  {' · '}
                  {token.last_used_at ? `último uso ${ageAgo(token.last_used_at)}` : 'nunca usada'}
                </p>
              </div>
              {token.revoked_at ? (
                <span className="ad-state">revocada</span>
              ) : (
                <button className="ad-button btn btn-quiet btn-danger" type="button" onClick={() => setRevoke(token)}>Revocar</button>
              )}
            </article>
          ))}
          {tokens?.length === 0 ? <p className="meta ad-empty">Todavía no hay claves de agentes.</p> : null}
          {tokens === null ? <p className="meta">Abriendo la lista de claves…</p> : null}
        </div>
      </div>

      {revoke ? (
        <aside className="card ad-card ad-confirm">
          <p className="label">Confirmá la revocación</p>
          <h2>¿Cerrar la puerta de {revoke.name}?</h2>
          <p className="ad-confirm-copy">Todo lo que use esta clave es rechazado al instante.</p>
          <div className="ad-actions">
            <button className="ad-button btn btn-quiet btn-danger" type="button" disabled={pending} onClick={revokeToken}>
              {pending ? 'Revocando…' : 'Sí, revocar'}
            </button>
            <button className="ad-button btn btn-quiet" type="button" onClick={() => setRevoke(null)}>Dejarla</button>
          </div>
        </aside>
      ) : null}
    </section>
  );
}

function Field({
  label,
  wide,
  children,
}: {
  label: string;
  wide?: boolean;
  children: React.ReactNode;
}) {
  return (
    <label className={`ad-field ${wide ? 'ad-field-wide' : ''}`}>
      <span>{label}</span>
      {children}
    </label>
  );
}

export function formFrom(person: AdminPerson): PersonForm {
  return {
    name: person.name,
    username: person.username,
    glyph: person.glyph,
    role: person.role,
    birthday: person.birthday ?? '',
    blurb: person.blurb ?? '',
    sort: String(person.sort),
    pronoun: person.pronoun ?? 'her',
    called: person.called ?? '',
    secret: '',
  };
}

function blankPerson(sort: number): PersonForm {
  return {
    name: '',
    username: '',
    glyph: '✦',
    role: 'member',
    birthday: '',
    blurb: '',
    sort: String(sort),
    pronoun: 'her',
    called: '',
    secret: '',
  };
}

function blankGuest(sort: number): PersonForm {
  return {
    name: '',
    username: '',
    glyph: '🕯',
    role: 'guest',
    birthday: '',
    blurb: '',
    sort: String(sort),
    pronoun: 'her',
    called: '',
    secret: '',
  };
}

export function personDraft(form: PersonForm): AdminPersonDraft {
  return {
    name: form.name,
    username: form.username,
    glyph: form.glyph,
    role: form.role,
    birthday: form.birthday || null,
    blurb: form.blurb || null,
    sort: Number(form.sort),
    pronoun: form.pronoun,
    called: form.called.trim() || null,
  };
}

function personOrder(a: AdminPerson, b: AdminPerson): number {
  return a.sort - b.sort || a.name.localeCompare(b.name);
}

function suggestedUsername(name: string): string {
  const firstWord = name.trim().split(/\s+/)[0]?.toLowerCase() ?? '';
  return firstWord;
}

function formatDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'fecha desconocida';
  return date.toLocaleDateString('es-AR', { day: 'numeric', month: 'short', year: 'numeric' });
}

function deviceName(userAgent: string | null): string {
  if (!userAgent) return 'Dispositivo desconocido';
  const device =
    /iPad/i.test(userAgent) ? 'iPad' :
      /iPhone/i.test(userAgent) ? 'iPhone' :
        /Macintosh/i.test(userAgent) ? 'Mac' :
          /Android/i.test(userAgent) ? 'dispositivo Android' : 'dispositivo';
  const browser =
    /Edg\//i.test(userAgent) ? 'Edge' :
      /Chrome\//i.test(userAgent) ? 'Chrome' :
        /Safari\//i.test(userAgent) ? 'Safari' :
          /Firefox\//i.test(userAgent) ? 'Firefox' : 'navegador';
  return `${browser} en ${device}`;
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : 'El escritorio del Keeper no respondió.';
}
