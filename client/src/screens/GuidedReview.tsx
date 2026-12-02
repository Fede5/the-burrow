import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { type GuidedTask, type GuidedView } from '../api.ts';
import { guidedCardsHref, guidedCommand, guidedFeedback, guidedInstruction, guidedTarget, saveGuided, type GuidedAction, type GuidedCommand } from '../guided-review.ts';
import { ReviewMasthead } from './Review.tsx';

export function GuidedLoadError({ onLeave, onRetry }: { onLeave: () => void; onRetry: () => void }) {
  return <div className="app guided-review"><div className="inner guided-inner">
    <ReviewMasthead onLeave={onLeave} sub="abriendo el libro" />
    <p role="alert">No se pudo cargar tu práctica guardada.</p>
    <button className="guided-button" type="button" onClick={onRetry}>Probar de nuevo</button>
  </div></div>;
}

export function GuidedReview({ initial, allowance, deckId, hasCards, onLeave, onModeChanged }: {
  initial: GuidedView; allowance: number; deckId?: string; hasCards: boolean; onLeave: () => void; onModeChanged: () => void;
}) {
  const [view, setView] = useState(initial);
  const [opening, setOpening] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const pending = useRef<GuidedCommand | null>(null);
  const flight = useRef(false);
  const alive = useRef(true);
  const heading = useRef<HTMLHeadingElement>(null);
  const errorRef = useRef<HTMLDivElement>(null);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  useEffect(() => { void send(guidedCommand(initial, 'resume')); }, []);
  useEffect(() => { if (error) errorRef.current?.focus(); else heading.current?.focus(); }, [view, error]);

  async function send(command: GuidedCommand) {
    if (flight.current) return;
    flight.current = true;
    pending.current = command;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const result = await saveGuided(command, deckId);
      if (!alive.current) return;
      pending.current = null;
      if (!result.view) { onModeChanged(); return; }
      setView(result.view);
      setOpening(false);
      if (result.changedElsewhere) setNotice('La tarea guardada cambió. Acá está cómo quedó.');
    } catch {
      if (alive.current) setError('No se pudo confirmar ese guardado. Probá de nuevo para revisar y guardar este paso.');
    } finally {
      flight.current = false;
      if (alive.current) setBusy(false);
    }
  }

  return <GuidedPractice view={view} opening={opening} busy={busy} error={error} notice={notice} heading={heading} errorRef={errorRef}
    allowance={allowance} deckId={deckId} hasCards={hasCards} onLeave={onLeave}
    onAction={action => { if (!pending.current) void send(guidedCommand(view, action)); }}
    onRetry={() => { if (pending.current) void send(pending.current); }} />;
}

export function GuidedPassage({ task }: { task: GuidedTask }) {
  if (task.kind === 'recall' && !task.showWords) {
    return <p className="guided-recall-space">Decí el pasaje en voz alta y después dalo vuelta para comprobar.</p>;
  }
  const target = guidedTarget(task);
  return <p className="guided-scripture">{task.tokens.map((token, index) => {
    const position = token.word === null ? 'visible' : task.positions[token.word];
    if (position !== 'visible' && token.word !== null) {
      const letter = position === 'first-letter' ? [...token.text][0] : null;
      if (task.kind === 'supported' && letter) return letter;
      return <span key={index} className="guided-blank" role="img"
        aria-label={letter ? `Palabra que falta, primera letra ${letter}` : 'Palabra que falta'}>{letter ?? '\u00a0\u00a0\u00a0\u00a0'}</span>;
    }
    return target && token.word !== null && token.word >= target.start && token.word < target.end
      ? <span key={index} className="guided-answer-word">{token.text}</span> : token.text;
  })}</p>;
}

