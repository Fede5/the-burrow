import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  api,
  type StudyBrowse,
  type StudyDeckRef,
  type StudyFaceText,
  type StudyNoteType,
  type StudyPictureChoice,
  type StudyPictureStatus,
  type StudyPile,
  type StudySavedVerse,
} from '../../api.ts';
import { kept } from '../../kept.ts';
import { AddCard } from './AddCard.tsx';
import { mediaPath } from './CardFace.tsx';
import { goTo, REMEMBRALL_PATHS } from './paths.ts';
import {
  addCard,
  cardsOf,
  changeCard,
  deleteCard,
  fromPile,
  GROUPS,
  pickProblem,
  pickSpan,
  pileKey,
  problemOf,
  setPicture,
  spanPicks,
  spanWords,
  toPile,
  wholeNote,
  wordOf,
  type Draft,
  type PileCard,
  type Word,
} from './pile-edit.ts';

/**
 * Add a verse (P8c; ISA F5): the pile the Burrow builds for a pasted verse, shown card by
 * card for the adder to change before Save. The screen halves of ISC-58 to ISC-61:
 *
 * - every card can be deleted, a cloze card's hidden words changed with the word picker, and a card
 *   added (ISC-58); a blank is picked word by word, so it can never split a word (ISC-56);
 * - what the cards show is the server's own faces for exactly the pile on screen, and Save is
 *   offered only while the faces on screen are that pile's, so the saved pile is the shown one (ISC-59);
 * - nothing here is in a deck number or a study queue until Save, and the screen says so (ISC-60);
 * - the whole-verse card's painted picture is offered with Accept, Repaint and Remove (ISC-61).
 *
 * A deck that is not a verses deck takes Anki's Add instead (AddCard.tsx, ISC-64). Meaning questions
 * are drafted at Save and wait for a parent (MeaningApproval.tsx).
 */

/** Browse with Anki's three note types, as the server sends it (GET /study/browse, ISC-64). */
type BrowseWithTypes = StudyBrowse & { note_types?: StudyNoteType[] };

// ── what the screen says ──────────────────────────────────────────────────────

export const NOT_SAVED_LINE = 'Nada de esta pila cuenta en un mazo ni entra en la cola de estudio hasta que toques Guardar.';
export const SHARED_LINE = 'Ahora son tarjetas compartidas. Solo un padre las cambia o las borra, desde Explorar.';

export const PICTURE_WORDS: Record<StudyPictureChoice, string> = { accept: 'Aceptar', repaint: 'Repintar', remove: 'Quitar' };

/** Why there is no painting, when there is none. */
export const PICTURE_STATUS: Partial<Record<StudyPictureStatus, string>> = {
  parents_only: 'Pedir una imagen pintada le toca a un padre. Guardá sin imagen, o pedísela a Papá o Mamá.',
  cap: 'La casa ya pintó todo lo que podía hoy. Repintá mañana, o guardá sin imagen.',
  unavailable: 'El pintor no está configurado. Guardá sin imagen.',
  failed: 'La pintura no llegó. Repintá para intentar de nuevo.',
  declined: 'El pintor no quiso pintar este versículo. Repintá para intentar de nuevo, o guardá sin imagen.',
};

const CARD_LABEL: Record<PileCard['kind'], string> = { cloze: 'Huecos', whole: 'Versículo entero', whole_reverse: 'Versículo entero, al revés', reversed: 'Al revés' };

// ── faces ─────────────────────────────────────────────────────────────────────

const MEDIA = /\[(img|sound):([0-9a-f]{64})\]/g;

/** A face as text (study/import.ts `faceText`), as elements: line breaks, pictures, the blank in bold. */
export function faceNodes(text: string, keyPrefix: string): ReactNode[] {
  const out: ReactNode[] = [];
  text.split('\n').forEach((line, li) => {
    if (li > 0) out.push(<br key={`${keyPrefix}.br${li}`} />);
    let at = 0;
    for (const m of line.matchAll(MEDIA)) {
      if (m.index! > at) out.push(...blanks(line.slice(at, m.index), `${keyPrefix}.${li}.${at}`));
      out.push(
        m[1] === 'img' ? (
          <img key={`${keyPrefix}.${li}.m${m.index}`} className="pe-pic" src={mediaPath(m[2]!)} alt="La imagen pintada" />
        ) : (
          <audio key={`${keyPrefix}.${li}.m${m.index}`} controls preload="none" src={mediaPath(m[2]!)} />
        ),
      );
      at = m.index! + m[0].length;
    }
    if (at < line.length) out.push(...blanks(line.slice(at), `${keyPrefix}.${li}.${at}`));
  });
  return out;
}

