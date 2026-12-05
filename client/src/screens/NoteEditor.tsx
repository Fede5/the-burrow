import { useRef, useState } from 'react';
import { Icon } from '../icons.tsx';
import {
  api,
  type AiImageModel,
  type AiImageOutcome,
  type BrowserNote,
  type NoteKind,
  type NoteMedia,
  type NotePreviewDraft,
  type Person,
  type RenderedCard,
} from '../api.ts';
import { CardFace } from '../CardFace.tsx';
import { Masthead } from '../ui.tsx';

const KINDS: { id: NoteKind; label: string; blurb: string }[] = [
  { id: 'basic', label: 'Básica', blurb: 'una pregunta adelante, una respuesta atrás' },
  { id: 'basic_reversed', label: 'Ida y vuelta', blurb: 'pregunta al derecho y al revés — dos tarjetas' },
  { id: 'cloze', label: 'Completar el hueco', blurb: 'escondé una palabra dentro de una frase' },
  { id: 'verse', label: 'Versículo', blurb: 'la Escritura — cita, texto y huecos que se arman solos' },
];

type MediaFace = 'front' | 'back';
const SIDE_WORD: Record<MediaFace, string> = { front: 'del frente', back: 'del dorso' };
type MediaKind = 'image' | 'audio';
type PaintPhase = 'idle' | 'painting' | 'preview' | AiImageOutcome;

export function withMediaItem(
  media: NoteMedia,
  where: MediaFace,
  what: MediaKind,
  id: string,
): NoteMedia {
  return { ...media, [where]: { ...(media[where] ?? {}), [what]: id } };
}

export function illustrationRequest(
  prompt: string,
  model: AiImageModel,
  houseStyle: boolean,
  urgent = false,
) {
  return model === 'house-painter'
    ? { prompt, model, raw: !houseStyle, urgent }
    : { prompt, model, raw: !houseStyle };
}

export function illustrationFailureMessage(outcome: AiImageOutcome): string {
  switch (outcome) {
    case 'unavailable':
      return 'Hoy no están las pinturas.';
    case 'cap':
      return 'Por hoy alcanza de pintar — el dial está en el Escritorio del Keeper.';
    case 'failed':
      return 'La pintura no agarró — probá con otra descripción.';
    case 'pending':
      return 'Se está pintando en casa (tarda un par de minutos). Tocá Generar de nuevo en un rato y la traigo.';
  }
}

export function illustrationButtonState(phase: PaintPhase) {
  return phase === 'painting'
    ? { disabled: true, label: 'pintando…' }
    : { disabled: false, label: 'Generar' };
}

export function previewDraft(
  original: BrowserNote | null,
  draft: NotePreviewDraft,
): NotePreviewDraft {
  if (
    original?.kind !== 'verse' ||
    draft.kind !== 'verse' ||
    original.reference?.trim() !== draft.reference?.trim() ||
    original.text.trim() !== draft.text.trim()
  ) {
    return draft;
  }

  const masks = parseJson<number[][]>(original.masks);
  const extras = parseJson<Record<string, unknown>>(original.extras);
  return {
    ...draft,
    ...(masks ? { masks } : {}),
    ...(extras ? { extras } : {}),
  };
}

export function NotePreview({
  cards,
  index,
  shown,
  onFlip,
  onStep,
  onClose,
}: {
  cards: RenderedCard[];
  index: number;
  shown: boolean;
  onFlip: () => void;
  onStep: (index: number) => void;
  onClose: () => void;
}) {
  const card = cards[index]!;
  const multiple = cards.length > 1;
  return (
    <div className="note-preview">
      <div className="work">
        <CardFace
          card={card}
          shown={shown}
          mediaBehavior="preview"
        />
      </div>

      <button
        type="button"
        className="note-preview-flip"
        onClick={onFlip}
      >
        {shown ? 'Mostrar el frente' : 'Dar vuelta al dorso'}
      </button>

      {multiple ? (
        <div className="note-preview-stepper">
          <button
            type="button"
            className="note-preview-step"
            aria-label="Tarjeta anterior"
            onClick={() =>
              onStep((index - 1 + cards.length) % cards.length)
            }
          >
            <Icon name="chevLeft" />
          </button>
          <span>Tarjeta {index + 1} de {cards.length}</span>
          <button
            type="button"
            className="note-preview-step"
            aria-label="Tarjeta siguiente"
            onClick={() => onStep((index + 1) % cards.length)}
          >
            <Icon name="chev" />
          </button>
        </div>
      ) : null}

      <div className="note-editor-actions">
        <button
          type="button"
          className="cta"
          aria-pressed="true"
          onClick={onClose}
        >
          Vista previa
        </button>
        <button
          type="button"
          className="cta quiet note-preview-close"
          onClick={onClose}
        >
          Volver a los campos
        </button>
      </div>
    </div>
  );
}

