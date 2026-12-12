/**
 * Official JOVLIS brand asset slots. The logo is used exactly as supplied by JOVLIS (2026-12-11):
 * no redrawing, recolouring, cropping or simplifying. Where JOVLIS has not supplied a dedicated variant,
 * the slot reuses the original file and says so; a derived variant needs JOVLIS approval first.
 *
 * Masters (private): /mnt/project-files/jovlis/brand/ — JOVLIS_Logo_Original.webp (web/portal),
 * JOVLIS_Logo_Transparent_3000px.png (PowerPoint lectures), JOVLIS_Logo_Transparent_1254px.png.
 */
const ORIGINAL_WEBP = `${import.meta.env.BASE_URL}brand/jovlis-logo.webp`;

export type BrandSlot = { src: string; status: 'official' | 'uses_original_pending_variant'; note: string };

export const BRAND: Record<
  'fullColour' | 'transparent' | 'lightBackground' | 'darkBackground' | 'compactEmblem' | 'favicon' | 'lectureWatermark',
  BrandSlot
> = {
  fullColour: { src: ORIGINAL_WEBP, status: 'official', note: 'Original full-colour logo (transparent WebP).' },
  transparent: { src: ORIGINAL_WEBP, status: 'official', note: 'Same file: the original has a transparent background.' },
  lightBackground: { src: ORIGINAL_WEBP, status: 'official', note: 'Original works directly on light backgrounds.' },
  darkBackground: {
    src: ORIGINAL_WEBP,
    status: 'uses_original_pending_variant',
    note: 'No dark-background variant supplied. The unaltered original is shown on a white logo plate in dark mode.',
  },
  compactEmblem: {
    src: ORIGINAL_WEBP,
    status: 'uses_original_pending_variant',
    note: 'No emblem-only file supplied. The full logo is shown small; an emblem-only crop needs JOVLIS approval.',
  },
  favicon: { src: ORIGINAL_WEBP, status: 'uses_original_pending_variant', note: 'Original used as favicon until a favicon file is supplied.' },
  lectureWatermark: {
    src: ORIGINAL_WEBP,
    status: 'official',
    note: 'Original logo at low opacity (CSS/compositing only; the pixels are not edited).',
  },
};

export const BRAND_COLOURS = { royalBlue: '#0054C7', gold: '#FFC400', green: '#39D000', navy: '#081426' } as const;
