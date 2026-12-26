import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import CellarNav from './CellarNav';

// jsdom has no layout: a 358px strip starting at 16px, and each tab's place in it.
const STRIP = { left: 16, right: 374, width: 358 };
const TABS = {
  Racks: { left: 208, right: 272, width: 64 },
  History: { left: 372, right: 450, width: 78 },
};

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key) => ({ 'cellarDetail.racks': 'Racks', 'cellarDetail.history': 'History' }[key] || key) }),
}));

beforeEach(() => {
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function rect() {
    return this.tagName === 'NAV' ? STRIP : TABS[this.textContent];
  });
});
afterEach(() => vi.restoreAllMocks());

const strip = (active) => {
  render(<MemoryRouter><CellarNav cellarId="c1" active={active} /></MemoryRouter>);
  return screen.getByRole('navigation');
};

test('an active tab outside the strip is centred in it', () => {
  // 356px into the strip, less half of the 280px left over.
  expect(strip('history').scrollLeft).toBe(216);
});

test('the strip stays put when the active tab is in view', () => {
  expect(strip('racks').scrollLeft).toBe(0);
});

test('a page without a tab of its own leaves the strip alone', () => {
  expect(strip(undefined).scrollLeft).toBe(0);
});
