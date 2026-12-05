import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type {
  BrowserNote,
  IlluminatorDraft,
  IlluminatorPassage,
  NoteKind,
  NoteMedia,
  Person,
} from '../client/src/api.ts';
import { api } from '../client/src/api.ts';
import {
  approvedLearnerIds,
  groupIlluminatorComponents,
  IlluminatorView,
  loadIlluminatorDraft,
  questionEditPatch,
} from '../client/src/screens/Illuminator.tsx';
import {
  illustrationButtonState,
  illustrationFailureMessage,
  illustrationRequest,
  NoteEditor,
  withMediaItem,
} from '../client/src/screens/NoteEditor.tsx';
import { DeckBrowser } from '../client/src/screens/DeckBrowser.tsx';

const admin: Person = {
  id: 'sam',
  name: 'Sam',
  username: 'sam',
  glyph: '🌿',
  role: 'admin',
  auth_kind: 'password',
};

const member: Person = {
  id: 'nora',
  name: 'Nora',
  username: 'nora',
  glyph: '🌙',
  role: 'member',
  auth_kind: 'password',
};

const appSource = readFileSync(
  join(import.meta.dir, '../client/src/App.tsx'),
  'utf8',
);
const deckBrowserSource = readFileSync(
  join(import.meta.dir, '../client/src/screens/DeckBrowser.tsx'),
  'utf8',
);

const passage: IlluminatorPassage = {
  canonical: 'Philippians 4:6-7',
  verses: [
    {
      n: 6,
      text: 'Be careful for nothing; but in every thing by prayer and supplication with thanksgiving let your requests be made known unto God.',
    },
    {
      n: 7,
      text: 'And the peace of God, which passeth all understanding, shall keep your hearts and minds through Christ Jesus.',
    },
  ],
  existing: null,
};

const draft: IlluminatorDraft = {
  id: 'draft-1',
  reference: passage.canonical,
  status: 'draft',
  created_by: 'sam',
  created_at: '2026-07-28T12:00:00.000Z',
  updated_at: '2026-07-28T12:00:00.000Z',
  payload: {
    version: 1,
    passage: {
      canonical: passage.canonical,
      verses: passage.verses,
    },
    verse: {
      kind: 'verse',
      reference: passage.canonical,
      text: passage.verses.map((verse) => verse.text).join(' '),
      masks: [[3], [3, 8]],
      extras: {
        fl: [],
        chain: [],
        scr: [],
        illum: true,
      },
    },
    components: [
      {
        id: 'verse:ref2text',
        kind: 'recite',
        template: 'ref2text',
        prompt: `Recite ${passage.canonical}.`,
        answer: passage.verses.map((verse) => verse.text).join(' '),
        text: passage.verses.map((verse) => verse.text).join(' '),
        caption: passage.canonical,
        set_aside: false,
        edited: false,
      },
      {
        id: 'verse:cloze:1',
        kind: 'ladder',
        template: 'cloze:1',
        prompt: 'Be ———— for nothing',
        answer: 'careful',
        text: passage.verses[0]!.text,
        caption: `${passage.canonical} · fill the blank`,
        set_aside: false,
        edited: false,
      },
      {
        id: 'verse:fl:6',
        kind: 'first-letters',
        template: 'fl:6',
        prompt: 'B c f n; b i e',
        answer: passage.verses[0]!.text,
        text: passage.verses[0]!.text,
        caption: `${passage.canonical} · first letters`,
        set_aside: false,
        edited: false,
      },
      {
        id: 'verse:chain:6',
        kind: 'chain',
        template: 'chain:6',
        prompt: 'say the next verse',
        answer: passage.verses[1]!.text,
        text: passage.verses[1]!.text,
        caption: `${passage.canonical} · chain`,
        set_aside: false,
        edited: false,
      },
      {
        id: 'verse:scr:7',
        kind: 'scramble',
        template: 'scr:7',
        prompt: '— And the peace of God,\n— shall keep your hearts',
        answer: passage.verses[1]!.text,
        text: passage.verses[1]!.text,
        caption: `${passage.canonical} · put the slips in order`,
        set_aside: true,
        edited: false,
      },
      {
        id: 'verse:illum',
        kind: 'illumination',
        template: 'illum',
        prompt: 'Look at the picture — recite the verse.',
        answer: passage.verses.map((verse) => verse.text).join(' '),
        text: passage.verses.map((verse) => verse.text).join(' '),
        caption: `${passage.canonical} · illumination`,
        set_aside: false,
        edited: false,
      },
      {
        id: 'question:1',
        kind: 'question',
        template: 'basic',
        prompt: 'What should we do instead of being careful for anything?',
        answer: 'Pray and bring everything to God with thanksgiving.',
        text: 'Pray and bring everything to God with thanksgiving.',
        caption: passage.canonical,
        set_aside: false,
        edited: false,
      },
    ],
    learners: [
      { id: 'maya', name: 'Maya', glyph: '🌸', checked: true, member: true },
      { id: 'leo', name: 'Leo', glyph: '🌼', checked: true, member: true },
      { id: 'nora', name: 'Nora', glyph: '🌙', checked: true, member: true },
      { id: 'eli', name: 'Eli', glyph: '🦋', checked: true, member: true },
      { id: 'maya', name: 'Maya', glyph: '🌹', checked: false, member: false },
      { id: 'eli', name: 'Eli', glyph: '🧸', checked: false, member: false },
    ],
    question_status: 'ok',
    art_status: 'ok',
    illustration_media_id: 'painted-plate',
    image_model: 'nano-banana-2',
  },
};

