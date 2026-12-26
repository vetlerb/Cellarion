/**
 * byCountry, byRegion and topProducers carry how many bottles of each wine
 * type a place or producer holds, so the statistics page can split each bar by
 * type.
 * Models and the rate snapshot are mocked, so no MongoDB is needed.
 */
jest.mock('../utils/exchangeRates', () => ({
  getOrCreateDailySnapshot: jest.fn().mockResolvedValue(null),
  convertCurrency: jest.fn((amt) => amt),
}));
jest.mock('../models/WineVintageProfile', () => ({ find: jest.fn() }));

const { computeOverview } = require('./statsService');
const WineVintageProfile = require('../models/WineVintageProfile');

const FR = { name: 'France', code: 'FR' };
const IT = { name: 'Italy', code: 'IT' };
const bottle = (id, type, country, region) => ({
  _id: id, cellar: 'c1', vintage: '2018',
  wineDefinition: { _id: `wd-${id}`, name: id, type, country, region: region ? { name: region } : undefined },
});

test('each country and region has its bottles counted by wine type', async () => {
  WineVintageProfile.find.mockReturnValue({ lean: () => Promise.resolve([]) });
  const stats = await computeOverview({
    activeBottles: [
      bottle('a', 'white', FR, 'Burgundy'),
      bottle('b', 'white', FR, 'Burgundy'),
      bottle('c', 'red', FR, 'Burgundy'),
      bottle('d', 'sparkling', FR, 'Champagne'),
      bottle('e', 'red', IT, 'Piedmont'),
      bottle('f', undefined, undefined),
    ],
    consumedBottles: [],
    cellars: [{ _id: 'c1', name: 'Main' }],
    targetCurrency: 'USD',
    targetRatingScale: '100',
  });
  expect(stats.byCountry).toEqual([
    { name: 'France', count: 4, code: 'FR', types: { white: 2, red: 1, sparkling: 1 } },
    { name: 'Italy', count: 1, code: 'IT', types: { red: 1 } },
    { name: 'Unknown', count: 1, code: null, types: { unknown: 1 } },
  ]);
  expect(stats.byRegion).toEqual([
    { name: 'Burgundy', count: 3, types: { white: 2, red: 1 } },
    { name: 'Champagne', count: 1, types: { sparkling: 1 } },
    { name: 'Piedmont', count: 1, types: { red: 1 } },
  ]);
});

test('each top producer has its bottles counted by wine type', async () => {
  WineVintageProfile.find.mockReturnValue({ lean: () => Promise.resolve([]) });
  const withProducer = (b, producer) => ({ ...b, wineDefinition: { ...b.wineDefinition, producer } });
  const stats = await computeOverview({
    activeBottles: [
      withProducer(bottle('a', 'red', FR, 'Bordeaux'), 'Château Lumière'),
      withProducer(bottle('b', 'dessert', FR, 'Bordeaux'), 'Château Lumière'),
      withProducer(bottle('c', 'red', FR, 'Bordeaux'), 'Château Lumière'),
      withProducer(bottle('d', 'white', IT, 'Piedmont'), 'Cascina Verde'),
      bottle('e', 'red', IT, 'Piedmont'),
    ],
    consumedBottles: [],
    cellars: [{ _id: 'c1', name: 'Main' }],
    targetCurrency: 'USD',
    targetRatingScale: '100',
  });
  expect(stats.topProducers).toEqual([
    { name: 'Château Lumière', count: 3, types: { red: 2, dessert: 1 } },
    { name: 'Cascina Verde', count: 1, types: { white: 1 } },
  ]);
});
