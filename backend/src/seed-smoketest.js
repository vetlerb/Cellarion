/**
 * Smoke-test data: fills a FRESH local stack with enough wine, racks and
 * history to smoke-test layout and text changes. Run it after seed-demo.js:
 *
 *   docker exec cellarion-backend node src/seed-demo.js
 *   docker exec cellarion-backend node src/seed-smoketest.js
 *
 * Everything goes to the demo user (user@cellarion.app). Safe to run twice:
 * wines, racks and cellars are looked up by name, and the bottles of a cellar
 * are only added when it holds none of this script's wines yet.
 *
 * What it adds:
 *   12 wines across red, white, rosé, sparkling, dessert and fortified, each
 *     with a tasting profile (the two whites and the rosé have no tannin; the
 *     Châteauneuf's is curator-verified, the rest are AI);
 *     long producer, region and appellation names for line wrapping; Grenache
 *     and Chardonnay reach the three wines a grape page needs (MIN_WINES), and
 *     so do Burgundy and the Rhône Valley on the region pages
 *   reviewed drink windows in every phase (not ready, early, peak, late, past)
 *     relative to the current year, plus a relative one for the NV Champagne
 *   "Demo Cellar": three racks (4×8, 6×3, 3×6) with most bottles placed, a
 *     few left unplaced, stacks of equal bottles, an NV bottle, a magnum and a
 *     half bottle, an opened bottle with two pours, bottles on order, and
 *     bottles drunk, gifted and sold (history)
 *   "Second Cellar": a small second cellar with one rack, and an empty wine
 *     cabinet whose top shelf has a bottle lying across the front, with zones
 *     on its top two shelves
 *   "Empty Cellar": no racks and no bottles, for the empty states
 *   5 wishlist items: three wines (the Barolo with a photo), a cider that is
 *     not wine and a private draft (neither has a public wine page)
 *   a year of monthly value snapshots, so the value chart on Statistics has
 *     a line (one month per point, both cellars with bottles)
 *   a wine list (automatic) and a pick list with one bottle picked
 *   2 journal entries and 3 reviews (one private, one by the admin)
 *   6 notifications of different kinds, read and unread
 *   2 discussions with replies, one with a quote
 *   a support ticket with an answer from the admin
 *   for the admin and sommelier queues: a wine request, a correction
 *     proposal and a price-tracking request
 *   2 more wine requests (rejected, resolved) with a curator's note,
 *     2 private wine drafts, and 2 curator questions (open, answered)
 *   2 published blog posts, one with headings, a quote and a table
 *
 * Every name and text is made up and in English: no real people, shops or
 * places, so nothing here points to whoever runs it.
 */

'use strict';

const mongoose = require('mongoose');
const { generateWineKey, draftWineKey } = require('./utils/normalize');

const User = require('./models/User');
const Country = require('./models/Country');
const Region = require('./models/Region');
const Grape = require('./models/Grape');
const WineDefinition = require('./models/WineDefinition');
const WineVintageProfile = require('./models/WineVintageProfile');
const Cellar = require('./models/Cellar');
const Bottle = require('./models/Bottle');
const Rack = require('./models/Rack');
const WishlistItem = require('./models/WishlistItem');
const CellarValueSnapshot = require('./models/CellarValueSnapshot');
const WineList = require('./models/WineList');
const PickList = require('./models/PickList');
const JournalEntry = require('./models/JournalEntry');
const Review = require('./models/Review');
const Notification = require('./models/Notification');
const Discussion = require('./models/Discussion');
const DiscussionReply = require('./models/DiscussionReply');
const SupportTicket = require('./models/SupportTicket');
const WineRequest = require('./models/WineRequest');
const WineCorrectionProposal = require('./models/WineCorrectionProposal');
const PriceTrackingRequest = require('./models/PriceTrackingRequest');
const WineOwnerInquiry = require('./models/WineOwnerInquiry');
const BlogPost = require('./models/BlogPost');
const AuditLog = require('./models/AuditLog');
const CellarLayout = require('./models/CellarLayout');
const BottleImage = require('./models/BottleImage');
const fs = require('fs');
const path = require('path');
const sharp = require('sharp');

const MONGO_URI = process.env.MONGO_URI || 'mongodb://localhost:27017/winecellar';
const Y = new Date().getFullYear();
const daysAgo = (n) => new Date(Date.now() - n * 86400000);

const COUNTRIES = [
  { name: 'France', code: 'FR' },
  { name: 'Italy', code: 'IT' },
  { name: 'Spain', code: 'ES' },
  { name: 'Germany', code: 'DE' },
  { name: 'Portugal', code: 'PT' },
  { name: 'New Zealand', code: 'NZ' },
];

const REGIONS = [
  { name: 'Piedmont', code: 'IT' },
  { name: 'Rhône Valley', code: 'FR' },
  { name: 'Rioja', code: 'ES' },
  { name: 'Burgundy', code: 'FR' },
  { name: 'Mosel', code: 'DE' },
  { name: 'Champagne', code: 'FR' },
  { name: 'Provence', code: 'FR' },
  { name: 'Bordeaux', code: 'FR' },
  { name: 'Douro', code: 'PT' },
  { name: 'Marlborough', code: 'NZ' },
];

const GRAPES = [
  'Nebbiolo', 'Grenache', 'Syrah', 'Mourvèdre', 'Tempranillo', 'Graciano',
  'Pinot Noir', 'Riesling', 'Chardonnay', 'Pinot Meunier', 'Cinsault',
  'Sémillon', 'Sauvignon Blanc', 'Touriga Nacional', 'Touriga Franca',
  'Cabernet Sauvignon', 'Merlot', 'Cabernet Franc', 'Petit Verdot',
];

const profile = (body, tannin, acidity, sweetness, description, flavors, foodPairings) =>
  ({ body, tannin, acidity, sweetness, description, flavors, foodPairings, confidence: 0.8 });

