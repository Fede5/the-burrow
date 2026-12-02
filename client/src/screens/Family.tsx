import { useEffect, useState } from 'react';
import {
  api,
  formatStudiedToday,
  isRefusal,
  type FamilyPerson,
  type Mailbox,
  type Owl,
  type Person,
  type PrayerWeek,
  type Progress,
  type WellnessDay,
} from '../api.ts';
import { kept } from '../kept.ts';
import { Masthead } from '../ui.tsx';
import { owlCornerCopy } from './Owlery.tsx';

const ORDINAL = ['el mayor', 'el segundo', 'el tercero', 'el cuarto', 'el quinto', 'el más chiquito'];

export type FamilyMailboxState =
  | { kind: 'loading' }
  | { kind: 'failed' }
  | { kind: 'ready'; mailbox: Mailbox };

export type FamilySendState =
  | { kind: 'none' }
  | { kind: 'send'; label: string }
  | { kind: 'disabled'; label: string };

export function familySendState(
  meId: string,
  personId: string,
  state: FamilyMailboxState,
): FamilySendState {
  if (personId === meId) return { kind: 'none' };
  if (state.kind === 'loading') {
    return { kind: 'disabled', label: 'El Owlery se está abriendo…' };
  }
  if (state.kind === 'failed') {
    return { kind: 'disabled', label: 'El Owlery no se pudo abrir — probá de nuevo en un rato' };
  }
  if (state.mailbox.owl && state.mailbox.owl_away) {
    return {
      kind: 'disabled',
      label: `${state.mailbox.owl.name} salió a llevar una carta — vuelve pronto`,
    };
  }
  return { kind: 'send', label: '✉ Mandar una carta' };
}

export function prayerCountWords(count: number): string {
  return `${count} ${count === 1 ? 'oración' : 'oraciones'}`;
}

export function prayersToday(week: PrayerWeek | null, personId: string): number | null {
  if (!week) return null;
  const days = week.people.find((row) => row.person === personId)?.days;
  return days?.find((entry) => entry.day === week.today)?.count ?? null;
}

export function familyLine(person: FamilyPerson, people: readonly FamilyPerson[]): string {
  if (person.role === 'admin') return 'Keeper de La Madriguera';
  const rank = people.filter((candidate) => candidate.role === 'member').indexOf(person);
  return ORDINAL[rank] ?? 'uno de los chicos';
}

export function familyOwlLine(owl: Owl & { care: NonNullable<Owl['care']> }): {
  dt: string;
  dd: string;
} {
  const status = owlCornerCopy(owl.care, owl.name).status;
  return {
    dt: owl.name,
    dd: `${status.slice(owl.name.length + 1)} · ${owl.care.flights === 1 ? '1 carta llevada' : `${owl.care.flights} cartas llevadas`}`,
  };
}

export type WellnessBaseline = {
  status: 'learning' | 'usual' | 'harder' | 'better';
  mean: number | null;
  standardDeviation: number | null;
};

export function wellnessBaseline(
  today: number | null | undefined,
  history: readonly (number | null | undefined)[],
  higherMeans: 'harder' | 'better',
): WellnessBaseline {
  const values = history
    .filter((value): value is number => typeof value === 'number' && Number.isFinite(value))
    .slice(0, 14);
  if (typeof today !== 'number' || !Number.isFinite(today) || values.length < 14) {
    return { status: 'learning', mean: null, standardDeviation: null };
  }

  const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
  const variance = values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / values.length;
  const standardDeviation = Math.sqrt(variance);
  let direction: 'higher' | 'lower' | null = null;
  if (today > mean && (standardDeviation === 0 || today >= mean + standardDeviation)) {
    direction = 'higher';
  } else if (today < mean && (standardDeviation === 0 || today <= mean - standardDeviation)) {
    direction = 'lower';
  }

  const status = direction === null
    ? 'usual'
    : direction === 'higher'
      ? higherMeans
      : higherMeans === 'harder' ? 'better' : 'harder';
  return { status, mean, standardDeviation };
}

type WellnessMetric = 'sleep' | 'activity' | 'stress';
type WellnessChip = { metric: WellnessMetric; label: string; value: string; note: string };

function stressValue(stress: string | null): number | null {
  if (stress === 'restored') return -1;
  if (stress === 'normal') return 0;
  if (stress === 'stressful') return 1;
  return null;
}

function stressLabel(stress: string): string {
  if (stress === 'restored') return 'Recuperado';
  if (stress === 'normal') return 'Tranquilo';
  if (stress === 'stressful') return 'Con más estrés';
  return stress.replaceAll('_', ' ').replace(/^./, (letter) => letter.toUpperCase());
}

function baselineNote(metric: WellnessMetric, status: WellnessBaseline['status']): string {
  if (status === 'learning') return 'aprendiendo qué es lo habitual';
  if (status === 'usual') return 'nada especial';
  if (status === 'harder') return 'un día más difícil que de costumbre';
  if (metric === 'sleep') return 'durmiendo mejor que de costumbre';
  if (metric === 'activity') return 'moviéndose mejor que de costumbre';
  return 'un día más tranquilo que de costumbre';
}

