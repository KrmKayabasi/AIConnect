// Design tokens mirrored from `src/styles/_palette.scss` for the dev style guide.
// Keep these values in sync with the SCSS variables.

export interface ColorToken {
  name: string;
  scssVar: string;
  hex: string;
  bootstrapUtility: string;
  usage: string;
  textClass: 'text-white' | 'text-dark';
}

export interface SpacingToken {
  key: number;
  scssKey: string;
  rem: string;
  px: number;
  usage: string;
}

export interface RadiusToken {
  name: string;
  scssVar: string;
  utilityClass: string;
  value: string;
  usage: string;
}

export interface TypeToken {
  name: string;
  className: string;
  spec: string;
  sample: string;
}

export const SEMANTIC_COLOR_TOKENS: ColorToken[] = [
  {
    name: 'Primary · Cobalt',
    scssVar: '$primary',
    hex: '#2a3fe5',
    bootstrapUtility: 'primary',
    usage: 'Links, focus rings, active tab indicator, AI accents. 7.14:1 on white.',
    textClass: 'text-white',
  },
  {
    name: 'Success',
    scssVar: '$success',
    hex: '#127a47',
    bootstrapUtility: 'success',
    usage: 'Shared to community, solved issues, improving metrics. 5.38:1.',
    textClass: 'text-white',
  },
  {
    name: 'Danger',
    scssVar: '$danger',
    hex: '#cf2a1f',
    bootstrapUtility: 'danger',
    usage: 'Liked heart, destructive actions, validation errors. 5.24:1.',
    textClass: 'text-white',
  },
  {
    name: 'Warning',
    scssVar: '$warning',
    hex: '#a85a00',
    bootstrapUtility: 'warning',
    usage: 'Regressing metrics, degraded services (AI busy). 5.09:1.',
    textClass: 'text-white',
  },
];

export const NEUTRAL_COLOR_TOKENS: ColorToken[] = [
  {
    name: 'Paper',
    scssVar: '$white · $body-bg',
    hex: '#ffffff',
    bootstrapUtility: 'body',
    usage: 'Page background. Posts sit directly on it — no cards, no hairlines.',
    textClass: 'text-dark',
  },
  {
    name: 'Panel',
    scssVar: '$gray-100 · $body-tertiary-bg',
    hex: '#f7f7f8',
    bootstrapUtility: 'body-tertiary',
    usage: 'Composer, result panels, cards, empty states, side desk.',
    textClass: 'text-dark',
  },
  {
    name: 'Wash',
    scssVar: '$gray-200 · $body-secondary-bg',
    hex: '#f3f3f4',
    bootstrapUtility: 'body-secondary',
    usage: 'Artifact chips, selected nav item, avatar fallback, search field.',
    textClass: 'text-dark',
  },
  {
    name: 'Rule',
    scssVar: '$gray-300 · $border-color',
    hex: '#e4e4e7',
    bootstrapUtility: 'border',
    usage: 'Form control borders only. Never used to split layout sections.',
    textClass: 'text-dark',
  },
  {
    name: 'Muted',
    scssVar: '$gray-600 · $body-secondary-color',
    hex: '#6b6b72',
    bootstrapUtility: 'body-secondary',
    usage: 'Handles, timestamps, counts, hints. 5.29:1 on white.',
    textClass: 'text-white',
  },
  {
    name: 'Ink',
    scssVar: '$gray-900 · $body-color',
    hex: '#0e0e10',
    bootstrapUtility: 'body',
    usage: 'Body text, headings and the primary "Post" / "Follow" button (.btn-ink).',
    textClass: 'text-white',
  },
];