const WINES = [
  {
    key: 'barolo', name: 'Barolo Riserva Monprivato Cà d\'Morissio', producer: 'Giuseppe Mascarello e Figlio',
    country: 'IT', region: 'Piedmont', appellation: 'Barolo DOCG', type: 'red', grapes: ['Nebbiolo'],
    aiProfile: profile('full', 'high', 'high', 'dry',
      'Tar and roses over firm tannins; needs many years in the cellar.',
      ['tar', 'rose', 'sour cherry', 'liquorice'], ['braised beef', 'truffle risotto', 'aged cheese']),
  },
  {
    key: 'cdp', name: 'Châteauneuf-du-Pape La Crau', producer: 'Domaine du Vieux Télégraphe',
    country: 'FR', region: 'Rhône Valley', appellation: 'Châteauneuf-du-Pape AOC', type: 'red',
    grapes: ['Grenache', 'Syrah', 'Mourvèdre'],
    aiProfile: profile('full', 'medium', 'medium', 'dry',
      'Warm, generous Grenache with garrigue and kirsch.',
      ['kirsch', 'garrigue', 'leather'], ['lamb', 'game stew']),
  },
  {
    key: 'cdr', name: 'Côtes du Rhône Réserve', producer: 'Famille Perrin',
    country: 'FR', region: 'Rhône Valley', appellation: 'Côtes du Rhône AOC', type: 'red',
    grapes: ['Grenache', 'Syrah', 'Mourvèdre'],
    aiProfile: profile('medium', 'medium', 'medium', 'dry',
      'Juicy red fruit and pepper; an easy everyday Rhône.',
      ['red plum', 'black pepper'], ['pizza', 'sausages']),
  },
  {
    key: 'meursault', name: 'Meursault', producer: 'Domaine Roulot',
    country: 'FR', region: 'Burgundy', appellation: 'Meursault AOC', type: 'white', grapes: ['Chardonnay'],
    aiProfile: profile('medium', null, 'medium', 'dry',
      'Hazelnut and ripe pear over fine acidity.',
      ['hazelnut', 'pear', 'butter'], ['lobster', 'chicken in cream']),
  },
  {
    key: 'rioja', name: 'Gran Reserva 904', producer: 'La Rioja Alta',
    country: 'ES', region: 'Rioja', appellation: 'Rioja DOCa', type: 'red', grapes: ['Tempranillo', 'Graciano'],
    aiProfile: profile('medium', 'medium', 'high', 'dry',
      'Long barrel ageing gives vanilla, dried fruit and a silky finish.',
      ['dried cherry', 'vanilla', 'tobacco'], ['roast lamb', 'jamón']),
  },
  {
    key: 'pinot', name: 'Bourgogne Pinot Noir', producer: 'Domaine Faiveley',
    country: 'FR', region: 'Burgundy', appellation: 'Bourgogne AOC', type: 'red', grapes: ['Pinot Noir'],
    aiProfile: profile('light', 'low', 'high', 'dry',
      'Light red fruit; best drunk young.',
      ['raspberry', 'cranberry'], ['roast chicken', 'mushrooms']),
  },
  {
    key: 'riesling', name: 'Wehlener Sonnenuhr Riesling Spätlese', producer: 'Joh. Jos. Prüm',
    country: 'DE', region: 'Mosel', appellation: null, type: 'white', grapes: ['Riesling'],
    aiProfile: profile('light', null, 'high', 'off-dry',
      'Slate, green apple and a touch of sweetness balanced by bright acidity.',
      ['green apple', 'slate', 'peach'], ['spicy food', 'pork']),
  },
  {
    key: 'chablis', name: 'Chablis Premier Cru Montée de Tonnerre', producer: 'Domaine François Raveneau',
    country: 'FR', region: 'Burgundy', appellation: 'Chablis Premier Cru AOC', type: 'white', grapes: ['Chardonnay'],
    aiProfile: profile('medium', null, 'high', 'dry',
      'Oyster shell and lemon, tense and long.',
      ['lemon', 'oyster shell', 'hazelnut'], ['oysters', 'white fish']),
  },
  {
    key: 'champagne', name: 'Brut Réserve', producer: 'Charles Heidsieck',
    country: 'FR', region: 'Champagne', appellation: 'Champagne AOC', type: 'sparkling',
    grapes: ['Chardonnay', 'Pinot Noir', 'Pinot Meunier'],
    aiProfile: profile('medium', null, 'high', 'dry',
      'Brioche and baked apple from long ageing on the lees.',
      ['brioche', 'baked apple'], ['aperitif', 'fried food']),
  },
  {
    key: 'rose', name: 'Whispering Angel', producer: 'Château d\'Esclans',
    country: 'FR', region: 'Provence', appellation: 'Côtes de Provence AOC', type: 'rosé',
    grapes: ['Grenache', 'Cinsault'],
    aiProfile: profile('light', null, 'medium', 'dry',
      'Pale and crisp with strawberry and citrus.',
      ['strawberry', 'citrus'], ['salads', 'grilled fish']),
  },
  {
    key: 'sauternes', name: 'Château Suduiraut', producer: 'Château Suduiraut',
    country: 'FR', region: 'Bordeaux', appellation: 'Sauternes AOC', type: 'dessert',
    grapes: ['Sémillon', 'Sauvignon Blanc'],
    aiProfile: profile('full', null, 'medium', 'sweet',
      'Honeyed apricot and saffron from noble rot.',
      ['apricot', 'honey', 'saffron'], ['foie gras', 'blue cheese']),
  },
  {
    key: 'port', name: 'Vintage Port', producer: 'Taylor\'s',
    country: 'PT', region: 'Douro', appellation: 'Porto DOC', type: 'fortified',
    grapes: ['Touriga Nacional', 'Touriga Franca'],
    aiProfile: profile('full', 'high', 'medium', 'sweet',
      'Dense black fruit and spice; built for decades.',
      ['blackberry', 'cassis', 'spice'], ['stilton', 'dark chocolate']),
  },
];

// Drink windows relative to this year, so every phase stays in use.
const phases = (early, peak, late) => ({
  earlyFrom: Y + early[0], earlyUntil: Y + early[1],
  peakFrom: Y + peak[0], peakUntil: Y + peak[1],
  lateFrom: Y + late[0], lateUntil: Y + late[1],
});
const PROFILES = [
  { wine: 'barolo', vintage: String(Y - 7), ...phases([3, 7], [8, 20], [21, 30]) },      // not ready
  { wine: 'barolo', vintage: String(Y - 5), ...phases([5, 9], [10, 22], [23, 32]) },     // on order, not ready
  { wine: 'cdp', vintage: String(Y - 10), ...phases([-6, -3], [-2, 5], [6, 10]) },       // peak
  { wine: 'rioja', vintage: String(Y - 16), ...phases([-10, -6], [-5, -1], [0, 6]) },    // late
  { wine: 'pinot', vintage: String(Y - 12), ...phases([-10, -8], [-7, -5], [-4, -2]) },  // past
  { wine: 'riesling', vintage: String(Y - 6), ...phases([-4, 1], [2, 12], [13, 20]) },   // early
  { wine: 'chablis', vintage: String(Y - 8), ...phases([-5, -3], [-2, 4], [5, 9]) },     // peak
  { wine: 'rose', vintage: String(Y - 2), ...phases([-2, -2], [-1, 0], [1, 1]) },        // peak, short
  { wine: 'sauternes', vintage: String(Y - 11), ...phases([-8, -1], [0, 15], [16, 30]) },// peak
  { wine: 'port', vintage: String(Y - 9), ...phases([6, 14], [15, 40], [41, 60]) },      // not ready
  // NV: years after purchase, per bottle.
  { wine: 'champagne', vintage: 'NV', relative: true, earlyFrom: 0, earlyUntil: 0, peakFrom: 0, peakUntil: 3, lateFrom: 4, lateUntil: 6 },
];