/** Text with Anki's `[...]` blank marker in bold, never by colour alone. */
function blanks(text: string, key: string): ReactNode[] {
  return text.split('[...]').flatMap((part, i) => (i === 0 ? [part] : [<b key={`${key}.b${i}`} className="cloze">[...]</b>, part])).filter((n) => n !== '');
}

/** A card's two sides as Anki shows them: the back repeats the front above its answer line. */
export function MiniFaces({ face, at }: { face: StudyFaceText; at: string }) {
  const answer = face.back.startsWith(`${face.front}\n`) ? face.back.slice(face.front.length + 1) : null;
  return (
    <div className="ak-mini">
      <div className="ak-mini-front">{faceNodes(face.front, `${at}f`)}</div>
      <div className="ak-mini-back">
        {answer === null ? (
          faceNodes(face.back, `${at}b`)
        ) : (
          <>
            {faceNodes(face.front, `${at}q`)}
            <hr />
            {faceNodes(answer, `${at}a`)}
          </>
        )}
      </div>
    </div>
  );
}

// ── the editor ────────────────────────────────────────────────────────────────

/** The painting on the whole-verse card, and what the adder did with it (ISC-61). */
export type Picture = { status: StudyPictureStatus; media: string | null; state: 'offered' | 'accepted' | 'removed'; choices: StudyPictureChoice[] };
export type Built = { reference: string; text: string; words: Word[] };
/** The word picker, open on one card (`card`) or on a new card (`card` null). */
export type Picking = { card: Pick<PileCard, 'key' | 'note' | 'ord'> | null; picks: number[] };
type Busy = 'build' | 'paint' | 'save' | 'meaning' | null;

export type PileEditorViewProps = {
  deck: StudyDeckRef;
  parent: boolean;
  reference: string;
  text: string;
  pasteOpen: boolean;
  confirmRebuild: boolean;
  built: Built | null;
  draft: Draft | null;
  /** The server's faces for the pile on screen; null while they are being fetched for an edit. */
  faces: StudyFaceText[][] | null;
  picture: Picture;
  picking: Picking | null;
  gone: { what: string } | null;
  busy: Busy;
  problem: string | null;
  saved: StudySavedVerse | null;
  meaningAsked: StudySavedVerse['meaning'] | null;
  decks: string;
  onReference: (v: string) => void;
  onText: (v: string) => void;
  onBuild: () => void;
  onKeepEdits: () => void;
  onPasteOpen: (open: boolean) => void;
  onDelete: (card: PileCard) => void;
  onUndoDelete: () => void;
  onPick: (card: PileCard | null) => void;
  onToggleWord: (i: number) => void;
  onPickDone: () => void;
  onPickCancel: () => void;
  onPicture: (choice: StudyPictureChoice) => void;
  onSave: () => void;
  onRetry: () => void;
  onDraftAgain: () => void;
  onAnother: () => void;
  onDecks: (e: { preventDefault(): void }) => void;
  go: (to: string) => void;
};

function Picker({ words, picks, label, onToggle }: { words: Word[]; picks: number[]; label: string; onToggle: (i: number) => void }) {
  const problem = picks.length ? pickProblem(words, picks) : null;
  return (
    <>
      <div className="pe-label">{label}</div>
      <div className="pe-words" role="group" aria-label="Palabras para ocultar">
        {words.map((w, i) =>
          w.core ? (
            <button key={i} type="button" className="pe-word" data-word={i} aria-pressed={picks.includes(i)} onClick={() => onToggle(i)}>
              {w.core}
            </button>
          ) : null,
        )}
      </div>
      {picks.length > 0 && !problem && (
        <p className="pe-preview">
          <span className="pe-label">Oculta</span>
          <b className="cloze">{spanWords(words, pickSpan(picks))}</b>
        </p>
      )}
      {problem && <p className="pe-warn" role="status">{problem}</p>}
    </>
  );
}