export const DARK_SURFACE_TOKENS: ColorToken[] = [
  {
    name: 'Background',
    scssVar: '$body-bg-dark',
    hex: '#18191d',
    bootstrapUtility: 'body',
    usage: 'Page background in dark mode.',
    textClass: 'text-white',
  },
  {
    name: 'Panel',
    scssVar: '$body-tertiary-bg-dark',
    hex: '#202126',
    bootstrapUtility: 'body-tertiary',
    usage: 'Composer, result panels, cards. One step brighter than the background.',
    textClass: 'text-white',
  },
  {
    name: 'Wash',
    scssVar: '$body-secondary-bg-dark',
    hex: '#282a30',
    bootstrapUtility: 'body-secondary',
    usage: 'Chips and selected items. Two steps brighter.',
    textClass: 'text-white',
  },
  {
    name: 'Text',
    scssVar: '$body-color-dark',
    hex: '#f0f0f3',
    bootstrapUtility: 'body',
    usage: 'Body text and the inverted .btn-ink. 15.4:1.',
    textClass: 'text-dark',
  },
  {
    name: 'Muted',
    scssVar: '$body-secondary-color-dark',
    hex: '#a6a7b0',
    bootstrapUtility: 'body-secondary',
    usage: 'Handles, timestamps, counts. 7.33:1.',
    textClass: 'text-dark',
  },
  {
    name: 'Cobalt (text)',
    scssVar: '$link-color-dark',
    hex: '#9aa6ff',
    bootstrapUtility: 'link',
    usage: 'Links and accents. Lightened from #2a3fe5 so it reads on dark. 7.77:1.',
    textClass: 'text-dark',
  },
];

export const TYPE_SCALE_TOKENS: TypeToken[] = [
  { name: 'h1', className: 'h1', spec: '32px / 1.2 · 600 · -0.02em', sample: 'Home feed' },
  { name: 'h2', className: 'h2', spec: '24px / 1.2 · 600 · -0.02em', sample: 'Proposed solutions' },
  { name: 'h3', className: 'h3', spec: '20px / 1.2 · 600', sample: 'The desk' },
  {
    name: 'Post body',
    className: 'aic-post-body',
    spec: '15px / 22px · 400',
    sample: 'Swapped cosine-only retrieval for BM25 + dense with a bge-m3 reranker.',
  },
  {
    name: 'Body',
    className: '',
    spec: '16px / 1.5 · 400',
    sample: 'Readable default for forms, settings and long descriptions.',
  },
  {
    name: 'Meta',
    className: 'small text-body-secondary',
    spec: '14px · 400 · muted',
    sample: '@mira · 2h · in LLM Builders',
  },
  {
    name: 'Mono',
    className: 'font-monospace small',
    spec: 'JetBrains Mono 13px',
    sample: 'retriever = Hybrid(bm25, dense, rerank="bge-m3")',
  },
];

export const SPACING_TOKENS: SpacingToken[] = [
  { key: 0, scssKey: '0', rem: '0rem', px: 0, usage: 'Reset margin or padding' },
  { key: 1, scssKey: '1', rem: '0.25rem', px: 4, usage: 'Icon-to-count gaps' },
  { key: 2, scssKey: '2', rem: '0.5rem', px: 8, usage: 'Chip lists and button groups' },
  { key: 3, scssKey: '3', rem: '1rem', px: 16, usage: 'Post padding, field stacks' },
  { key: 4, scssKey: '4', rem: '1.5rem', px: 24, usage: 'Panel padding, column gutters' },
  { key: 5, scssKey: '5', rem: '2.5rem', px: 40, usage: 'Section separation (replaces dividers)' },
  { key: 6, scssKey: '6', rem: '4rem', px: 64, usage: 'Page-level breathing room' },
];

export const RADIUS_TOKENS: RadiusToken[] = [
  {
    name: 'Small',
    scssVar: '$border-radius-sm',
    utilityClass: 'rounded-1',
    value: '0.25rem (4px)',
    usage: 'Badges, flairs, delta pills.',
  },
  {
    name: 'Base',
    scssVar: '$border-radius',
    utilityClass: 'rounded-2',
    value: '0.375rem (6px)',
    usage: 'Inputs, artifact chips, selected nav items.',
  },
  {
    name: 'Large',
    scssVar: '$border-radius-lg',
    utilityClass: 'rounded-3',
    value: '0.75rem (12px)',
    usage: 'Result panels, media, code blocks, alerts.',
  },
  {
    name: 'XL',
    scssVar: '$border-radius-xl',
    utilityClass: 'rounded-4',
    value: '1rem (16px)',
    usage: 'Composer, cards, modals.',
  },
  {
    name: 'Pill',
    scssVar: '$border-radius-pill',
    utilityClass: 'rounded-pill',
    value: '50rem',
    usage: 'All buttons, topic chips, avatars (50%).',
  },
];