function editor(me: Person, note: BrowserNote | null = null) {
  return renderToStaticMarkup(
    createElement(NoteEditor, {
      slug: 'family-verses',
      note,
      me,
      onDone: () => {},
      onCancel: () => {},
    }),
  );
}

function illuminatorView(
  currentDraft: IlluminatorDraft | null = draft,
  currentPassage: IlluminatorPassage | null = passage,
  editingId: string | null = null,
) {
  return renderToStaticMarkup(
    createElement(IlluminatorView, {
      reference: passage.canonical,
      passage: currentPassage,
      draft: currentDraft,
      phase: 'idle',
      problem: '',
      editingId,
      editPrompt: 'What does God give us?',
      editAnswer: 'His peace.',
      onReference: () => {},
      onGenerate: () => {},
      onRegenerate: () => {},
      onEdit: () => {},
      onEditPrompt: () => {},
      onEditAnswer: () => {},
      onSaveEdit: () => {},
      onCancelEdit: () => {},
      onToggleAside: () => {},
      paintPrompt: '',
      onPaintPrompt: () => {},
      onRepaint: () => {},
      onToggleLearner: () => {},
      onApprove: () => {},
    }),
  );
}

describe('Illuminator editor UI', () => {
  test('generation is absent for members and offered on both faces to admins', () => {
    const memberMarkup = editor(member);

    expect(memberMarkup).not.toContain('✦ Generar');

    for (const kind of ['basic', 'basic_reversed', 'cloze', 'verse'] as NoteKind[]) {
      const adminMarkup = editor(admin, {
        id: `note-${kind}`,
        kind,
        reference: kind === 'verse' ? 'Psalm 46:10' : null,
        text: kind === 'cloze' ? 'Be {{c1::still}}.' : 'Be still.',
        prompt: kind.startsWith('basic') ? 'What should I do?' : null,
        tags: null,
        media: null,
        cards: 1,
      });
      expect(adminMarkup.match(/✦ Generar/g)).toHaveLength(2);
      expect(adminMarkup).toContain('aria-label="Generar una ilustración del frente"');
      expect(adminMarkup).toContain('aria-label="Generar una ilustración del dorso"');
    }
  });

  test('painting state disables its action and names the in-flight work', () => {
    expect(illustrationButtonState('idle')).toEqual({
      disabled: false,
      label: 'Generar',
    });
    expect(illustrationButtonState('painting')).toEqual({
      disabled: true,
      label: 'pintando…',
    });
  });

  test('generated art uses the same face slot update as an uploaded image', () => {
    const media: NoteMedia = {
      front: { image: 'old-front', audio: 'front-voice' },
      back: { image: 'old-back' },
    };

    expect(withMediaItem(media, 'front', 'image', 'generated-front')).toEqual({
      front: { image: 'generated-front', audio: 'front-voice' },
      back: { image: 'old-back' },
    });
    expect(withMediaItem(media, 'back', 'image', 'generated-back')).toEqual({
      front: { image: 'old-front', audio: 'front-voice' },
      back: { image: 'generated-back' },
    });
  });

  test('provider outcomes stay in house voice', () => {
    expect(illustrationFailureMessage('unavailable')).toBe(
      'Hoy no están las pinturas.',
    );
    expect(illustrationFailureMessage('cap')).toBe(
      'Por hoy alcanza de pintar — el dial está en el Escritorio del Keeper.',
    );
    expect(illustrationFailureMessage('failed')).toBe(
      'La pintura no agarró — probá con otra descripción.',
    );
    expect(illustrationFailureMessage('pending')).toContain('Tocá Generar de nuevo');
  });

  test('the house-style toggle round-trips as the raw provider flag', () => {
    expect(
      illustrationRequest('a lamp beside an open Bible', 'nano-banana-2', true),
    ).toEqual({
      prompt: 'a lamp beside an open Bible',
      model: 'nano-banana-2',
      raw: false,
    });
    expect(
      illustrationRequest('plain geometric shapes', 'gpt-image-2.6-sunburst', false),
    ).toEqual({
      prompt: 'plain geometric shapes',
      model: 'gpt-image-2.6-sunburst',
      raw: true,
    });
    expect(illustrationRequest('a dove', 'house-painter', true, true)).toEqual({
      prompt: 'a dove',
      model: 'house-painter',
      raw: false,
      urgent: true,
    });
  });
});

