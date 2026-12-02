import { useRef } from 'react';
import type { DevotionsPanelBlock } from '../../api.ts';
import { useFitText, VERSE_SIZES } from './fit.ts';

/** The read tick, drawn: the Pi's P052 face has no check-mark glyph. */
const TICK = <svg className="wall-tick" data-tick="" viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>;

/**
 * What of Today's Bread changes the verse box's height. The Bread row shares
 * the card with the verse, so when it appears, goes or changes, the verse is
 * fitted again (ISC-25).
 */
export function breadLayoutKey(bread: DevotionsPanelBlock | null | undefined): string {
  return bread ? `${bread.paused ? 'paused' : bread.display}|${bread.faces.length}` : '';
}

/**
 * THIS WEEK on the home board: the week's memory verse in full, its type
 * stepping down to a 20 px floor before anything is cut (ISC-25), and under it
 * Today's Bread: one marker per reader with her name, read told by a tick as
 * well as the fill (ISC-26). The wall has no login, so nothing here marks
 * anything.
 */
export function VerseCard({
  verse,
  bread,
}: {
  verse: { reference: string; text: string } | null | undefined;
  bread: DevotionsPanelBlock | null | undefined;
}) {
  const text = useRef<HTMLParagraphElement>(null);
  useFitText(text, VERSE_SIZES, verse?.text ?? '', breadLayoutKey(bread));
  return (
    <section className="wall-card wall-verse" data-wall-card="verse" data-bread={bread ? 'true' : 'false'} aria-label="Esta semana">
      <h2 className="wall-label">Esta semana {verse?.reference ? <em>{verse.reference}</em> : null}</h2>
      {verse
        ? <p ref={text} className="wall-v">{verse.text}</p>
        // The house sends null when no verse is set; a block the wall does not hold is not that.
        : <p ref={text} className="wall-v wall-v-none">{verse === null ? 'No hay versículo para esta semana' : 'El versículo no está en la pared'}</p>}
      {bread ? (
        <div className="wall-bread" aria-label="El pan de hoy" data-paused={bread.paused ? 'true' : 'false'}>
          {/* Its name and the day's reading on one line of their own, the reading whole (never cut to
              "Acts 1…"); a page that has stopped turning must not read as a page nobody has read (ISC-514). */}
          <p className="wall-bread-head"><b>El pan de hoy</b>{bread.paused
            ? <span>En pausa<span className="wall-hidden">: el Guardián va a dar vuelta la página de nuevo</span></span>
            : bread.display ? <span>{bread.display}</span> : null}</p>
          {/* A paused page has no day's reading to have read, so it marks nobody, read or not. */}
          {bread.paused ? null : (
            <div className="wall-faces">
              {bread.faces.map((face) => (
                <span key={face.id} className="wall-face" data-bread-face={face.id} data-read={face.read ? 'true' : 'false'}><span className="wall-face-mark" aria-hidden="true">{face.read ? TICK : (Array.from(face.name.trim())[0] ?? '?').toUpperCase()}</span><span className="wall-face-name">{face.name}</span><span className="wall-hidden">{face.read ? 'ya leyó hoy' : 'todavía no leyó'}</span></span>
              ))}
            </div>
          )}
        </div>
      ) : null}
    </section>
  );
}
