import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

// The wine's name on a wishlist card opens the wine's page. A wine without a
// public page (not wine, or not yet fully identified) keeps a plain name.

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (k) => k }),
  Trans: ({ i18nKey }) => <span>{i18nKey}</span>,
}));
vi.mock('../components/WineImage', () => ({ default: () => null }));
vi.mock('../components/AddToCellarButton', () => ({ default: () => null }));

let auth;
vi.mock('../contexts/AuthContext', () => ({ useAuth: () => auth }));

const ok = (body) => ({ ok: true, status: 200, json: async () => body });
const item = (id, wine = {}) => ({
  _id: id, status: 'wanted', priority: 'medium',
  wineDefinition: { _id: `w-${id}`, name: `Wine ${id}`, producer: 'P', type: 'red', ...wine },
});
let items;
const api = vi.fn(async (url, opts) => {
  if (url.startsWith('/api/wishlist?')) return ok({ items, total: items.length });
  if (opts?.method === 'PUT') return ok({ item: { ...items[0], ...JSON.parse(opts.body) } });
  return ok({});
});

const { default: Wishlist } = await import('./Wishlist');
const renderPage = () => render(<MemoryRouter><Wishlist /></MemoryRouter>);

beforeEach(() => {
  api.mockClear();
  auth = { apiFetch: api, user: { id: 'u1', preferences: {} } };
});

test('the name links to the wine page, by slug when the wine has one', async () => {
  items = [item('i1', { slug: 'wine-i1' }), item('i2')];
  renderPage();

  expect(await screen.findByRole('link', { name: 'Wine i1' })).toHaveAttribute('href', '/wines/wine-i1');
  expect(screen.getByRole('link', { name: 'Wine i2' })).toHaveAttribute('href', '/wines/w-i2');
});

test('no link for a drink that is not wine or a wine not yet identified', async () => {
  items = [item('i1', { slug: 'cider', nonWine: true }), item('i2', { slug: 'half', pendingIdentity: true })];
  renderPage();
  await screen.findByText('Wine i1');

  expect(screen.queryByRole('link', { name: 'Wine i1' })).toBeNull();
  expect(screen.queryByRole('link', { name: 'Wine i2' })).toBeNull();
});

test('the name is still a link after an edit', async () => {
  items = [item('i1', { slug: 'wine-i1' })];
  renderPage();
  await screen.findByRole('link', { name: 'Wine i1' });

  fireEvent.click(screen.getByTitle('wishlist.edit'));
  fireEvent.click(screen.getByRole('button', { name: 'wishlist.save' }));

  await waitFor(() => expect(screen.queryByRole('button', { name: 'wishlist.save' })).toBeNull());
  expect(screen.getByRole('link', { name: 'Wine i1' })).toHaveAttribute('href', '/wines/wine-i1');
});
