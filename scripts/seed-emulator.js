// Copies restaurants, mosques and E-numbers from the live, public GraphQL API
// into the local Firestore emulator. It only reads from the live API.
const admin = require("firebase-admin");

const LIVE_API =
  "https://us-central1-halal-world-dc9dd.cloudfunctions.net/api/api-graph";
const COUNTRIES = ["jp", "sk", "cand"];

// Always write to the emulator, never to a real project.
process.env.FIRESTORE_EMULATOR_HOST = "127.0.0.1:8080";
admin.initializeApp({projectId: "demo-halal-world"});
const db = admin.firestore();

const RESTAURANT_FIELDS = `_id name description location access
  halalCertification pork alcohol prayerRoom muslimMenu
  operatingHours { day time } prefecture country imgUrl
  totalSeats createdAt updatedAt`;
const MOSQUE_FIELDS = `_id name location prefecture country contact
  officialPageLink createdAt updatedAt`;
const ENUMBER_FIELDS =
  "_id Number Name HalalStatusFirst HalalStatusSecond Tag Type";

const fetchLive = async (query, variables = {}) => {
  const response = await fetch(LIVE_API, {
    method: "POST",
    headers: {"Content-Type": "application/json"},
    body: JSON.stringify({query, variables}),
  });
  const {data, errors} = await response.json();
  if (!data) {
    throw new Error(`Live API request failed: ${JSON.stringify(errors)}`);
  }
  return data;
};

const fetchByCountry = async (field, fields) => {
  const query = `query ($country: String!) {
    ${field}(country: $country, limit: 10000, offset: 0) { ${fields} }
  }`;
  const results = await Promise.all(
      COUNTRIES.map((country) => fetchLive(query, {country})),
  );
  return results.flatMap((data) => data[field]).filter(Boolean);
};

// The deployed schema rejects restaurants that have no officialPage, so that
// field is fetched separately to avoid losing those records.
const fetchRestaurants = async () => {
  const [restaurants, pages] = await Promise.all([
    fetchByCountry("restaurants", RESTAURANT_FIELDS),
    fetchByCountry("restaurants", "_id officialPage"),
  ]);
  const pageById = new Map(pages.map((r) => [r._id, r.officialPage]));
  return restaurants.map((r) => ({
    ...r,
    officialPage: pageById.get(r._id) || null,
  }));
};

const save = async (collection, records) => {
  const writer = db.bulkWriter();
  records.forEach(({_id, ...data}) => {
    writer.set(db.collection(collection).doc(_id), data);
  });
  await writer.close();
  console.log(`${collection}: ${records.length}`);
};

const seed = async () => {
  const [restaurants, mosques, {enumbers}] = await Promise.all([
    fetchRestaurants(),
    fetchByCountry("mosques", MOSQUE_FIELDS),
    fetchLive(`{ enumbers { ${ENUMBER_FIELDS} } }`),
  ]);
  await save("restaurants", restaurants);
  await save("mosques", mosques);
  await save("enumbers", enumbers);
};

seed().catch((error) => {
  console.error("Seeding failed:", error.message);
  process.exit(1);
});