// One entry per group of equal bottles. rack: [rackName, firstPosition].
// status other than active: no rack. opened: the first bottle of the group.
const DEMO_BOTTLES = [
  { wine: 'barolo', vintage: Y - 7, count: 6, price: 129, currency: 'USD', bought: [Y - 2, 3, 14], where: 'Downtown Wine Merchants', rack: ['Main Rack', 1] },
  { wine: 'barolo', vintage: Y - 5, count: 6, price: 135, currency: 'USD', status: 'ordered', expected: 2 },
  { wine: 'chablis', vintage: Y - 8, count: 1, price: 92, currency: 'EUR', where: 'Downtown Wine Merchants', status: 'ordered', expected: 1 },  // a single bottle on order: no count field
  { wine: 'cdp', vintage: Y - 10, count: 3, price: 65, currency: 'EUR', rating: 4.5, bought: [Y - 6, 9, 2], rack: ['Main Rack', 9], opened: true },
  { wine: 'cdp', vintage: Y - 10, count: 1, price: 65, currency: 'EUR', status: 'drank', consumed: 12, consumedRating: 4.5, consumedNote: 'Lovely with the lamb on Sunday.' },
  { wine: 'rioja', vintage: Y - 16, count: 2, price: 58, currency: 'EUR', rating: 94, ratingScale: '100', rack: ['Main Rack', 13] },
  { wine: 'rioja', vintage: Y - 16, count: 1, price: 58, currency: 'EUR', status: 'sold', consumed: 40 },
  { wine: 'pinot', vintage: Y - 12, count: 1, price: 29, currency: 'EUR', rack: ['Main Rack', 17] },
  { wine: 'riesling', vintage: Y - 6, count: 4, price: 42, currency: 'EUR', rating: 4, rack: ['Wine Fridge', 1], bought: [Y - 1, 6, 8], where: 'Weinhaus am Markt', url: 'https://shop.example.com/riesling-kabinett', occasion: 'Anniversary dinner in May' },
  { wine: 'riesling', vintage: Y - 6, count: 1, size: '1500ml', price: 95, currency: 'EUR', rack: ['Wine Fridge', 5] },
  { wine: 'chablis', vintage: Y - 8, count: 2, price: 89, currency: 'EUR', rack: ['Wine Fridge', 7] },
  { wine: 'champagne', vintage: 'NV', count: 3, price: 55, currency: 'USD', bought: [Y - 1, 11, 20], rack: ['Wine Fridge', 10] },
  { wine: 'champagne', vintage: 'NV', count: 1, price: 55, currency: 'USD', status: 'gifted', consumed: 25, consumedNote: 'A birthday present.' },
  { wine: 'rose', vintage: Y - 2, count: 2, price: 25, currency: 'USD' },
  { wine: 'sauternes', vintage: Y - 11, count: 1, size: '375ml', price: 45, currency: 'EUR', rack: ['Storage Rack', 1] },
  { wine: 'port', vintage: Y - 9, count: 2, price: 75, currency: 'GBP', rack: ['Storage Rack', 7] },
];

const SECOND_BOTTLES = [
  { wine: 'rose', vintage: Y - 2, count: 2, price: 25, currency: 'USD', rack: ['Shelf', 1] },
  { wine: 'champagne', vintage: 'NV', count: 1, price: 55, currency: 'USD', rack: ['Shelf', 3] },
  { wine: 'pinot', vintage: Y - 12, count: 1, price: 29, currency: 'EUR' },
];

const DEMO_RACKS = [
  { name: 'Main Rack', rows: 4, cols: 8 },
  { name: 'Wine Fridge', rows: 6, cols: 3 },
  { name: 'Storage Rack', rows: 3, cols: 6 },
];
const SECOND_RACKS = [{ name: 'Shelf', rows: 2, cols: 6 }];

async function findOrCreate(Model, query, doc, label) {
  let found = await Model.findOne(query);
  if (!found) {
    found = await Model.create(doc);
    console.log(`  ${label}`);
  }
  return found;
}

async function fillCellar(cellar, user, racksSpec, bottlesSpec, wines) {
  const racks = {};
  for (const r of racksSpec) {
    racks[r.name] = await findOrCreate(Rack,
      { cellar: cellar._id, name: r.name, deletedAt: null },
      { cellar: cellar._id, user: user._id, name: r.name, type: 'grid', rows: r.rows, cols: r.cols, slots: [] },
      `Rack: ${cellar.name} › ${r.name} (${r.rows}×${r.cols})`);
  }

  const ourWines = Object.values(wines).map(w => w._id);
  if (await Bottle.exists({ cellar: cellar._id, wineDefinition: { $in: ourWines } })) {
    // Purchase link and occasion came later: fill them in on a database
    // seeded before them.
    for (const spec of bottlesSpec.filter(s => s.url || s.occasion)) {
      const res = await Bottle.updateMany(
        { cellar: cellar._id, wineDefinition: wines[spec.wine]._id, vintage: String(spec.vintage),
          bottleSize: spec.size || '750ml', status: 'active', occasion: { $in: [null, ''] } },
        { $set: { purchaseUrl: spec.url, occasion: spec.occasion, purchaseLocation: spec.where } });
      if (res.modifiedCount) console.log(`  Bottles: ${cellar.name} › ${spec.wine} ${spec.vintage}: purchase link and occasion added`);
    }
    console.log(`  Bottles in ${cellar.name} already seeded, skipped`);
    return;
  }

  for (const spec of bottlesSpec) {
    const wine = wines[spec.wine];
    const status = spec.status || 'active';
    for (let i = 0; i < spec.count; i++) {
      const doc = {
        cellar: cellar._id,
        user: user._id,
        wineDefinition: wine._id,
        vintage: String(spec.vintage),
        price: spec.price,
        currency: spec.currency,
        bottleSize: spec.size || '750ml',
        status,
      };
      if (spec.rating != null) { doc.rating = spec.rating; doc.ratingScale = spec.ratingScale || '5'; }
      if (spec.bought) doc.purchaseDate = new Date(Date.UTC(spec.bought[0], spec.bought[1] - 1, spec.bought[2], 12));
      if (spec.where) doc.purchaseLocation = spec.where;
      if (spec.url) doc.purchaseUrl = spec.url;
      if (spec.occasion) doc.occasion = spec.occasion;
      if (status === 'ordered') {
        const d = new Date();
        doc.expectedArrival = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + spec.expected, 1, 12));
      }
      if (status !== 'active' && status !== 'ordered') {
        doc.consumedAt = daysAgo(spec.consumed);
        doc.consumedLoggedAt = daysAgo(spec.consumed);
        doc.consumedReason = status;
        if (spec.consumedRating != null) { doc.consumedRating = spec.consumedRating; doc.consumedRatingScale = '5'; }
        if (spec.consumedNote) doc.consumedNote = spec.consumedNote;
      }
      if (spec.opened && i === 0) {
        doc.openedAt = daysAgo(3);
        doc.preservationMethod = 'coravin';
        doc.pours = [{ at: daysAgo(3), ml: 125 }, { at: daysAgo(1), ml: 150 }];
      }
      const bottle = await Bottle.create(doc);
      if (spec.rack && status === 'active') {
        const rack = racks[spec.rack[0]];
        await Rack.updateOne({ _id: rack._id }, { $push: { slots: { position: spec.rack[1] + i, bottle: bottle._id } } });
      }
    }
    console.log(`  Bottles: ${cellar.name} › ${wine.name} ${spec.vintage} ×${spec.count}${status !== 'active' ? ` (${status})` : ''}`);
  }
}

