import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

// A wishlist card shows the wine's photo; without one it shows the drawn
// bottle in the wine's colour, as the cellar's cards do.

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (k) => k }),
  Trans: ({ i18nKey }) => <span>{i18nKey}</span>,
}));
vi.mock('../components/AddToCellarButton', () => ({ default: () => null }));

let auth;
vi.mock('../contexts/AuthContext', () => ({ useAuth: () => auth }));

const item = (id, wine) => ({
  _id: id, status: 'wanted', priority: 'medium',
  wineDefinition: { _id: `w-${id}`, name: `Wine ${id}`, producer: 'P', ...wine },
});
const items = [
  item('photo', { type: 'red', image: '/api/uploads/processed/a.png' }),
  item('white', { type: 'white' }),
  item('cider', { type: 'white', nonWine: true }),
];
const api = vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ items, total: items.length }) }));

const { default: Wishlist } = await import('./Wishlist');
const cardOf = (name) => screen.getByText(name).closest('.wishlist-item');

test('the photo when there is one, else the drawn bottle in the colour of the wine', async () => {
  auth = { apiFetch: api, user: { id: 'u1', preferences: {} } };
  render(<MemoryRouter><Wishlist /></MemoryRouter>);
  await screen.findByText('Wine photo');

  expect(cardOf('Wine photo').querySelector('img')).toHaveAttribute('alt', 'Wine photo');
  expect(cardOf('Wine photo').querySelector('.bottle-placeholder')).toBeNull();
  expect(cardOf('Wine white').querySelector('.bottle-placeholder--white')).not.toBeNull();
  expect(cardOf('Wine cider').querySelector('.bottle-placeholder--other')).not.toBeNull();
});