/**
 * Write a card.
 *
 * The cloze editor is the interesting one: `{{c1::word}}` is Anki's real syntax
 * and adults know it, but it is hostile to a seven-year-old — so there is a
 * button that wraps whatever you have selected, and a live preview of the cards
 * it will make.
 */
export function NoteEditor({
  slug, note, me, onDone, onCancel,
}: {
  slug: string;
  note: BrowserNote | null;
  me: Person;
  onDone: () => void;
  onCancel: () => void;
}) {
  const [kind, setKind] = useState<NoteKind>(note?.kind ?? 'basic');
  const [prompt, setPrompt] = useState(note?.prompt ?? '');
  const [text, setText] = useState(note?.text ?? '');
  const [reference, setReference] = useState(note?.reference ?? '');
  const [tags, setTags] = useState(note?.tags ?? '');
  const [media, setMedia] = useState<NoteMedia>(parseMedia(note?.media));
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [previewCards, setPreviewCards] = useState<RenderedCard[] | null>(null);
  const [previewAt, setPreviewAt] = useState(0);
  const [previewShown, setPreviewShown] = useState(false);
  const body = useRef<HTMLTextAreaElement>(null);

  const ordinals = [...new Set([...text.matchAll(/\{\{c(\d+)::/g)].map((m) => Number(m[1])))].sort((a, b) => a - b);

  /** Wrap the selection in the next free cloze number. */
  function blankIt() {
    const el = body.current;
    if (!el) return;
    const { selectionStart: a, selectionEnd: b } = el;
    if (a === b) { setProblem('primero elegí una palabra y después tocá Hacer un hueco'); return; }
    const next = (ordinals[ordinals.length - 1] ?? 0) + 1;
    const updated = `${text.slice(0, a)}{{c${next}::${text.slice(a, b)}}}${text.slice(b)}`;
    setText(updated);
    setProblem('');
    queueMicrotask(() => el.focus());
  }

  async function attach(where: 'front' | 'back', what: 'image' | 'audio', file: File | null) {
    if (!file) return;
    setBusy(true);
    try {
      const row = await api.uploadMedia(file);
      setMedia((m) => withMediaItem(m, where, what, row.id));
      setProblem('');
    } catch (err) {
      setProblem(err instanceof Error ? err.message : 'ese archivo no se mandó');
    } finally {
      setBusy(false);
    }
  }

  async function save() {
    setBusy(true);
    setProblem('');
    try {
      const payload = { kind, prompt, text, reference, tags, media };
      if (note) await api.updateNote(note.id, payload);
      else await api.createNote(slug, payload);
      onDone();
    } catch (err) {
      setProblem(err instanceof Error ? err.message : 'eso no se guardó');
    } finally {
      setBusy(false);
    }
  }

  async function preview() {
    setBusy(true);
    setProblem('');
    try {
      const draft = previewDraft(note, {
        kind,
        prompt,
        text,
        reference,
        tags,
        media,
      });
      const cards = await api.previewNote(draft);
      setPreviewCards(cards);
      setPreviewAt(0);
      setPreviewShown(false);
    } catch (err) {
      setProblem(
        err instanceof Error ? err.message : 'esa vista previa no se abrió',
      );
    } finally {
      setBusy(false);
    }
  }

  const frontLabel = kind === 'verse' ? 'Cita' : 'Frente';
  const backLabel = kind === 'cloze' ? 'La frase' : kind === 'verse' ? 'El versículo' : 'Dorso';
  const canGenerate = me.role === 'admin';

  return (
    <div className="touch">
      <Masthead title={note ? 'Editar una tarjeta' : 'Una tarjeta nueva'} sub={note ? 'todos ven este cambio' : 'compartida con toda la casa'} />

      {previewCards?.length ? (
        <div className="pad">
          <NotePreview
            cards={previewCards}
            index={previewAt}
            shown={previewShown}
            onFlip={() => setPreviewShown((shown) => !shown)}
            onStep={(index) => {
              setPreviewAt(index);
              setPreviewShown(false);
            }}
            onClose={() => {
              setPreviewCards(null);
              setPreviewAt(0);
              setPreviewShown(false);
            }}
          />
        </div>
      ) : (
      <div className="pad stack">
        <div className="card">
          <p className="label">¿De qué tipo?</p>
          <div className="kinds">
            {KINDS.map((k) => (
              <button
                key={k.id}
                className={`kind ${kind === k.id ? 'on' : ''}`}
                aria-pressed={kind === k.id}
                onClick={() => setKind(k.id)}
              >
                <span className="kl">{k.label}</span>
                <span className="kb">{k.blurb}</span>
              </button>
            ))}
          </div>
        </div>

        <div className="card">
          {kind !== 'cloze' ? (
            <>
              <p className="label">{frontLabel}</p>
              <input
                className="field"
                style={{ marginTop: 0 }}
                value={kind === 'verse' ? reference : prompt}
                onChange={(e) => (kind === 'verse' ? setReference(e.target.value) : setPrompt(e.target.value))}
                placeholder={kind === 'verse' ? 'Salmo 46:10' : 'la pregunta'}
              />
            </>
          ) : null}

          {kind === 'cloze' ? <p className="label ng-front-label">Multimedia del frente</p> : null}
          <MediaRow
            side="front"
            media={media}
            canGenerate={canGenerate}
            onPick={attach}
            onGenerated={(id) => setMedia((m) => withMediaItem(m, 'front', 'image', id))}
            onClear={(w) => setMedia((m) => ({ ...m, front: { ...m.front, [w]: undefined } }))}
          />

          <p className="label" style={{ marginTop: 16 }}>{backLabel}</p>
          <textarea
            ref={body}
            className="field area"
            style={{ marginTop: 0 }}
            rows={kind === 'cloze' || kind === 'verse' ? 5 : 3}
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={kind === 'cloze' ? 'Estad quietos, y conoced que yo soy Dios.' : 'la respuesta'}
          />

          {kind === 'cloze' ? (
            <>
              <div style={{ height: 10 }} />
              <button className="cta quiet" onClick={blankIt}>Hacer un hueco con las palabras elegidas</button>
              <p className="meta" style={{ marginTop: 10 }}>
                {ordinals.length
                  ? `${ordinals.length} ${ordinals.length === 1 ? 'hueco' : 'huecos'} → ${ordinals.length} ${ordinals.length === 1 ? 'tarjeta' : 'tarjetas'}`
                  : 'elegí una palabra de arriba y después tocá el botón'}
              </p>
            </>
          ) : null}
          <MediaRow
            side="back"
            media={media}
            canGenerate={canGenerate}
            onPick={attach}
            onGenerated={(id) => setMedia((m) => withMediaItem(m, 'back', 'image', id))}
            onClear={(w) => setMedia((m) => ({ ...m, back: { ...m.back, [w]: undefined } }))}
          />
        </div>

        <div className="card">
          <p className="label">Etiquetas</p>
          <input
            className="field"
            style={{ marginTop: 0 }}
            value={tags}
            onChange={(e) => setTags(e.target.value)}
            placeholder="opcional — comida japonesa"
          />
        </div>

        {problem ? <p className="notice">{problem}</p> : null}

        <div className="note-editor-actions">
          <button className="cta" onClick={save} disabled={busy}>{note ? 'Guardar' : 'Agregar'}</button>
          <button
            type="button"
            className="cta quiet"
            aria-pressed={false}
            onClick={() => void preview()}
            disabled={busy}
          >
            Vista previa
          </button>
        </div>
        <button className="cta quiet" onClick={onCancel}>Mejor no</button>
      </div>
      )}
    </div>
  );
}

function MediaRow({
  side, media, canGenerate, onPick, onGenerated, onClear,
}: {
  side: MediaFace;
  media: NoteMedia;
  canGenerate: boolean;
  onPick: (where: MediaFace, what: MediaKind, file: File | null) => void;
  onGenerated: (mediaId: string) => void;
  onClear: (what: MediaKind) => void;
}) {
  const slot = media[side] ?? {};
  return (
    <div className="attach">
      {slot.image ? (
        <div className="thumb">
          <img src={`/api/media/${slot.image}`} alt={`Ilustración ${SIDE_WORD[side]}`} />
          <button className="pill" onClick={() => onClear('image')}>quitar</button>
        </div>
      ) : (
        <label className="pill file">
          ＋ imagen
          <input type="file" accept="image/*" onChange={(e) => onPick(side, 'image', e.target.files?.[0] ?? null)} />
        </label>
      )}
      {slot.audio ? (
        <div className="thumb">
          <audio controls src={`/api/media/${slot.audio}`} />
          <button className="pill" onClick={() => onClear('audio')}>quitar</button>
        </div>
      ) : (
        <label className="pill file">
          ＋ sonido
          <input type="file" accept="audio/*" onChange={(e) => onPick(side, 'audio', e.target.files?.[0] ?? null)} />
        </label>
      )}
      {canGenerate ? <ImageGenerator side={side} onUse={onGenerated} /> : null}
    </div>
  );
}

function ImageGenerator({
  side, onUse,
}: {
  side: MediaFace;
  onUse: (mediaId: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [prompt, setPrompt] = useState('');
  const [model, setModel] = useState<AiImageModel>('house-painter');
  const [urgent, setUrgent] = useState(false);
  const [houseStyle, setHouseStyle] = useState(true);
  const [phase, setPhase] = useState<PaintPhase>('idle');
  const [mediaId, setMediaId] = useState('');
  const painting = useRef(false);

  async function paint() {
    if (painting.current) return;
    if (!prompt.trim()) {
      setPhase('failed');
      return;
    }
    painting.current = true;
    setPhase('painting');
    try {
      const result = await api.illustrate(
        illustrationRequest(prompt.trim(), model, houseStyle, urgent),
      );
      if ('media_id' in result) {
        setMediaId(result.media_id);
        setPhase('preview');
      } else {
        setMediaId('');
        setPhase(result.outcome);
      }
    } catch {
      setMediaId('');
      setPhase('failed');
    } finally {
      painting.current = false;
    }
  }

  const action = illustrationButtonState(phase);
  const failure =
    phase === 'unavailable' || phase === 'cap' || phase === 'failed' || phase === 'pending'
      ? illustrationFailureMessage(phase)
      : '';

  if (!open) {
    return (
      <button
        type="button"
        className="pill ng-trigger"
        aria-label={`Generar una ilustración ${SIDE_WORD[side]}`}
        onClick={() => setOpen(true)}
      >
        ✦ Generar
      </button>
    );
  }

  return (
    <section className="ng-panel" aria-label={`Generar una ilustración ${SIDE_WORD[side]}`}>
      <div className="ng-heading">
        <p className="label">Pintar {side === 'front' ? 'el frente' : 'el dorso'}</p>
        <button type="button" className="ng-close" onClick={() => setOpen(false)} aria-label="Cerrar el generador"><Icon name="close" /></button>
      </div>

      <label className="ng-field" htmlFor={`ng-${side}-prompt`}>
        <span>¿Qué tiene que mostrar la imagen?</span>
        <textarea
          id={`ng-${side}-prompt`}
          className="field area"
          rows={3}
          value={prompt}
          onChange={(event) => setPrompt(event.target.value)}
          placeholder="una escena cálida junto al Mar de Galilea"
        />
      </label>

      <label className="ng-field" htmlFor={`ng-${side}-model`}>
        <span>Pintor</span>
        <select
          id={`ng-${side}-model`}
          value={model}
          onChange={(event) => setModel(event.target.value as AiImageModel)}
        >
          <option value="house-painter">Pintor de casa</option>
          <option value="nano-banana-2">Nano Banana 2</option>
          <option value="gpt-image-2.6-sunburst">GPT Image 2.6</option>
        </select>
      </label>

      <label className="ng-style">
        <input
          type="checkbox"
          checked={houseStyle}
          onChange={(event) => setHouseStyle(event.target.checked)}
        />
        <span>Usar el estilo de La Madriguera</span>
      </label>

      {model === 'house-painter' ? (
        <label className="ng-style">
          <input
            type="checkbox"
            checked={urgent}
            onChange={(event) => setUrgent(event.target.checked)}
          />
          <span>Urgente (la pinta ChatGPT, más rápido)</span>
        </label>
      ) : null}

      {phase === 'preview' && mediaId ? (
        <div className="ng-preview">
          <img src={`/api/media/${mediaId}`} alt="Vista previa de la ilustración generada" />
          <div className="ng-actions">
            <button
              type="button"
              className="pill ng-use"
              onClick={() => {
                onUse(mediaId);
                setOpen(false);
                setPhase('idle');
              }}
            >
              Usarla
            </button>
            <button type="button" className="pill" onClick={() => void paint()}>
              Pintar de nuevo
            </button>
          </div>
        </div>
      ) : (
        <button
          type="button"
          className="pill ng-paint"
          disabled={action.disabled}
          onClick={() => void paint()}
        >
          {action.label}
        </button>
      )}

      {failure ? <p className="ng-error" role="status">{failure}</p> : null}
    </section>
  );
}

function parseMedia(raw: string | null | undefined): NoteMedia {
  if (!raw) return {};
  try {
    return JSON.parse(raw) as NoteMedia;
  } catch {
    return {};
  }
}

function parseJson<T>(raw: string | null | undefined): T | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}
