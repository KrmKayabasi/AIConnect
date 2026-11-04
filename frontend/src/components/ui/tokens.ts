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

export const SEMANTIC_COLOR_TOKENS: ColorToken[] = [
  {
    name: 'Primary',
    scssVar: '$primary',
    hex: '#1f4fd8',
    bootstrapUtility: 'primary',
    usage: 'Primary CTAs, active navigation indicator, links, and focus rings.',
    textClass: 'text-white',
  },
  {
    name: 'Secondary',
    scssVar: '$secondary',
    hex: '#525d6a',
    bootstrapUtility: 'secondary',
    usage: 'Secondary controls, timestamps, handles, and supporting metadata.',
    textClass: 'text-white',
  },
  {
    name: 'Success',
    scssVar: '$success',
    hex: '#157347',
    bootstrapUtility: 'success',
    usage: 'Saved confirmations, accepted solutions, and healthy service checks.',
    textClass: 'text-white',
  },
  {
    name: 'Danger',
    scssVar: '$danger',
    hex: '#c92a2a',
    bootstrapUtility: 'danger',
    usage: 'Destructive confirmations, field validation errors, and service alerts.',
    textClass: 'text-white',
  },
];

export const NEUTRAL_COLOR_TOKENS: ColorToken[] = [
  {
    name: 'White',
    scssVar: '$white',
    hex: '#ffffff',
    bootstrapUtility: 'white',
    usage: 'Card surfaces, form inputs, modals, and top navigation bar.',
    textClass: 'text-dark',
  },
  {
    name: 'Gray 100',
    scssVar: '$gray-100',
    hex: '#f8f9fa',
    bootstrapUtility: 'light',
    usage: 'Default page background ($body-bg) and subtle tag pills.',
    textClass: 'text-dark',
  },
  {
    name: 'Gray 200',
    scssVar: '$gray-200',
    hex: '#eef1f4',
    bootstrapUtility: 'secondary-subtle',
    usage: 'Muted panels, auth side rail, and avatar initials fallback fill.',
    textClass: 'text-dark',
  },
  {
    name: 'Gray 300',
    scssVar: '$gray-300',
    hex: '#dde2e7',
    bootstrapUtility: 'border',
    usage: 'Default 1px card, input, and section hairline borders ($border-color).',
    textClass: 'text-dark',
  },
  {
    name: 'Gray 500',
    scssVar: '$gray-500',
    hex: '#8b95a1',
    bootstrapUtility: 'muted',
    usage: 'Form input placeholder text ($input-placeholder-color).',
    textClass: 'text-white',
  },
  {
    name: 'Gray 600',
    scssVar: '$gray-600',
    hex: '#525d6a',
    bootstrapUtility: 'secondary',
    usage: 'Secondary copy and muted descriptions (WCAG AA >= 6.3:1 on white).',
    textClass: 'text-white',
  },
  {
    name: 'Gray 700',
    scssVar: '$gray-700',
    hex: '#3e4650',
    bootstrapUtility: 'dark-subtle',
    usage: 'Avatar initials foreground and emphasized neutral badges.',
    textClass: 'text-white',
  },
  {
    name: 'Gray 900',
    scssVar: '$gray-900',
    hex: '#1e2329',
    bootstrapUtility: 'dark',
    usage: 'Primary body ink ($body-color), headings, and brand mark.',
    textClass: 'text-white',
  },
];

export const SPACING_TOKENS: SpacingToken[] = [
  { key: 0, scssKey: '0', rem: '0rem', px: 0, usage: 'Reset margin or padding' },
  { key: 1, scssKey: '1', rem: '0.25rem', px: 4, usage: 'Tight inline icon/badge gaps' },
  { key: 2, scssKey: '2', rem: '0.5rem', px: 8, usage: 'Button groups and tag lists' },
  { key: 3, scssKey: '3', rem: '1rem', px: 16, usage: 'Standard form field & card stack spacing' },
  { key: 4, scssKey: '4', rem: '1.5rem', px: 24, usage: 'Card interior padding and grid gutters' },
  { key: 5, scssKey: '5', rem: '2.5rem', px: 40, usage: 'Section separation and empty states' },
  { key: 6, scssKey: '6', rem: '4rem', px: 64, usage: 'Page-level vertical breathing room' },
];

export const RADIUS_TOKENS: RadiusToken[] = [
  {
    name: 'Small',
    scssVar: '$border-radius-sm',
    utilityClass: 'rounded-1',
    value: '0.375rem (6px)',
    usage: 'Compact buttons, inline code blocks, and brand mark.',
  },
  {
    name: 'Base',
    scssVar: '$border-radius',
    utilityClass: 'rounded-2',
    value: '0.5rem (8px)',
    usage: '40px form inputs, selects, buttons, and alerts.',
  },
  {
    name: 'Large',
    scssVar: '$border-radius-lg',
    utilityClass: 'rounded-3',
    value: '0.75rem (12px)',
    usage: 'Feed cards, profile header cards, and confirmation modals.',
  },
  {
    name: 'Pill',
    scssVar: '$border-radius-pill',
    utilityClass: 'rounded-pill',
    value: '50rem',
    usage: 'Topic filter chips, status pills, and circular avatars (50%).',
  },
];
