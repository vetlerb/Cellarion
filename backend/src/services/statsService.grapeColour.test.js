/**
 * byGrape carries each grape's skin colour from the taxonomy, so the
 * statistics page can colour the bar by the grape instead of by its rank.
 * Models and the rate snapshot are mocked, so no MongoDB is needed.
 */
jest.mock('../utils/exchangeRates', () => ({
  getOrCreateDailySnapshot: jest.fn().mockResolvedValue(null),
  convertCurrency: jest.fn((amt) => amt),
}));
jest.mock('../models/WineVintageProfile', () => ({ find: jest.fn() }));

const { computeOverview } = require('./statsService');
const WineVintageProfile = require('../models/WineVintageProfile');

const bottle = (id, grapes) => ({ _id: id, cellar: 'c1', vintage: '2018', wineDefinition: { _id: `wd-${id}`, name: id, grapes } });

test('each grape in byGrape has its colour, or null when the taxonomy has none', async () => {
  WineVintageProfile.find.mockReturnValue({ lean: () => Promise.resolve([]) });
  const stats = await computeOverview({
    activeBottles: [
      bottle('a', [{ name: 'Nebbiolo', color: 'Red' }]),
      bottle('b', [{ name: 'Nebbiolo', color: 'Red' }, { name: 'Riesling', color: 'White' }]),
      bottle('c', [{ name: 'Mystery Grape' }]),
    ],
    consumedBottles: [],
    cellars: [{ _id: 'c1', name: 'Main' }],
    targetCurrency: 'USD',
    targetRatingScale: '100',
  });
  expect(stats.byGrape).toEqual([
    { name: 'Nebbiolo', count: 2, color: 'Red' },
    { name: 'Riesling', count: 1, color: 'White' },
    { name: 'Mystery Grape', count: 1, color: null },
  ]);
});