function PictureBox(p: { picture: Picture; parent: boolean; busy: Busy; onPicture: (c: StudyPictureChoice) => void }) {
  const { picture } = p;
  const has = picture.media !== null && picture.state !== 'removed';
  const tag = picture.state === 'removed' ? 'Quitada' : !has ? 'Sin imagen' : picture.state === 'accepted' ? 'Aceptada' : 'Ofrecida';
  const why = picture.state === 'removed' ? 'Este versículo no tiene imagen. Repintar hace una nueva.' : !has ? PICTURE_STATUS[picture.status] ?? 'Todavía no hay imagen.' : 'Se ve en la tarjeta del versículo entero.';
  const offered = (c: StudyPictureChoice) => picture.choices.includes(c);
  const canPaint = picture.status !== 'parents_only';
  return (
    <div className="pe-picture">
      <div className="pe-picture-top">
        <span className="pe-label">Imagen</span>
        <span className={`ak-tag${picture.state === 'accepted' && has ? ' ok' : has ? ' draft' : ''}`}>{tag}</span>
      </div>
      {has ? <img className="pe-pic" src={mediaPath(picture.media!)} alt="La imagen pintada" /> : <div className="pe-nopic">Sin imagen</div>}
      <p className="meta">{why}</p>
      {picture.choices.length > 0 && (
        <div className="pe-three" role="group" aria-label="La imagen">
          {offered('accept') && (
            <button className="ak-btn" type="button" aria-pressed={picture.state === 'accepted' && has} disabled={!has || p.busy !== null} onClick={() => p.onPicture('accept')}>
              {picture.state === 'accepted' && has ? 'Aceptada' : PICTURE_WORDS.accept}
            </button>
          )}
          {offered('repaint') && (
            <button className="ak-btn" type="button" disabled={!canPaint || p.busy !== null} onClick={() => p.onPicture('repaint')}>
              {p.busy === 'paint' ? 'Pintando' : PICTURE_WORDS.repaint}
            </button>
          )}
          {offered('remove') && (
            <button className="ak-btn quiet" type="button" disabled={!has || p.busy !== null} onClick={() => p.onPicture('remove')}>
              {PICTURE_WORDS.remove}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function CardItem(p: PileEditorViewProps & { card: PileCard; n: number; words: Word[] }) {
  const { card, faces } = p;
  const face = faces?.[card.at]?.[card.ord] ?? null;
  const open = p.picking?.card?.key === card.key;
  return (
    <li className="pe-card" data-card={card.key}>
      <div className="pe-card-head">
        <span className="pe-n">Tarjeta {p.n}</span>
        <span className="ak-tag">{CARD_LABEL[card.kind]}</span>
        {card.changed && <span className="ak-tag">Cambiada</span>}
        {card.added && <span className="ak-tag">Agregada por vos</span>}
      </div>
      {card.kind === 'cloze' ? (
        <>
          <p className="pe-front">{face ? faceNodes(face.front.split('\n').slice(-1)[0] ?? '', `${card.key}f`) : 'Actualizando la tarjeta'}</p>
          <p className="pe-hides">
            Oculta: <b>{spanWords(p.words, card.span!)}</b>
          </p>
        </>
      ) : face ? (
        <MiniFaces face={face} at={card.key} />
      ) : (
        <p className="pe-front">Actualizando la tarjeta</p>
      )}
      {card.kind === 'whole' && <PictureBox picture={p.picture} parent={p.parent} busy={p.busy} onPicture={p.onPicture} />}
      {open ? (
        <div className="pe-picker">
          <Picker words={p.words} picks={p.picking!.picks} label="Tocá las palabras que oculta esta tarjeta" onToggle={p.onToggleWord} />
          <div className="pe-actions">
            <button className="ak-btn primary" type="button" disabled={pickProblem(p.words, p.picking!.picks) !== null} onClick={p.onPickDone}>Listo</button>
            <button className="ak-btn quiet" type="button" onClick={p.onPickCancel}>Cancelar</button>
          </div>
        </div>
      ) : (
        <div className="pe-actions">
          {card.kind === 'cloze' && (
            <button className="ak-btn" type="button" onClick={() => p.onPick(card)}>Cambiar lo que oculta</button>
          )}
          <button className="ak-btn quiet" type="button" onClick={() => p.onDelete(card)}>
            {card.kind === 'whole' && cardsOf(p.draft!).some((c) => c.note === card.note && c.ord === 1) ? 'Borrar, con su reverso' : 'Borrar'}
          </button>
        </div>
      )}
    </li>
  );
}

export function PileEditorView(p: PileEditorViewProps) {
  const { built, draft, saved } = p;
  const cards = draft ? cardsOf(draft) : [];
  const fresh = p.faces !== null;
  const changed = cards.filter((c) => c.changed).length;
  const added = cards.filter((c) => c.added).length;

  const paste =
    !built || p.pasteOpen ? (
      <section className="card pe-paste" aria-label="El versículo">
        <div>
          <span className="pe-label">Mazo</span>
          <span className="pe-deck">{p.deck.name}</span>
        </div>
        <div>
          <label className="pe-label" htmlFor="pe-ref">Cita</label>
          <input className="ak-input wide" id="pe-ref" autoComplete="off" value={p.reference} onChange={(e) => p.onReference(e.target.value)} />
        </div>
        <div>
          <label className="pe-label" htmlFor="pe-text">Texto</label>
          <textarea className="ak-input" id="pe-text" rows={4} value={p.text} onChange={(e) => p.onText(e.target.value)} />
        </div>
        {p.confirmRebuild ? (
          <div className="pe-confirm" role="group" aria-label="Armar la pila de nuevo">
            <p>¿Armar la pila de nuevo? Se pierden tus cambios en ella.</p>
            <div className="pe-actions">
              <button className="ak-btn primary" type="button" onClick={p.onBuild}>Armar de nuevo</button>
              <button className="ak-btn quiet" type="button" onClick={p.onKeepEdits}>Dejar mis cambios</button>
            </div>
          </div>
        ) : (
          <div className="pe-paste-foot">
            <p className="meta">{built ? 'Armar de nuevo empieza la pila otra vez.' : 'La Madriguera arma la pila a la manera de Versículos de la Familia.'}</p>
            {built && <button className="ak-btn quiet" type="button" onClick={() => p.onPasteOpen(false)}>Cancelar</button>}
            <button className="ak-btn primary" type="button" disabled={p.busy !== null} onClick={p.onBuild}>
              {p.busy === 'build' ? 'Armando' : built ? 'Armar de nuevo' : 'Armar la pila'}
            </button>
          </div>
        )}
      </section>
    ) : (
      <section className="card pe-paste" aria-label="El versículo">
        <div className="pe-verse-top">
          <p className="pe-verse-ref">{built.reference}</p>
          <span className="pe-deck-sm">{p.deck.name}</span>
        </div>
        <p className="pe-verse-text">{built.text}</p>
        {!saved && (
          <div className="pe-paste-foot">
            <button className="ak-btn quiet" type="button" onClick={() => p.onPasteOpen(true)}>Cambiar el versículo</button>
          </div>
        )}
      </section>
    );

  const problem = p.problem && (
    <p className="pe-warn" role="alert">
      {p.problem}{' '}
      {!fresh && built && (
        <button className="ak-link" type="button" onClick={p.onRetry}>Intentá de nuevo</button>
      )}
    </p>
  );

  if (!built || !draft) {
    return (
      <section className="ak-add-screen" aria-label="Agregar un versículo">
        <Head deck={p.deck} decks={p.decks} onDecks={p.onDecks} />
        {paste}
        {problem}
        <div className="pe-pilehead">
          <h2>La pila</h2>
          <span className="ak-tag pe-tag-ground">Todavía sin armar</span>
        </div>
        <p className="pe-pilenote">Tocá Armar la pila para ver las tarjetas: tarjetas de huecos en pasadas, palabras sueltas y después frases, una tarjeta del versículo entero con una imagen pintada, y tarjetas al revés.</p>
      </section>
    );
  }

  let n = 0;
  const groups = GROUPS.map((g) => {
    const list = cards.filter((c) => c.group === g.id);
    if (!list.length) return null;
    return (
      <details className="card pe-group" key={g.id} open>
        <summary>
          <span className="pe-sum-title">{g.title}</span>
          <span className="pe-sum-n">{list.length} {list.length === 1 ? 'tarjeta' : 'tarjetas'}</span>
        </summary>
        <p className="pe-group-why">{g.why}</p>
        <ol className={`pe-cards${g.id === 'words' || g.id === 'phrases' ? ' cols' : ''}`}>
          {list.map((card) => {
            n += 1;
            return <CardItem key={card.key} {...p} card={card} n={n} words={built.words} />;
          })}
        </ol>
      </details>
    );
  });

  const total = cards.length;
  const meaning = saved && (p.meaningAsked ?? saved.meaning);

  return (
    <section className={`ak-add-screen${saved ? ' is-saved' : ''}`} aria-label="Agregar un versículo">
      <Head deck={p.deck} decks={p.decks} onDecks={p.onDecks} />
      {paste}
      <div className="pe-pilehead">
        <h2>La pila</h2>
        <span className="pe-pilecount"><b>{total}</b> {total === 1 ? 'tarjeta' : 'tarjetas'}</span>
        <span className={`ak-tag pe-tag-ground ${saved ? 'ok' : 'draft'}`}>{saved ? 'Guardada' : 'Sin guardar'}</span>
      </div>
      <p className="pe-pilenote">{saved ? SHARED_LINE : NOT_SAVED_LINE}</p>
      {p.gone && !saved && (
        <p className="pe-gone" role="status">
          Tarjeta borrada{p.gone.what ? ` (ocultaba “${p.gone.what}”)` : ''}.{' '}
          <button className="ak-link" type="button" onClick={p.onUndoDelete}>Deshacer</button>
        </p>
      )}
      {saved ? null : groups}
      {!saved && (
        <section className="card pe-add" aria-labelledby="pe-add-title">
          <h2 id="pe-add-title">Agregar una tarjeta</h2>
          {p.picking && p.picking.card === null ? (
            <div className="pe-picker">
              <Picker words={built.words} picks={p.picking.picks} label="Texto: tocá las palabras que oculta la tarjeta nueva" onToggle={p.onToggleWord} />
              <div className="pe-actions">
                <button className="ak-btn primary" type="button" disabled={pickProblem(built.words, p.picking.picks) !== null} onClick={p.onPickDone}>Agregar</button>
                <button className="ak-btn quiet" type="button" onClick={p.onPickCancel}>Cerrar</button>
              </div>
            </div>
          ) : (
            <div className="pe-add-foot">
              <p className="meta">Una tarjeta de huecos propia, que esconde las palabras que toques. Se suma a este mazo.</p>
              <button className="ak-btn" type="button" onClick={() => p.onPick(null)}>Agregar una tarjeta</button>
            </div>
          )}
        </section>
      )}
      {meaning && (
        <section className="card pe-meaning" aria-label="Significado">
          {meaning.drafts.length > 0 ? (
            <p>
              Significado: {meaning.drafts.length === 1 ? 'hay 1 pregunta redactada' : `hay ${meaning.drafts.length} preguntas redactadas`} para {saved.verse.reference}.
              <span className="meta">Esperan que un padre las apruebe, y no están en esta pila.</span>
            </p>
          ) : (
            <p>
              Significado: no se redactó ninguna pregunta para {saved.verse.reference}.
              <span className="meta">{p.parent ? 'Redactar de nuevo le pide a la Madriguera una vez más.' : 'Papá o Mamá pueden pedirlas de nuevo.'}</span>
            </p>
          )}
          {meaning.drafts.length > 0 ? (
            <a className="ak-btn" href={REMEMBRALL_PATHS.waiting(p.deck.slug)} onClick={goTo(p.go, REMEMBRALL_PATHS.waiting(p.deck.slug))}>Esperando a un padre</a>
          ) : (
            p.parent && (
              <button className="ak-btn" type="button" disabled={p.busy !== null} onClick={p.onDraftAgain}>Redactar de nuevo</button>
            )
          )}
        </section>
      )}
      {problem && built && <div className="pe-problem">{problem}</div>}
      <div className="ak-bar pe-savebar-wrap">
        {saved ? (
          <div className="pe-savebar">
            <p className="pe-saved">
              Guardado. {total} {total === 1 ? 'tarjeta agregada' : 'tarjetas agregadas'} a {p.deck.name}, tal cual se ven. {saved.verse.reference} es el versículo {saved.verse.position + 1} en{' '}
              <a href={REMEMBRALL_PATHS.order(p.deck.slug)} onClick={goTo(p.go, REMEMBRALL_PATHS.order(p.deck.slug))}>Orden de los versículos</a>; sus tarjetas entran como tarjetas nuevas cuando la familia llegue a él.
            </p>
            <div className="pe-savebtns">
              <button className="ak-btn" type="button" onClick={p.onAnother}>Agregar otro versículo</button>
            </div>
          </div>
        ) : (
          <div className="pe-savebar">
            <p className="pe-savecount">
              <b>{total}</b> {total === 1 ? 'tarjeta' : 'tarjetas'} · sin guardar
              <span className="pe-changes">Cambiaste {changed}, borraste {draft.deleted}, agregaste {added}.</span>
            </p>
            <div className="pe-savebtns">
              <button className="ak-btn primary" type="button" disabled={!fresh || total === 0 || p.busy !== null} onClick={p.onSave}>
                {p.busy === 'save' ? 'Guardando' : 'Guardar'}
              </button>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}

function Head({ deck, decks, onDecks }: { deck: StudyDeckRef; decks: string; onDecks: (e: { preventDefault(): void }) => void }) {
  return (
    <header className="pe-head">
      <p className="pe-crumbs">
        <a href={decks} onClick={onDecks}>Mazos</a> · {deck.name}
      </p>
      <h1>Agregar un versículo</h1>
      <p className="pe-lede">Pegá una cita y sus palabras. La Madriguera arma la pila a la manera de Versículos de la Familia. Cambiá lo que quieras y después tocá Guardar.</p>
    </header>
  );
}

const NO_PICTURE: Picture = { status: 'not_asked', media: null, state: 'offered', choices: [] };

function pictureOf(r: StudyPile['picture']): Picture {
  return { status: r.status, media: r.media_id, state: 'offered', choices: r.choices };
}

export function VerseAdder({ deck, parent, go }: { deck: StudyDeckRef; parent: boolean; go: (to: string) => void }) {
  const [reference, setReference] = useState('');
  const [text, setText] = useState('');
  const [pasteOpen, setPasteOpen] = useState(false);
  const [confirmRebuild, setConfirmRebuild] = useState(false);
  const [built, setBuilt] = useState<Built | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [faces, setFaces] = useState<{ key: string; faces: StudyFaceText[][] } | null>(null);
  const [picture, setPictureState] = useState<Picture>(NO_PICTURE);
  const [picking, setPicking] = useState<Picking | null>(null);
  const [gone, setGone] = useState<{ before: Draft; what: string } | null>(null);
  const [busy, setBusy] = useState<Busy>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [saved, setSaved] = useState<StudySavedVerse | null>(null);
  const [meaningAsked, setMeaningAsked] = useState<StudySavedVerse['meaning'] | null>(null);
  const working = useRef(false);
  // The pile the newest faces request was for: an older reply never lands over a newer edit.
  const wanted = useRef('');
  /** The reference and words the current painting was painted for: Build again on them paints nothing. */
  const paintedFor = useRef('');
  const live = useRef(true);
  const decks = REMEMBRALL_PATHS.decks();

  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);

  function run<T>(what: Exclude<Busy, null>, request: () => Promise<T>, done: (reply: T) => void) {
    if (working.current) return;
    working.current = true;
    setBusy(what);
    setProblem(null);
    let sent: Promise<T>;
    try {
      sent = request();
    } catch (error) {
      sent = Promise.reject(error);
    }
    sent.then(
      (reply) => {
        working.current = false;
        if (!live.current) return;
        setBusy(null);
        done(reply);
      },
      (error: unknown) => {
        working.current = false;
        if (!live.current) return;
        setBusy(null);
        setProblem(problemOf(error));
      },
    );
  }

  /** Puts an edited pile on screen and asks the server for its faces (ISC-59). */
  function edit(next: Draft, b: Built = built!) {
    setDraft(next);
    const key = pileKey(next);
    wanted.current = key;
    if (faces?.key === key) return;
    setFaces(null);
    setProblem(null);
    let sent: Promise<StudyPile>;
    try {
      sent = api.studyBuildPile({ reference: b.reference, text: b.text, pile: toPile(next) });
    } catch (error) {
      sent = Promise.reject(error);
    }
    sent.then(
      (r) => {
        if (!live.current || wanted.current !== key) return;
        setFaces({ key, faces: r.faces });
      },
      (error: unknown) => {
        if (!live.current || wanted.current !== key) return;
        setProblem(problemOf(error));
      },
    );
  }

  function build() {
    const ref = reference.trim();
    const verse = text.trim();
    if (!ref || !verse) {
      setProblem('Pegá una cita y sus palabras.');
      return;
    }
    const edited = draft !== null && (draft.deleted > 0 || cardsOf(draft).some((c) => c.changed || c.added));
    if (edited && !confirmRebuild) {
      setConfirmRebuild(true);
      return;
    }
    setConfirmRebuild(false);
    const replaces = picture.media;
    // Build again on the same words keeps the painting it already has: a painting is a paid call,
    // and only Repaint asks for another (wave 3 merge, 2026-11-15).
    const painted = `${ref}\n${verse}`;
    const keep = built !== null && picture.media !== null && paintedFor.current === painted;
    run('build', () => api.studyBuildPile({ reference: ref, text: verse, paint: !keep, replaces: keep ? null : replaces }), (r) => {
      const b: Built = { reference: r.reference, text: r.text, words: r.words.map(wordOf) };
      if (keep) {
        const d = picture.state === 'removed' ? fromPile(r.pile) : setPicture(fromPile(r.pile), picture.media);
        setBuilt(b);
        setPicking(null);
        setGone(null);
        setPasteOpen(false);
        edit(d, b);
        return;
      }
      if (r.picture.media_id) paintedFor.current = painted;
      const d = fromPile(r.pile);
      const key = pileKey(d);
      wanted.current = key;
      setBuilt(b);
      setDraft(d);
      setFaces({ key, faces: r.faces });
      setPictureState(pictureOf(r.picture));
      setPicking(null);
      setGone(null);
      setPasteOpen(false);
    });
  }

  function remove(card: PileCard) {
    if (!draft || !built || saved) return;
    const what = card.kind === 'cloze' && card.span ? spanWords(built.words, card.span) : '';
    setGone({ before: draft, what });
    if (picking?.card?.key === card.key) setPicking(null);
    edit(deleteCard(draft, card));
  }

  function undoDelete() {
    if (!gone) return;
    setGone(null);
    edit(gone.before);
  }

  function pick(card: PileCard | null) {
    if (saved) return;
    setPicking({ card: card && { key: card.key, note: card.note, ord: card.ord }, picks: card?.span ? spanPicks(card.span) : [] });
  }

  function toggle(i: number) {
    if (!picking) return;
    const picks = picking.picks.includes(i) ? picking.picks.filter((x) => x !== i) : [...picking.picks, i];
    setPicking({ ...picking, picks });
  }

  function pickDone() {
    if (!picking || !draft || !built || pickProblem(built.words, picking.picks) !== null) return;
    const span = pickSpan(picking.picks);
    setPicking(null);
    setGone(null);
    edit(picking.card ? changeCard(draft, picking.card, span) : addCard(draft, span));
  }

  function choosePicture(choice: StudyPictureChoice) {
    if (!draft || !built || saved) return;
    if (choice === 'accept') {
      if (picture.media && picture.state !== 'removed') setPictureState({ ...picture, state: 'accepted' });
      return;
    }
    if (choice === 'remove') {
      if (!wholeNote(draft)) return;
      setPictureState({ ...picture, state: 'removed' });
      edit(setPicture(draft, null));
      return;
    }
    const pile = toPile(draft);
    const replaces = picture.media;
    run('paint', () => api.studyBuildPile({ reference: built.reference, text: built.text, pile, paint: true, replaces }), (r) => {
      if (r.picture.status === 'ok' && r.picture.media_id) {
        paintedFor.current = `${reference.trim()}\n${text.trim()}`;
        const next = setPicture(draft, r.picture.media_id);
        const key = pileKey(next);
        wanted.current = key;
        setDraft(next);
        setFaces({ key, faces: r.faces });
        setPictureState(pictureOf(r.picture));
      } else {
        setPictureState({ ...picture, status: r.picture.status, choices: r.picture.choices });
      }
    });
  }

  function save() {
    if (!draft || !built || !faces || faces.key !== pileKey(draft) || saved) return;
    const pile = toPile(draft);
    run('save', () => api.studySaveVerse(deck.slug, { reference: built.reference, text: built.text, pile }), (r) => {
      setSaved(r);
      setPicking(null);
      setGone(null);
    });
  }

  function retry() {
    if (draft && built) {
      wanted.current = '';
      setFaces(null);
      edit(draft);
    }
  }

  function draftAgain() {
    if (!saved) return;
    run('meaning', () => api.studyDraftMeaning(saved.verse.id), (r) => setMeaningAsked(r.meaning));
  }

  function another() {
    setReference('');
    setText('');
    setBuilt(null);
    setDraft(null);
    setFaces(null);
    setPictureState(NO_PICTURE);
    setSaved(null);
    setMeaningAsked(null);
    setGone(null);
    setPicking(null);
    setProblem(null);
    wanted.current = '';
  }

  const current = draft && faces && faces.key === pileKey(draft) ? faces.faces : null;

  return (
    <PileEditorView
      deck={deck}
      parent={parent}
      reference={reference}
      text={text}
      pasteOpen={pasteOpen}
      confirmRebuild={confirmRebuild}
      built={built}
      draft={draft}
      faces={current}
      picture={picture}
      picking={picking}
      gone={gone && { what: gone.what }}
      busy={busy}
      problem={problem}
      saved={saved}
      meaningAsked={meaningAsked}
      decks={decks}
      onReference={setReference}
      onText={setText}
      onBuild={build}
      onKeepEdits={() => setConfirmRebuild(false)}
      onPasteOpen={(open) => {
        setPasteOpen(open);
        setConfirmRebuild(false);
        if (open && built) {
          setReference(built.reference);
          setText(built.text);
        }
      }}
      onDelete={remove}
      onUndoDelete={undoDelete}
      onPick={pick}
      onToggleWord={toggle}
      onPickDone={pickDone}
      onPickCancel={() => setPicking(null)}
      onPicture={choosePicture}
      onSave={save}
      onRetry={retry}
      onDraftAgain={draftAgain}
      onAnother={another}
      onDecks={goTo(go, decks)}
      go={go}
    />
  );
}

// ── the route ─────────────────────────────────────────────────────────────────

/** /remembrall/decks/:slug/add — Add a verse for a verses deck, Anki's Add for any other deck. */
export function PileEditor({ slug, go }: { slug: string; go: (to: string) => void }) {
  const [browse, setBrowse] = useState<BrowseWithTypes | null>(() => (kept(() => api.studyBrowse()) as BrowseWithTypes | undefined) ?? null);
  const [failed, setFailed] = useState(false);
  const decks = REMEMBRALL_PATHS.decks();

  function load() {
    setFailed(false);
    api.studyBrowse().then(
      (b) => setBrowse(b as BrowseWithTypes),
      () => setFailed(true),
    );
  }

  useEffect(load, [slug]);

  if (!browse) {
    return (
      <section className="ak-add-screen" aria-label="Agregar">
        {failed ? (
          <p className="ak-failed" role="alert">
            No se cargó el mazo. <button className="ak-link" type="button" onClick={load}>Intentá de nuevo</button>
          </p>
        ) : (
          <p className="ak-loading" role="status">Abriendo el mazo</p>
        )}
      </section>
    );
  }
  const deck = browse.decks.find((d) => d.slug === slug);
  if (!deck) {
    return (
      <section className="ak-add-screen" aria-label="Agregar">
        <p className="ak-empty">No existe ese mazo.</p>
        <a className="ak-link" href={decks} onClick={goTo(go, decks)}>Mazos</a>
      </section>
    );
  }
  const ref: StudyDeckRef = { id: deck.id, slug: deck.slug, name: deck.name };
  if (deck.kind === 'verses') return <VerseAdder key={deck.slug} deck={ref} parent={deck.may_change_options} go={go} />;
  return <AddCard key={deck.slug} deck={ref} types={browse.note_types ?? []} go={go} />;
}