describe('The Illuminator review screen', () => {
  test('the route and Remembrall link are both admin-gated', () => {
    expect(appSource.length).toBeGreaterThan(1_000);
    expect(deckBrowserSource.length).toBeGreaterThan(1_000);
    expect(appSource).toContain(
      "path !== '/illuminator' || !me || me.role === 'admin'",
    );
    expect(appSource).toContain(
      "path === '/illuminator' && me.role === 'admin'",
    );
    expect(deckBrowserSource).toContain("me.role === 'admin'");
    expect(deckBrowserSource).toContain('href="/illuminator"');
    expect(deckBrowserSource).toContain('✦ El Illuminator');

    const memberDeck = renderToStaticMarkup(
      createElement(DeckBrowser, {
        slug: 'family-verses',
        me: member,
        go: () => {},
      }),
    );
    const adminDeck = renderToStaticMarkup(
      createElement(DeckBrowser, {
        slug: 'family-verses',
        me: admin,
        go: () => {},
      }),
    );
    expect(memberDeck).not.toContain('✦ El Illuminator');
    expect(adminDeck).toContain('href="/illuminator"');
    expect(adminDeck).toContain('✦ El Illuminator');
  });

  test('the fake API flow resolves the passage before generating its draft', async () => {
    const calls: string[] = [];
    let resolved = '';
    const fake = {
      passage: async (reference: string) => {
        calls.push(`passage:${reference}`);
        return passage;
      },
      generateIlluminatorSet: async (reference: string) => {
        calls.push(`generate:${reference}`);
        expect(resolved).toBe(passage.canonical);
        return draft;
      },
    };

    const result = await loadIlluminatorDraft(
      fake,
      '  Philippians 4:6–7 ',
      (next) => { resolved = next.canonical; },
    );

    expect(calls).toEqual([
      'passage:Philippians 4:6–7',
      'generate:Philippians 4:6–7',
    ]);
    expect(result).toEqual({ passage, draft });
  });

  test('the family-Bible passage renders with real verse superscripts', () => {
    const markup = illuminatorView(null);

    expect(markup).toContain('<sup class="il-vnum">6</sup>');
    expect(markup).toContain('<sup class="il-vnum">7</sup>');
    expect(markup).toContain('KJV · La Biblia de la familia');
    expect(markup).toContain('Este pasaje es nuevo');
  });

  test('cards stay in the mockup order and expose edit, set-aside, and restore states', () => {
    const groups = groupIlluminatorComponents(draft.payload.components);
    expect(groups.map((group) => group.label)).toEqual([
      'Recitar',
      'La escalera',
      'Primeras letras',
      'Cadena y desorden',
      'La iluminación',
      'Buenas preguntas',
    ]);

    const markup = illuminatorView();
    const textMarkup = markup.replaceAll('&amp;', '&');
    const headings = groups.map((group) => textMarkup.indexOf(group.label));
    expect(headings.every((index) => index >= 0)).toBe(true);
    expect(headings).toEqual([...headings].sort((a, b) => a - b));
    expect(markup).toContain('class="il-card il-card-aside"');
    expect(markup).toContain('↩ restaurar');
    expect(markup).toContain('✕ descartar');
    expect(markup.match(/✎ editar/g)).toHaveLength(1);

    const editing = illuminatorView(draft, passage, 'question:1');
    expect(editing).toContain('name="question-prompt"');
    expect(editing).toContain('name="question-answer"');
    expect(editing).toContain('Pregunta');
    expect(editing).toContain('Respuesta');
    expect(editing).toContain('guardar');
    expect(
      questionEditPatch(
        'question:1',
        '  Recite the passage. ',
        ' The full passage.  ',
      ),
    ).toEqual({
      component_id: 'question:1',
      prompt: 'Recite the passage.',
      answer: 'The full passage.',
    });
  });

  test('editing and set-aside changes round-trip through the draft API', async () => {
    const originalFetch = globalThis.fetch;
    const calls: { path: string; method: string; body: unknown }[] = [];
    globalThis.fetch = (async (input, init) => {
      calls.push({
        path: String(input),
        method: init?.method ?? 'GET',
        body: init?.body ? JSON.parse(String(init.body)) : null,
      });
      return Response.json(draft);
    }) as typeof fetch;
    try {
      await api.updateIlluminatorDraft(
        draft.id,
        questionEditPatch(
          'question:1',
          'Recite the passage.',
          'The full passage.',
        ),
      );
      await api.updateIlluminatorDraft(draft.id, {
        component_id: 'verse:scr:7',
        set_aside: true,
      });
      await api.updateIlluminatorDraft(draft.id, {
        component_id: 'verse:scr:7',
        set_aside: false,
      });
    } finally {
      globalThis.fetch = originalFetch;
    }

    expect(calls).toEqual([
      {
        path: `/api/m/scriptorium/draft/${draft.id}`,
        method: 'PATCH',
        body: {
          component_id: 'question:1',
          prompt: 'Recite the passage.',
          answer: 'The full passage.',
        },
      },
      {
        path: `/api/m/scriptorium/draft/${draft.id}`,
        method: 'PATCH',
        body: { component_id: 'verse:scr:7', set_aside: true },
      },
      {
        path: `/api/m/scriptorium/draft/${draft.id}`,
        method: 'PATCH',
        body: { component_id: 'verse:scr:7', set_aside: false },
      },
    ]);
  });

  test('learner pills reflect deck membership and approval sends only checked ids', async () => {
    const markup = illuminatorView();
    expect(markup.match(/aria-pressed="true"/g)).toHaveLength(4);
    expect(markup.match(/aria-pressed="false"/g)).toHaveLength(2);
    expect(markup.match(/il-learner-nonmember/g)).toHaveLength(2);
    expect(
      markup.match(
        /Todavía no estudia este mazo: se suma desde su propio estante, no desde acá/g,
      ),
    ).toHaveLength(4);
    expect(approvedLearnerIds(draft)).toEqual([
      'maya',
      'leo',
      'nora',
      'eli',
    ]);
    expect(
      approvedLearnerIds({
        ...draft,
        payload: {
          ...draft.payload,
          learners: draft.payload.learners.map((learner) =>
            learner.id === 'maya' ? { ...learner, checked: true } : learner,
          ),
        },
      }),
    ).toEqual(['maya', 'leo', 'nora', 'eli']);

    const originalFetch = globalThis.fetch;
    let captured: { path: string; method: string; body: unknown } = {
      path: '',
      method: '',
      body: null,
    };
    globalThis.fetch = (async (input, init) => {
      captured = {
        path: String(input),
        method: init?.method ?? 'GET',
        body: init?.body ? JSON.parse(String(init.body)) : null,
      };
      return new Response(
        JSON.stringify({
          id: draft.id,
          status: 'approved',
          notes: ['note-1'],
          cards: 6,
          learners: approvedLearnerIds(draft),
        }),
        { status: 200 },
      );
    }) as typeof fetch;
    try {
      await api.approveIlluminatorDraft(draft.id, approvedLearnerIds(draft));
    } finally {
      globalThis.fetch = originalFetch;
    }
    expect(captured).toEqual({
      path: `/api/m/scriptorium/draft/${draft.id}/approve`,
      method: 'POST',
      body: { user_ids: ['maya', 'leo', 'nora', 'eli'] },
    });
  });

  test('missing questions and art are stated honestly without blocking scripture cards', () => {
    const withoutAi: IlluminatorDraft = {
      ...draft,
      payload: {
        ...draft.payload,
        components: draft.payload.components.filter(
          (component) =>
            component.kind !== 'question' && component.kind !== 'illumination',
        ),
        question_status: 'unavailable',
        art_status: 'unavailable',
        illustration_media_id: null,
      },
    };
    const markup = illuminatorView(withoutAi);

    expect(markup).toContain(
      'El redactor de preguntas no estuvo disponible hoy. Las tarjetas de la Escritura siguen listas.',
    );
    expect(markup).toContain(
      'Hoy no están las pinturas. Este conjunto igual se puede aprobar sin iluminación.',
    );
    expect(markup).toContain('↻ pintar de nuevo');
    expect(markup).toContain('Pintalo a tu manera');
  });

  test('the custom painting prompt renders beside every repaint affordance', () => {
    // With art present it sits on the illumination card; with art missing it
    // sits under the paint-again section — both paths carry the input.
    const withArt = illuminatorView();
    expect(withArt).toContain('Pintalo a tu manera');
    expect(withArt).toContain(
      'tus palabras le llegan al pintor tal cual las escribas',
    );
  });

  test('single-card drafts use natural count copy', () => {
    const single: IlluminatorDraft = {
      ...draft,
      payload: {
        ...draft.payload,
        components: [draft.payload.components[0]!],
      },
    };
    const markup = illuminatorView(single);

    expect(markup).toContain('1 tarjeta · 1 tipo');
    expect(markup).toContain('Aprobar 1 tarjeta → el mazo de la familia');
    expect(markup).not.toContain('1 tarjetas');
    expect(markup).not.toContain('1 tipos');
  });
});
