const admin = require("firebase-admin");
const {
  listCountry,
  listPrefectures,
  pickPage,
} = require("../../listStore");
const db = admin.firestore();
const mosqueCollection = db.collection("mosques");

module.exports = {
  mosques: async ({country, ...page}) =>
    pickPage(await listCountry("mosques", country), page),

  allMosques: ({country}) => listCountry("mosques", country),

  createMosque: async ({mosqueInput}) => {
    const {name, location, prefecture, country, contact, officialPageLink} =
      mosqueInput;

    const newMosque = {
      name,
      location,
      prefecture,
      country,
      contact,
      officialPageLink,
    };

    try {
      const docRef = await mosqueCollection.add(newMosque);
      const saved = await docRef.get();
      return {
        _id: docRef.id,
        ...saved.data(),
      };
    } catch (err) {
      console.error("Failed to create mosques:", err);
      throw err;
    }
  },

  getMosquesPrefectures: async ({country}) =>
    listPrefectures(await listCountry("mosques", country)),
};