export function GuidedPractice({ view, allowance, opening = false, busy, error, notice, heading, errorRef, deckId, hasCards, onLeave, onAction, onRetry }: {
  view: GuidedView; busy: boolean; error: string; notice: string;
  opening?: boolean;
  allowance: number;
  heading?: RefObject<HTMLHeadingElement | null>; errorRef?: RefObject<HTMLDivElement | null>;
  deckId?: string; hasCards: boolean; onLeave: () => void;
  onAction: (action: GuidedAction) => void; onRetry: () => void;
}) {
  const task = view.task;
  const stopped = view.finished || !task;
  const minutes = `${allowance} ${allowance === 1 ? 'minuto' : 'minutos'}`;
  const label = task?.kind === 'recall' ? 'Recordar sin ayuda' : task?.kind === 'supported' ? 'Práctica con primeras letras' : 'Aprendizaje guiado';
  const button = (text: string, action: GuidedAction, outline = false): ReactNode =>
    <button type="button" className={`guided-button${outline ? ' guided-outline' : ''}`} disabled={busy || !!error}
      onClick={event => { if (event.detail < 2) onAction(action); }}>{text}</button>;
  return <div className="app guided-review"><div className="weave" /><div className="inner guided-inner">
    <ReviewMasthead onLeave={onLeave} sub="Un poco de Escritura, aprendida juntos." />
    <section aria-label="Práctica de Escritura" aria-busy={busy || (opening && !error)}>
      <div className="guided-session-line"><span>{label} · unos {minutes}</span>
        <span>{Math.floor(view.spentMs / 60000)} de {minutes} usados</span></div>
      {opening ? <p className="guided-status" role="status">Abriendo tu práctica…</p> : stopped ? <>
        <article className="guided-card">
          <p className="guided-reference">Un pasito dado</p>
          <h2 className="guided-summary-heading" tabIndex={-1} ref={heading}>Un buen lugar para parar.</h2>
          <p className="guided-summary-copy">{view.stop?.reason === 'ten minutes done' ? `Unos ${minutes} es un buen momento para hacer una pausa.`
            : view.stop?.reason === 'nothing ready' ? 'Todo lo que estaba listo para hoy está hecho. Mañana se abre más.'
              : view.finished ? 'Podés parar mientras el trabajo todavía se siente llevadero.' : 'Por ahora no hay nada listo para seguir practicando.'}</p>
          {view.finished ? <p>Terminado por ahora</p> : !view.stop ? <p>No hay tarea actual</p> : null}
          {view.stop && view.stop.unservedDueRecalls > 0 ? <p>{view.stop.unservedDueRecalls} {view.stop.unservedDueRecalls === 1 ? 'pasaje' : 'pasajes'} todavía esperando una prueba de memoria.</p> : null}
          <p className="guided-small-copy">Tu lugar quedó guardado. Podés volver a él.</p>
        </article>
        <div className="guided-actions">
          {view.finished ? button('Retomar', 'resume') : !view.stop ? button('Cargar la tarea actual', 'resume') : null}
          <button className="guided-button guided-outline" type="button" onClick={onLeave}>Volver a La Madriguera</button>
        </div>
      </> : <>
        {task.kind === 'supported' ? <p className="guided-context">Las primeras letras están para ayudarte.</p> : null}
        <article className="guided-card" aria-labelledby="guided-step-heading">
          <p className="guided-reference">{task.reference}</p>
          <h2 id="guided-step-heading" className="guided-instruction" tabIndex={-1} ref={heading}>{guidedInstruction(task)}</h2>
          {task.cue && task.kind === 'target' && task.phase === 'question' ? <p className="guided-support-label">Las primeras letras están para ayudarte.</p> : null}
          <GuidedPassage task={task} />
        </article>
        <div className="guided-actions">
          {task.phase === 'feedback' ? button('Continuar', 'continue')
            : task.kind === 'read' ? button('Listo para probar', 'ready')
              : task.phase === 'question' ? <>{button('Mostrar la respuesta', 'reveal')}{button(task.kind === 'recall' ? 'Leer con ayuda' : 'Ayudame', 'help', true)}</>
                : <>{button(task.kind === 'recall' ? 'Me acordé' : 'Lo dije', 'success')}
                  {button(task.kind === 'recall' ? 'Necesité ayuda' : 'Me equivoqué', 'miss', true)}</>}
        </div>
        {task.phase === 'feedback' ? <p className="guided-feedback" role="status">{guidedFeedback(task)}</p> : null}
        <button className="guided-text-button guided-finish" type="button" disabled={busy || !!error} onClick={() => onAction('finish')}>Terminar por ahora</button>
      </>}
      {busy && !opening ? <p className="guided-status" role="status">Guardando tu lugar…</p> : null}
      {notice ? <p className="guided-status" role="status">{notice}</p> : null}
      {error ? <div className="guided-error" role="alert" tabIndex={-1} ref={errorRef}>
        <p>{error}</p><button className="guided-button guided-outline" type="button" disabled={busy} onClick={onRetry}>Probar de nuevo</button>
      </div> : null}
      {hasCards ? <a className="guided-text-button" href={guidedCardsHref(deckId)}>Estudiar tarjetas</a> : null}
    </section>
    <p className="guided-footer">Un pasito alcanza por hoy.</p>
  </div></div>;
}
