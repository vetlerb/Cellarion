/**
 * A t() for each recipient of a notification, in their own
 * preferences.language (serverI18n), for code that holds only user ids.
 * One query for any number of recipients. An id with no user, or a user with
 * no language, gets English. So does everyone when the lookup fails: it is
 * logged here, so a caller never loses a notification, or the work around it,
 * over a language.
 */
const User = require('../models/User');
const { tFor } = require('../utils/serverI18n');
const { logger } = require('./audit');

/** The stored language per user id, as a lookup; undefined means English. */
async function languagesOf(userIds) {
  let users = [];
  try {
    if (userIds.length) {
      users = await User.find({ _id: { $in: userIds } }).select('preferences.language').lean();
    }
  } catch (err) {
    logger.warn({ err: err.message, recipients: userIds.length }, 'Recipient language lookup failed, writing in English');
  }
  const languages = new Map(users.map((u) => [String(u._id), u.preferences?.language]));
  return (userId) => languages.get(String(userId));
}

async function tForUsers(userIds) {
  const languageOf = await languagesOf(userIds);
  return (userId) => tFor(languageOf(userId));
}

module.exports = { languagesOf, tForUsers };
