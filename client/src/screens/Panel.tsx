import type { RefObject } from 'react';
import {
  type TellyPanelBlock,
  type CopyworkPanelAssignment,
  type DevotionsPanelBlock,
  type GroceryPanelBlock,
  type GroceryPanelState,
} from '../api.ts';
import { plural } from '../ui.tsx';
import { WallPage } from '../wall/WallPage.tsx';

export function TellyPanelSection({ block }: { block: TellyPanelBlock | null }) {
  if (!block) return null;
  const connected = block.plex.configured && block.plex.reachable;
  return (
    <section className="telly-panel" aria-label="La Tele">
      <h2>La Tele</h2>
      {!connected || block.playing.length === 0 ? <p>{block.line}</p> : (
        <ul>
          {block.playing.map((row, index) => (
            <li key={`${row.device}:${index}`}>
              {row.device} · {row.title}
              {row.warning ? <> <span className="telly-warning" role="status">
                {row.remaining_minutes == null ? 'Casi se acaba el tiempo'
                  : row.remaining_minutes <= 0 ? 'Se acabó el tiempo'
                  : `faltan ${plural(row.remaining_minutes, 'minuto')}`}
              </span></> : null}
              {' · '}{row.label}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function QuillPanelRows({
  assignments,
}: {
  assignments: CopyworkPanelAssignment[];
}) {
  if (assignments.length === 0) return null;
  return (
    <section className="quill-panel" aria-label="Tareas de la Pluma">
      <p className="label">La Pluma</p>
      {assignments.map((assignment) => (
        <div className="quill-panel-row" key={assignment.id}>
          <span aria-hidden="true">{assignment.glyph}</span>
          <span>
            {assignment.name} · La Pluma · {assignment.reps_done} de{' '}
            {assignment.reps_assigned}
          </span>
        </div>
      ))}
    </section>
  );
}

export function BreadPanelSection({ bread }: { bread: DevotionsPanelBlock | null }) {
  if (!bread) return null;
  return (
    <section className="bread-panel" aria-label="La lectura de hoy">
      <p className="label">La lectura de hoy · {bread.plan}</p>
      <p className="bread-panel-line">{bread.display}</p>
      <p className="bread-panel-day">día {bread.day} de {bread.of}</p>
    </section>
  );
}

type PanelGroceryAddDeps = {
  add: (name: string) => Promise<unknown>;
  refresh: () => Promise<GroceryPanelState>;
  clear: () => void;
  focus: () => void;
  apply: (state: GroceryPanelState) => void;
  reportRefreshFailure: (message: string) => void;
};

export async function runPanelGroceryAdd(
  rawName: string,
  deps: PanelGroceryAddDeps,
): Promise<boolean> {
  const name = rawName.trim().replace(/\s+/g, ' ');
  if (!name) return false;
  await deps.add(name);
  deps.clear();
  deps.focus();
  try {
    deps.apply(await deps.refresh());
  } catch {
    deps.reportRefreshFailure(
      'Se agregó, pero no se pudo actualizar la lista de compras.',
    );
  }
  return true;
}

export function GroceryPanelSection({
  block,
  state,
  draft,
  busy,
  problem,
  inputRef,
  onDraftChange,
  onSubmit,
  className,
}: {
  /** A host's own class beside `panel-groceries` (THE DAY's pane adds `wall-groceries`). */
  className?: string;
  block: GroceryPanelBlock | null;
  state: GroceryPanelState | null;
  draft: string;
  busy: boolean;
  problem: string;
  inputRef: RefObject<HTMLInputElement | null>;
  onDraftChange: (value: string) => void;
  onSubmit: () => void;
}) {
  const needs = state?.needs ?? block?.needs ?? 0;
  return (
    <section className={className ? `panel-groceries ${className}` : 'panel-groceries'} aria-label="Compras">
      <p className="label">Compras · faltan {needs}</p>
      <div className="stack" style={{ marginTop: 20 }}>
        {state === null && !problem ? (
          <p className="meta">Mirando la lista de compras…</p>
        ) : state === null ? null : state.items.length === 0 ? (
          <p className="meta">No falta nada por ahora.</p>
        ) : state.items.map((item) => (
          <div className="row" key={item.id}>
            <span className="grow name">{item.name}</span>
            {item.qty_note ? <span className="meta">{item.qty_note}</span> : null}
          </div>
        ))}
      </div>
      {problem ? <p className="meta" role="alert">{problem}</p> : null}
      <form
        className="row"
        aria-busy={busy}
        style={{ marginTop: 24 }}
        onSubmit={(event) => {
          event.preventDefault();
          onSubmit();
        }}
      >
        <input
          ref={inputRef}
          className="grow"
          name="grocery-item"
          aria-label="Agregar algo a la lista de compras"
          autoComplete="off"
          placeholder="Escribí algo y apretá Enter"
          required
          readOnly={busy}
          value={draft}
          style={{
            padding: '12px 14px',
            backgroundColor: 'var(--surface)',
            border: 'var(--border) solid var(--line)',
            borderRadius: 'var(--radius-sm)',
            color: 'var(--ink)',
            fontFamily: 'var(--body)',
            fontSize: 20,
          }}
          onChange={(event) => {
            const value = event.currentTarget.value;
            onDraftChange(value);
          }}
        />
      </form>
    </section>
  );
}

/**
 * The kitchen wall: the 1920 by 1080 home board and the doors behind it, read
 * from across the room and asking nobody who they are.
 */
export function Panel() {
  return <WallPage />;
}
