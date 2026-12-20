import fs from 'fs';
import path from 'path';
import { grapeColours, GRAPE_TONES, TYPE_COLORS } from './chartHelpers';

describe('grapeColours', () => {
  test('a well-known grape takes its own tone, also by a synonym or without accents', () => {
    expect(grapeColours([
      { name: 'Pinot Noir', color: 'Red' },
      { name: 'Shiraz', color: 'Red' },
      { name: 'Grüner Veltliner', color: 'White' },
      { name: 'Mourvèdre' },
    ])).toEqual([
      'var(--grape-pinot-noir)',
      'var(--grape-syrah)',
      'var(--grape-gruner-veltliner)',
      'var(--grape-mourvedre)',
    ]);
  });

  test('other grapes step from the wine-type colour by rank among their own skin colour', () => {
    expect(grapeColours([
      { name: 'Xinomavro', color: 'Red' },
      { name: 'Assyrtiko', color: 'White' },
      { name: 'Aglianico', color: 'Red' },
    ])).toEqual([
      'var(--wine-red-strong)',
      'var(--wine-white-strong)',
      'color-mix(in srgb, var(--wine-red-strong) 85%, var(--color-surface))',
    ]);
  });

  test('a grape with no tone and no colour is grey, and the lightest step repeats', () => {
    const reds = Array.from({ length: 7 }, (_, i) => ({ name: `Local red ${i}`, color: 'Red' }));
    const colours = grapeColours([...reds, { name: 'Mystery' }]);
    expect(colours[5]).toBe(colours[4]);
    expect(colours[7]).toBe(TYPE_COLORS.unknown);
    expect(grapeColours(undefined)).toEqual([]);
  });

  test('every grape tone is defined once, for both themes', () => {
    const css = fs.readFileSync(path.join(__dirname, '../../index.css'), 'utf8');
    const darkStart = css.indexOf('[data-theme="dark"]');
    const tokens = new Set(Object.values(GRAPE_TONES).map((v) => v.slice(4, -1)));
    for (const token of tokens) {
      expect(css.slice(0, darkStart)).toContain(`${token}:`);
      expect(css.slice(darkStart)).not.toContain(`${token}:`);
    }
  });
});