export function wellnessChips(days: readonly WellnessDay[]): {
  day: string;
  chips: WellnessChip[];
} | null {
  const ordered = [...days].sort((a, b) => b.day.localeCompare(a.day));
  const current = ordered[0];
  if (!current) return null;
  const history = ordered.slice(1);
  const chips: WellnessChip[] = [];

  if (current.sleep_score !== null) {
    const baseline = wellnessBaseline(
      current.sleep_score,
      history.map((day) => day.sleep_score),
      'better',
    );
    chips.push({
      metric: 'sleep',
      label: 'Sueño',
      value: String(current.sleep_score),
      note: baselineNote('sleep', baseline.status),
    });
  }
  if (current.activity_score !== null) {
    const baseline = wellnessBaseline(
      current.activity_score,
      history.map((day) => day.activity_score),
      'better',
    );
    chips.push({
      metric: 'activity',
      label: 'Actividad',
      value: String(current.activity_score),
      note: baselineNote('activity', baseline.status),
    });
  }
  if (current.stress !== null) {
    const baseline = wellnessBaseline(
      stressValue(current.stress),
      history.map((day) => stressValue(day.stress)),
      'harder',
    );
    chips.push({
      metric: 'stress',
      label: 'Estrés',
      value: stressLabel(current.stress),
      note: baselineNote('stress', baseline.status),
    });
  }

  return chips.length > 0 ? { day: current.day, chips } : null;
}

export function FamilyWellness({ name, days }: { name: string; days: readonly WellnessDay[] }) {
  const snapshot = wellnessChips(days);
  if (!snapshot) return null;
  const day = new Date(`${snapshot.day}T12:00:00`).toLocaleDateString('es-AR', {
    day: 'numeric',
    month: 'long',
  });

  return (
    <section className="fc-wellness" aria-label={`Bienestar de ${name} el ${day}`}>
      <p className="fc-wellness-heading">Bienestar · {day}</p>
      <ul className="fc-wellness-list">
        {snapshot.chips.map((chip) => (
          <li className="fc-wellness-chip" key={chip.metric}>
            <span>{chip.label}</span>
            <strong>{chip.value}</strong>
            <small>{chip.note}</small>
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * One card per person — the most collectible thing in here.
 *
 * A field we do not know is an em dash, never a guess.
 */
export function Family({
  me,
  go,
}: {
  me: Person;
  go: (path: string) => void;
  seenAs?: boolean;
}) {
  const [people, setPeople] = useState<FamilyPerson[]>(() => kept(() => api.people()) ?? []);
  const [progress, setProgress] = useState<Progress[]>(() => kept(() => api.progress()) ?? []);
  const [owls, setOwls] = useState<Owl[]>([]);
  const [mailboxState, setMailboxState] = useState<FamilyMailboxState>(() => {
    const box = kept(() => api.mailbox());
    return box ? { kind: 'ready', mailbox: box } : { kind: 'loading' };
  });

  useEffect(() => {
    const refused = (clear: () => void) => (error: unknown) => { if (isRefusal(error)) clear(); };
    api.people().then(setPeople).catch(refused(() => setPeople([])));
    api.progress().then(setProgress).catch(refused(() => setProgress([])));
    api.owls().then(({ owls }) => setOwls(owls)).catch(() => {});
    api.mailbox()
      .then((mailbox) => setMailboxState({ kind: 'ready', mailbox }))
      .catch((error: unknown) => setMailboxState((now) => (now.kind === 'ready' && !isRefusal(error) ? now : { kind: 'failed' })));
  }, []);

  const byId = new Map(progress.map((p) => [p.id, p]));

  return (
    <div className="touch wide">
      <Masthead title="Tarjetas de la familia" sub="una para cada uno" />
      <div className="fcards">
        {people.map((p) => {
          const prog = byId.get(p.id);
          const profilePath = `/family/${encodeURIComponent(p.slug)}`;
          const sendState = familySendState(me.id, p.id, mailboxState);
          const owl = owls.find((candidate) => candidate.user_id === p.id);
          const owlLine = owl?.care ? familyOwlLine({ ...owl, care: owl.care }) : null;
          return (
            <article className="fcard fc-card-hit" key={p.id}>
              <a
                className="fc-card-link"
                href={profilePath}
                aria-label={`Abrir la tarjeta de familia de ${p.name}`}
                onClick={(event) => {
                  event.preventDefault();
                  go(profilePath);
                }}
              />
              <div className="portrait">
                <div className="glyph">{p.glyph}</div>
              </div>
              <h3>{p.name}</h3>
              <p className="yr">{familyLine(p, people)}</p>
              <dl>
                <div><dt>Cumpleaños</dt><dd>{formatBirthday(p.birthday)}</dd></div>
                <div><dt>Versículos sabidos</dt><dd>{prog ? prog.mastered : '—'}</dd></div>
                <div><dt>Para hoy</dt><dd>{prog ? prog.due : '—'}</dd></div>
                <div>
                  <dt>Estudiado hoy</dt>
                  <dd>{prog ? formatStudiedToday(prog.studied_today).replace(' · ', ' repasos · ') : '—'}</dd>
                </div>
                {owlLine ? (
                  <div className="fc-owl-row">
                    <dt>{owlLine.dt.replace(/(\S)\(/g, '$1 (')}</dt>
                    <dd>{owlLine.dd}</dd>
                  </div>
                ) : null}
              </dl>
              <FamilyWellness name={p.name} days={p.wellness ?? []} />
              {sendState.kind === 'disabled' ? (
                  <button className="fc-send fc-waiting" type="button" disabled>
                    {sendState.label}
                  </button>
              ) : sendState.kind === 'send' ? (
                  <button
                    className="fc-send"
                    type="button"
                    onClick={(event) => {
                      event.stopPropagation();
                      go(`/owlery?to=${encodeURIComponent(p.id)}`);
                    }}
                  >
                    {sendState.label}
                  </button>
              ) : null}
            </article>
          );
        })}
      </div>
    </div>
  );
}

export function formatBirthday(b: string | null | undefined): string {
  if (!b) return '—';
  const d = new Date(`${b}T12:00:00`);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('es-AR', { day: 'numeric', month: 'long' });
}