// Everything beyond cellars and bottles: each block is skipped when the user
// already has one of its documents, so the script stays safe to run twice.
async function seedExtras({ user, admin, wines, demo, second }) {
  await findOrCreate(Cellar, { user: user._id, name: 'Empty Cellar', deletedAt: null },
    { name: 'Empty Cellar', description: 'Nothing here yet', user: user._id }, 'Cellar: Empty Cellar');

  // Two of admin's cellars shared with the user, so the Cellars list shows the
  // editor and viewer badges.
  for (const [name, description, role] of [
    ['Tasting Room', 'Bottles for the monthly tasting group', 'editor'],
    ['Office Wine Fridge', 'Whites and bubbles for the office', 'viewer'],
  ]) {
    const shared = await findOrCreate(Cellar, { user: admin._id, name, deletedAt: null },
      { name, description, user: admin._id, members: [{ user: user._id, role }] }, `Cellar: ${name} (shared, ${role})`);
    if (!shared.members?.some(m => String(m.user) === String(user._id))) {
      await Cellar.updateOne({ _id: shared._id }, { $push: { members: { user: user._id, role } } });
    }
  }

  // Admin also moderates, so the admin's discussion posts carry the Mod badge
  // next to the Admin badge.
  await User.updateOne({ _id: admin._id, roles: { $ne: 'moderator' } }, { $push: { roles: 'moderator' } });

  // Value history: the first of each month for the last twelve months, in USD.
  const now = new Date();
  for (const [cellar, base, step, count] of [[demo, 2400, 85, 30], [second, 160, 6, 3]]) {
    for (let m = 11; m >= 0; m--) {
      const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - m, 1));
      const total = base + step * (11 - m) + (m % 3 === 0 ? -40 : 0);
      await CellarValueSnapshot.updateOne(
        { cellar: cellar._id, date: d.toISOString().slice(0, 10) },
        { $setOnInsert: { user: user._id, totalValue: total, replacementValue: Math.round(total * 1.25), bottleCount: count - (m > 6 ? 2 : 0) } },
        { upsert: true });
    }
  }
  console.log('  Value history: 12 months for Demo Cellar and Second Cellar');

  await findOrCreate(WineList, { user: user._id, cellar: demo._id, name: 'House Wine List' },
    { user: user._id, cellar: demo._id, name: 'House Wine List', structureMode: 'auto', autoGrouping: { groupBy: 'type' } },
    'Wine list: House Wine List');

  if (!await PickList.exists({ user: user._id })) {
    const bottles = await Bottle.find({ cellar: demo._id, status: 'active' }).sort({ _id: 1 }).limit(3).select('_id');
    await PickList.create({
      user: user._id,
      name: 'Saturday dinner',
      items: bottles.map((b, i) => ({ bottle: b._id, pickedAt: i === 0 ? daysAgo(1) : null })),
    });
    console.log('  Pick list: Saturday dinner (3 bottles, 1 picked)');
  }

  if (!await JournalEntry.exists({ user: user._id })) {
    await JournalEntry.create([
      {
        user: user._id, date: daysAgo(12), title: 'Sunday lunch', occasion: 'dinner', mood: 5,
        people: [{ name: 'Alex' }, { name: 'Sam' }],
        pairings: [{ dish: 'Slow-roasted lamb shoulder with rosemary', wine: wines.cdp._id, wineName: wines.cdp.name, vintage: String(Y - 10), notes: 'Opened two hours ahead.' }],
        notes: 'The wine needed air but was lovely after an hour.',
      },
      {
        user: user._id, date: daysAgo(45), title: 'Riesling side by side', occasion: 'tasting', mood: 4,
        pairings: [
          { dish: 'Spiced duck', wine: wines.riesling._id, wineName: wines.riesling.name, vintage: String(Y - 6) },
          { dish: 'Goat cheese', wine: wines.chablis._id, wineName: wines.chablis.name, vintage: String(Y - 8) },
        ],
        notes: 'A long entry to see how the text wraps. '.repeat(6).trim(),
      },
    ]);
    console.log('  Journal: 2 entries');
  }

  if (!await Review.exists({ author: user._id })) {
    await Review.create([
      { author: user._id, wineDefinition: wines.barolo._id, vintage: String(Y - 7), rating: 4.5, ratingScale: '5',
        tasting: { aroma: 'Rose, tar and dried cherry.', palate: 'Firm tannins, bright acidity.', finish: 'Long.', overall: 'Needs years, but already beautiful.' } },
      { author: user._id, wineDefinition: wines.riesling._id, vintage: String(Y - 6), rating: 92, ratingScale: '100', visibility: 'private',
        tasting: { overall: 'Off-dry and racy. Private note.' } },
      { author: admin._id, wineDefinition: wines.barolo._id, vintage: String(Y - 7), rating: 17.5, ratingScale: '20',
        tasting: { overall: 'Classic and austere.' } },
    ]);
    console.log('  Reviews: 3');
  }

  // The cellar's audit log: one row for each kind of action the page draws an
  // icon for, and a few security rows for the admin audit tab.
  if (!await AuditLog.exists({ 'resource.cellarId': demo._id })) {
    const bottle = await Bottle.findOne({ cellar: demo._id }).sort({ _id: 1 }).select('_id');
    const by = { userId: user._id, role: 'user', ipAddress: '10.0.0.12' };
    const row = (action, hoursAgo, detail = {}) => ({
      action, actor: by, detail, timestamp: new Date(Date.now() - hoursAgo * 3600000),
      resource: { type: action.startsWith('cellar.') ? 'cellar' : 'bottle', id: action.startsWith('cellar.') ? demo._id : bottle._id, cellarId: demo._id },
    });
    await AuditLog.create([
      row('bottle.add', 1, { wineName: wines.rioja.name, vintage: Y - 16 }),
      row('bottle.update', 3, { changes: { price: { from: 32, to: 38 }, location: { from: '', to: 'Top shelf' } } }),
      row('bottle.consume', 6, { reason: 'drank' }),
      row('bottle.move.out', 9, { wineName: wines.pinot.name, vintage: Y - 12, toCellarName: second.name }),
      row('bottle.move.in', 10, { wineName: wines.chablis.name, vintage: Y - 3, fromCellarName: second.name }),
      row('bottle.bulk_move', 12, { moved: 4, requested: 4 }),
      row('bottle.bulk_update', 20, { done: 3, requested: 3, fields: ['location'] }),
      row('bottle.bulk_consume', 26, { done: 2, requested: 2, reason: 'gifted' }),
      row('bottle.restore', 30),
      row('bottle.arrive', 40),
      row('bottle.arrive.undo', 41),
      row('bottle.bulk_arrive', 48, { done: 6, requested: 6 }),
      row('bottle.change_wine', 55, { fromWine: 'Rioja Crianza', toWine: wines.rioja.name, vintage: Y - 16 }),
      row('bottle.import', 70),
      row('image.attach', 72, { via: 'web' }),
      row('bottle.delete', 80),
      row('cellar.share.add', 96, { sharedWith: 'marta.lind@example.com', role: 'viewer' }),
      row('cellar.share.update', 100, { from: 'viewer', to: 'editor' }),
      row('cellar.share.remove', 120, { sharedWith: 'marta.lind@example.com' }),
    ]);
    await AuditLog.create([
      { action: 'auth.login.failed', actor: { role: 'anonymous', ipAddress: '203.0.113.45' }, detail: { username: 'olsen.h' }, timestamp: daysAgo(1) },
      { action: 'auth.account_locked', actor: { role: 'anonymous', ipAddress: '203.0.113.45' }, detail: { username: 'olsen.h' }, timestamp: daysAgo(1) },
    ]);
    console.log('  Audit log: 19 cellar rows, 2 security rows');
  }

  if (!await Notification.exists({ user: user._id })) {
    const v = (w, vintage) => `/cellars/${demo._id}/vintages/${wines[w]._id}/${encodeURIComponent(String(vintage))}`;
    await Notification.create([
      { user: user._id, type: 'drink_window_peak', title: 'At peak maturity', createdAt: daysAgo(0),
        message: `${wines.rioja.name} ${Y - 16} has entered its peak drinking window — time to enjoy it!`, link: v('rioja', Y - 16) },
      { user: user._id, type: 'drink_window_ending', title: 'Peak ending soon', createdAt: daysAgo(2),
        message: `${wines.pinot.name} ${Y - 12} is nearing the end of its peak window — don't miss it!`, link: v('pinot', Y - 12) },
      { user: user._id, type: 'drink_window_past', title: 'Past its window', createdAt: daysAgo(5), read: true,
        message: `${wines.sauternes.name} ${Y - 11} has passed its drinking window — drink soon if at all.`, link: v('sauternes', Y - 11) },
      { user: user._id, type: 'image_approved', title: 'Image approved', createdAt: daysAgo(8),
        message: `Your photo of ${wines.champagne.name} was approved.`, link: `/wines/${wines.champagne._id}` },
      { user: user._id, type: 'support_ticket_response', title: 'Support ticket update', createdAt: daysAgo(10), read: true,
        message: 'Your support ticket "Moving bottles between racks" has received a response.', link: '/support' },
      { user: user._id, actor: admin._id, type: 'discussion_reply', title: 'New reply', createdAt: daysAgo(3),
        message: 'admin replied to "Which glass for a young Barolo?"', link: '/community/discussions' },
    ]);
    console.log('  Notifications: 6 (2 read)');
  }

  if (!await Discussion.exists({ author: { $in: [user._id, admin._id] } })) {
    const d1 = await Discussion.create({
      author: user._id, category: 'general', title: 'Which glass for a young Barolo?', wineDefinition: wines.barolo._id,
      body: 'I have a few bottles of a young Barolo. Does a large Burgundy glass help, or is decanting enough?',
    });
    const r1 = await DiscussionReply.create({ discussion: d1._id, author: admin._id,
      body: 'Decant for two to three hours, then a large bowl. Both help.' });
    await DiscussionReply.create({ discussion: d1._id, author: user._id,
      body: 'Thanks, I will try both next weekend.',
      quote: { replyId: r1._id, authorId: admin._id, authorName: 'admin', body: r1.body } });
    await Discussion.updateOne({ _id: d1._id }, { $set: { replyCount: 2, lastActivityAt: daysAgo(1) } });

    await Discussion.create({
      author: admin._id, category: 'cellar-tips', title: 'How do you label the racks in a deep cellar?',
      body: 'Letters for rows, numbers for columns, or something else? Curious what works for others.',
      isPinned: true, lastActivityAt: daysAgo(6),
    });
    console.log('  Discussions: 2 (one pinned, one with 2 replies and a quote)');
  }

  await findOrCreate(SupportTicket, { user: user._id, subject: 'Moving bottles between racks' }, {
    user: user._id, category: 'help', subject: 'Moving bottles between racks', status: 'in_progress',
    message: 'How do I move several bottles from one rack to another at once?',
    adminResponse: 'Use select mode on the cellar page, then Move on the toolbar at the bottom.',
    respondedBy: admin._id, respondedAt: daysAgo(10),
    replies: [{ author: 'admin', by: admin._id, message: 'Use select mode on the cellar page, then Move on the toolbar at the bottom.', createdAt: daysAgo(10) }],
  }, 'Support ticket: Moving bottles between racks');

  // A beta ticket tied to a feature, so the support queue shows the feature
  // filter chip after a click on the ticket's feature.
  await findOrCreate(SupportTicket, { user: user._id, subject: 'Wall rack: slots shift after a resize' }, {
    user: user._id, category: 'beta', feature: 'wallRack', subject: 'Wall rack: slots shift after a resize', status: 'open',
    message: 'When I make the wall rack one column wider, the bottles in the last column move one slot to the left.',
  }, 'Support ticket: beta feedback on the wall rack');

  await findOrCreate(WineRequest, { user: user._id, wineName: 'Etna Rosso' }, {
    user: user._id, requestType: 'new_wine', wineName: 'Etna Rosso', producer: 'An Example Estate',
    hints: { country: 'Italy', region: 'Sicily', type: 'red' },
  }, 'Wine request: Etna Rosso (pending)');

  await findOrCreate(WineCorrectionProposal, { wineDefinition: wines.cdr._id, kind: 'field_correction', status: 'pending' }, {
    proposer: user._id, wineDefinition: wines.cdr._id, kind: 'field_correction',
    proposedFields: { name: 'Côtes du Rhône Réserve Rouge' },
    evidenceUrl: 'https://example.com/label',
    reason: 'The label says Réserve Rouge; the colour is part of the name.',
    currentSnapshot: { name: wines.cdr.name },
  }, 'Correction proposal: Côtes du Rhône (pending)');

  await findOrCreate(PriceTrackingRequest, { wineDefinition: wines.meursault._id, vintage: String(Y - 5) }, {
    wineDefinition: wines.meursault._id, vintage: String(Y - 5),
    requesters: [{ user: user._id, note: 'Bought two bottles, curious about the price.' }],
  }, 'Price tracking request: Meursault');

  // Wine requests in the other states, so the status pills and the curator's
  // note show on the wine requests page.
  await findOrCreate(WineRequest, { user: user._id, wineName: 'Garnacha Viñas Viejas' }, {
    user: user._id, requestType: 'new_wine', wineName: 'Garnacha Viñas Viejas', producer: 'Bodegas Peñascal',
    hints: { country: 'Spain', type: 'red' },
    status: 'rejected', resolvedBy: admin._id, resolvedAt: daysAgo(4),
    adminNotes: 'No such wine from this producer: their old-vine Garnacha is sold as Peñascal Alto, which is already in the registry.',
  }, 'Wine request: Garnacha Viñas Viejas (rejected)');
  await findOrCreate(WineRequest, { user: user._id, wineName: 'Grüner Veltliner Ried Hochrain' }, {
    user: user._id, requestType: 'new_wine', wineName: 'Grüner Veltliner Ried Hochrain', producer: 'Weingut Hallerbach',
    hints: { country: 'Austria', type: 'white' },
    status: 'resolved', resolvedBy: admin._id, resolvedAt: daysAgo(12),
    adminNotes: 'Added with the single-vineyard name as it appears on the label.',
  }, 'Wine request: Grüner Veltliner Ried Hochrain (resolved)');

  // Two private wine drafts, for the wine drafts page.
  for (const d of [
    { name: 'Cuvée des Pierres Blanches', producer: 'Domaine Lavergne-Morel', type: 'white', country: wines.cdr.country },
    { name: 'Langhe Nebbiolo', producer: 'Cascina Valdesera', type: 'red', country: wines.barolo.country },
  ]) {
    const normalizedKey = draftWineKey(d.name, d.producer, user._id, '');
    await findOrCreate(WineDefinition, { normalizedKey }, {
      ...d, normalizedKey, createdBy: user._id, createdVia: 'ui',
      pendingIdentity: true, draft: true, draftExpiresAt: new Date(Date.now() + 5 * 86400000),
    }, `Wine draft: ${d.producer} ${d.name}`);
  }

  // Curator questions to the demo user, one open and one answered, for the
  // questions page and the page a question notification opens.
  const askAbout = async (wine, question, answer) => {
    const bottle = await Bottle.findOne({ user: user._id, wineDefinition: wine._id });
    await findOrCreate(WineOwnerInquiry, { wineDefinition: wine._id, question }, {
      wineDefinition: wine._id, askedBy: admin._id, question,
      status: answer ? 'answered' : 'open',
      recipients: [{
        user: user._id, bottle: bottle ? bottle._id : undefined, notifiedAt: daysAgo(answer ? 9 : 2),
        response: answer || null, respondedAt: answer ? daysAgo(8) : null,
      }],
    }, `Curator question: ${wine.name}${answer ? ' (answered)' : ''}`);
  };
  await askAbout(wines.cdr, 'Does the back label give the grape blend? We have Grenache and Syrah, but not the shares.', null);
  await askAbout(wines.rioja, 'Is the alcohol on the label 13.5% or 14%? Two sources disagree.',
    '13.5% on my bottle, printed at the bottom of the front label.');

  // Two label photos of the Barolo, one the wine's picture and one the
  // photo of a vintage, for the admin's images-by-wine page. The files are
  // drawn here, since the smoke data has no photos otherwise.
  const dir = '/app/uploads/processed';
  // Shapes only: the backend image has no fonts, so text would draw as boxes.
  const label = (bg, band) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="300" height="400">
    <rect width="300" height="400" fill="${bg}"/><rect x="40" y="90" width="220" height="220" fill="#f4ecd8" stroke="#5a1e24" stroke-width="4"/>
    <rect x="80" y="140" width="140" height="14" fill="#5a1e24"/><rect x="100" y="175" width="100" height="8" fill="#8a5a4a"/>
    <rect x="70" y="240" width="160" height="22" fill="${band}"/></svg>`);
  const photos = [
    { file: 'smoke-barolo-front.png', svg: label('#3b2a22', '#b08d57'), assignedToWine: true, vintage: null },
    { file: 'smoke-barolo-vintage.png', svg: label('#4a3a30', '#7a2e38'), assignedToVintage: true, vintage: String(Y - 7) },
  ];
  if (fs.existsSync(path.dirname(dir))) {
    fs.mkdirSync(dir, { recursive: true });
    for (const p of photos) {
      const url = `/api/uploads/processed/${p.file}`;
      await sharp(p.svg).png().toFile(path.join(dir, p.file));
      await findOrCreate(BottleImage, { processedUrl: url }, {
        wineDefinition: wines.barolo._id, uploadedBy: user._id, originalUrl: url, processedUrl: url,
        status: 'approved', visibility: 'public', reviewedBy: admin._id, reviewedAt: daysAgo(6),
        assignedToWine: !!p.assignedToWine, assignedToVintage: !!p.assignedToVintage, vintage: p.vintage,
      }, `Wine photo: ${p.file}`);
    }
  }

  // Two published blog posts by the admin, one with every block the article
  // styles (headings, a quote, a table and an attribution), for the blog list,
  // a post and the blog editor.
  const ARTICLE = [
    '<p>Most bottles in a home cellar are opened too early or too late. A drink window is a range of years, not a single date, and it moves with the vintage.</p>',
    '<h2>Reading a drink window</h2>',
    '<p>The window has three phases: early, peak and late. A wine in its early phase can be lovely, just tighter than it will be.</p>',
    '<h3>When the vintage was warm</h3>',
    '<p>Warm years tend to open sooner and close sooner. Pull the window a year or two forward.</p>',
    '<blockquote><p>Open one bottle early, write down what you thought, and let that guide the rest of the case.</p></blockquote>',
    '<table><thead><tr><th>Style</th><th>Typical window</th></tr></thead><tbody>',
    '<tr><td>Crisp white</td><td>1 to 4 years</td></tr><tr><td>Classic red</td><td>5 to 15 years</td></tr>',
    '<tr><td colspan="2">Fortified wines can go for decades.</td></tr></tbody></table>',
    '<aside class="post-attribution"><p>Written for the smoke test. Every name here is made up.</p></aside>',
  ].join('');
  for (const p of [
    { slug: 'when-to-open-a-bottle', title: 'When to open a bottle: reading the drink window', tags: ['cellaring', 'drink window'],
      excerpt: 'A drink window is a range of years, not a date. How to read one, and when to move it.', content: ARTICLE, publishedAt: daysAgo(3) },
    { slug: 'organising-a-small-cellar', title: 'Organising a small cellar with two racks', tags: ['racks'],
      excerpt: 'Put what you drink soon at eye level and the long keepers at the back.', content: '<p>Put what you drink soon at eye level and the long keepers at the back.</p>', publishedAt: daysAgo(20) },
  ]) {
    await findOrCreate(BlogPost, { slug: p.slug }, { ...p, author: admin._id, status: 'published' }, `Blog post: ${p.title}`);
  }
}

async function seed() {
  await mongoose.connect(MONGO_URI);

  const SEED_ACCOUNTS = ['admin@cellarion.app', 'user@cellarion.app'];
  const foreignUsers = await User.countDocuments({ email: { $nin: SEED_ACCOUNTS }, username: { $ne: '__deleted__' } });
  if (foreignUsers > 0 && process.env.SEED_DEMO_FORCE !== '1') {
    console.error(`\nRefusing to seed: this database holds ${foreignUsers} account(s) that are not the demo ones.`);
    await mongoose.disconnect();
    process.exit(2);
  }

  const admin = await User.findOne({ email: 'admin@cellarion.app' });
  const user = await User.findOne({ email: 'user@cellarion.app' });
  if (!admin || !user) {
    console.error('\nRun seed-demo.js first: the demo accounts are missing.');
    await mongoose.disconnect();
    process.exit(1);
  }

  const countries = {};
  for (const c of COUNTRIES) {
    const normalizedName = c.name.toLowerCase();
    countries[c.code] = await findOrCreate(Country, { normalizedName },
      { ...c, normalizedName, createdBy: admin._id }, `Country: ${c.name}`);
  }

  const regions = {};
  for (const r of REGIONS) {
    const normalizedName = r.name.toLowerCase();
    const country = countries[r.code]._id;
    regions[r.name] = await findOrCreate(Region, { country, normalizedName },
      { name: r.name, normalizedName, country, createdBy: admin._id }, `Region: ${r.name}`);
  }

  const grapes = {};
  for (const name of GRAPES) {
    const normalizedName = name.toLowerCase();
    grapes[name] = await findOrCreate(Grape, { normalizedName },
      { name, normalizedName, synonyms: [], createdBy: admin._id }, `Grape: ${name}`);
  }

  // Skin colour for every grape in the demo and smoke data, as the taxonomy
  // enrichment sets it in production (the grape chart on Statistics uses it).
  // Only grapes without a colour are touched.
  const SKIN = {
    Red: ['Cabernet Sauvignon', 'Merlot', 'Cabernet Franc', 'Petit Verdot', 'Nebbiolo', 'Grenache', 'Syrah',
      'Mourvèdre', 'Tempranillo', 'Graciano', 'Pinot Noir', 'Pinot Meunier', 'Cinsault', 'Touriga Nacional', 'Touriga Franca'],
    White: ['Sauvignon Blanc', 'Riesling', 'Chardonnay', 'Sémillon'],
  };
  for (const [color, names] of Object.entries(SKIN)) {
    await Grape.updateMany({ name: { $in: names }, color: null }, { $set: { color } });
  }

  const wines = {};
  for (const w of WINES) {
    const normalizedKey = generateWineKey(w.name, w.producer, w.appellation || '');
    wines[w.key] = await findOrCreate(WineDefinition, { normalizedKey }, {
      name: w.name,
      producer: w.producer,
      country: countries[w.country]._id,
      region: regions[w.region]._id,
      appellation: w.appellation || undefined,
      grapes: w.grapes.map(g => grapes[g]._id),
      type: w.type,
      description: w.aiProfile.description,
      aiProfile: { ...w.aiProfile, generatedAt: new Date() },
      normalizedKey,
      createdBy: admin._id,
    }, `Wine: ${w.producer} ${w.name}`);
  }

  // One curator-verified profile, so the "Verified by curator" tag shows
  // (the Châteauneuf: on a bottle, a vintage page and the wine page). On an
  // existing database too, since findOrCreate leaves found wines alone.
  const cur = await WineDefinition.updateOne(
    { _id: wines.cdp._id, 'aiProfile.source': { $ne: 'curator' } },
    { $set: { 'aiProfile.source': 'curator' } });
  if (cur.modifiedCount) console.log('  Curator profile: Châteauneuf-du-Pape La Crau');

  // The same wine assessed on five steps, on the steps with the longest words
  // ("Medium(−) tannin"), so the drawn structure shows labels of uneven length.
  const lev = await WineDefinition.updateOne(
    { _id: wines.cdp._id, 'aiProfile.tanninLevel': null },
    { $set: { 'aiProfile.bodyLevel': 4, 'aiProfile.tanninLevel': 2, 'aiProfile.acidityLevel': 4, 'aiProfile.sweetnessLevel': 1 } });
  if (lev.modifiedCount) console.log('  Five-step structure: Châteauneuf-du-Pape La Crau');

  // The two demo wines get a tasting profile too, if they have none.
  const demoProfiles = {
    'Château Margaux': profile('full', 'high', 'medium', 'dry',
      'Silky First Growth with cassis, violet and cedar.', ['cassis', 'violet', 'cedar'], ['lamb', 'duck']),
    'Cloudy Bay Sauvignon Blanc': profile('light', null, 'high', 'dry',
      'Passion fruit and lime, zesty and fresh.', ['passion fruit', 'lime'], ['goat cheese', 'asparagus']),
  };
  for (const [name, ap] of Object.entries(demoProfiles)) {
    const res = await WineDefinition.updateOne(
      { name, 'aiProfile.description': { $in: [null, ''] } },
      { $set: { aiProfile: { ...ap, generatedAt: new Date() } } });
    if (res.modifiedCount) console.log(`  Tasting profile: ${name}`);
  }

  for (const p of PROFILES) {
    const { wine, vintage, ...years } = p;
    await WineVintageProfile.findOneAndUpdate(
      { wineDefinition: wines[wine]._id, vintage },
      { $set: { ...years, relative: !!years.relative, status: 'reviewed', setBy: admin._id, setAt: new Date(), updatedAt: new Date() } },
      { upsert: true, setDefaultsOnInsert: true });
  }
  console.log(`  Drink windows: ${PROFILES.length} reviewed`);

  const demo = await Cellar.findOne({ user: user._id, name: 'Demo Cellar', deletedAt: null })
    || await Cellar.create({ name: 'Demo Cellar', user: user._id });
  await fillCellar(demo, user, DEMO_RACKS, DEMO_BOTTLES, wines);

  // The demo cellar's room has its three racks standing in a row, so the 3D
  // room shows racks and its search bar. Main Rack carries an NFC tag, so the
  // rack header's NFC button shows its linked state.
  if (!await CellarLayout.exists({ cellar: demo._id })) {
    const placed = await Rack.find({ cellar: demo._id, deletedAt: null, name: { $in: DEMO_RACKS.map(r => r.name) } });
    await CellarLayout.create({
      cellar: demo._id,
      roomDimensions: { width: 6, depth: 5, height: 2.5 },
      rackPlacements: DEMO_RACKS.map((spec, i) => ({
        rack: placed.find(r => r.name === spec.name)._id,
        position: { x: -2 + i * 2, y: 0, z: -1.5 },
        rotation: 0,
        wall: 'none',
      })),
    });
    console.log('  Room: Demo Cellar with three racks placed');
  }
  const tagged = await Rack.updateOne(
    { cellar: demo._id, name: 'Main Rack', deletedAt: null, rfidTag: { $in: [null, ''] } },
    { $set: { rfidTag: '04A2B7C91E5D80' } });
  if (tagged.modifiedCount) console.log('  NFC tag: Demo Cellar › Main Rack');

  const second = await findOrCreate(Cellar, { user: user._id, name: 'Second Cellar', deletedAt: null },
    { name: 'Second Cellar', description: 'A small second cellar', user: user._id }, 'Cellar: Second Cellar');
  await fillCellar(second, user, SECOND_RACKS, SECOND_BOTTLES, wines);

  // A slim wine cabinet: one deep, three sliding shelves of five, the top
  // shelf with its first bottle lying across the front (slot 1). Zones on the
  // top two shelves, so the rack view draws a zone halo around a bottle lying
  // across as well as around round slots.
  await findOrCreate(Rack, { cellar: second._id, name: 'Wine Cabinet', deletedAt: null }, {
    cellar: second._id, user: user._id, name: 'Wine Cabinet', type: 'cabinet', rows: 3, cols: 5, slots: [],
    typeConfig: { shelfRows: [1, 1, 1], twoDeep: false, shelfSideways: ['front', '', ''] },
    zones: [
      { name: 'Whites', color: '#9E9D24', positions: [1, 2, 3, 4, 5] },
      { name: 'Drink soon', color: '#C62828', positions: [6, 7, 8, 9, 10] },
    ],
  }, 'Rack: Second Cellar › Wine Cabinet (cabinet, zones, one bottle across)');

  const wishes = [
    { wine: 'barolo', vintage: String(Y - 4), priority: 'high', notes: 'Look for it in the autumn release.' },
    { wine: 'sauternes', vintage: String(Y - 9), priority: 'medium', shopUrl: 'https://www.kjellerbutikken.no/vin/sauternes-premier-cru' },
    { wine: 'chablis', vintage: String(Y - 3), priority: 'low', notes: 'Only if the price is right.', shopUrl: 'https://www.vinhandelen-paa-nordre-hovedgate.no/hvitvin/chablis' },
  ];
  for (const w of wishes) {
    await findOrCreate(WishlistItem, { user: user._id, wineDefinition: wines[w.wine]._id },
      { user: user._id, wineDefinition: wines[w.wine]._id, vintage: w.vintage, priority: w.priority, notes: w.notes, shopUrl: w.shopUrl },
      `Wishlist: ${wines[w.wine].name} ${w.vintage}`);
  }

  await seedExtras({ user, admin, wines, demo, second });

  // The two kinds of wishlist entry whose wine has no public page: a drink
  // that is not wine, and a private draft (made in seedExtras). And a photo
  // on the Barolo, so the list shows one card with a picture.
  const ciderKey = generateWineKey('Orchard Reserve Dry Cider', 'Harrowby Mill', '');
  const cider = await findOrCreate(WineDefinition, { normalizedKey: ciderKey }, {
    name: 'Orchard Reserve Dry Cider', producer: 'Harrowby Mill', country: countries.FR._id, type: 'sparkling',
    nonWine: true, normalizedKey: ciderKey, createdBy: admin._id,
  }, 'Not wine: Harrowby Mill Orchard Reserve Dry Cider');
  const draft = await WineDefinition.findOne({ createdBy: user._id, draft: true, name: 'Langhe Nebbiolo' });
  for (const w of [cider, draft].filter(Boolean)) {
    await findOrCreate(WishlistItem, { user: user._id, wineDefinition: w._id },
      { user: user._id, wineDefinition: w._id, priority: 'low' }, `Wishlist: ${w.name}`);
  }
  await WineDefinition.updateOne({ _id: wines.barolo._id, image: { $in: [null, ''] } },
    { $set: { image: '/api/uploads/processed/smoke-barolo-front.png' } });

  const searchService = require('./services/search');
  await searchService.initialize();
  if (searchService.getIsAvailable?.() !== false) {
    for (const w of Object.values(wines)) await searchService.indexWine(w._id);
    console.log(`\nIndexed ${Object.keys(wines).length} wines into Meilisearch.`);
  } else {
    console.warn('\nMeilisearch unavailable: restart the backend to index the wines for search.');
  }

  console.log('\nSmoke-test seed complete. Log in as user@cellarion.app / User1234!demo');
  await mongoose.disconnect();
}

seed().catch(err => {
  console.error('Seed failed:', err);
  process.exit(1);
});
