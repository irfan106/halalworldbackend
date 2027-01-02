// The lists of restaurants, mosques and E-numbers, kept in memory for a while.
// A list is hundreds of records, and Google counts and charges each one that is
// read. Without this, anyone could run up a bill by asking again and again.
const KEEP_MS = 10 * 60 * 1000;
const COUNTRIES = ["jp", "sk", "cand"];

const createStore = (read, now = Date.now) => {
  const kept = new Map();
  return (...key) => {
    const name = key.join(" ");
    const known = kept.get(name);
    if (known && known.until > now()) return known.list;
    // The promise is kept, so requests at the same moment share one reading.
    const list = read(...key).catch((error) => {
      kept.delete(name);
      throw error;
    });
    kept.set(name, {list, until: now() + KEEP_MS});
    return list;
  };
};

const toRows = (snapshot) =>
  snapshot.docs.map((doc) => ({_id: doc.id, ...doc.data()}));

const readAll = createStore(async (collection) =>
  toRows(await global.firestoreDB.collection(collection).get()));

const readCountry = createStore(async (collection, country) =>
  toRows(await global.firestoreDB.collection(collection)
      .where("country", "==", country).get()));

// Any other country has no listings, so it isn't worth a question.
const listCountry = async (collection, country) =>
  COUNTRIES.includes(country) ? readCountry(collection, country) : [];

const pickPage = (rows, {prefectures, limit = 10, offset = 0}) => {
  const from = Math.max(offset, 0);
  const chosen = prefectures && prefectures.length > 0 ?
    rows.filter(({prefecture}) => prefectures.includes(prefecture)) : rows;
  return chosen.slice(from, from + Math.max(limit, 0));
};

const listPrefectures = (rows) =>
  [...new Set(rows.map(({prefecture}) => prefecture).filter(Boolean))];

module.exports = {
  createStore,
  listCountry,
  listPrefectures,
  pickPage,
  readAll,
};
