const admin = require("firebase-admin");
const db = admin.firestore();
const mosqueCollection = db.collection("mosques");

module.exports = {
  mosques: async ({ country, prefectures, limit = 10, offset = 0 }) => {
    try {
      let query = mosqueCollection.where("country", "==", country);

      if (prefectures && prefectures.length > 0) {
        const snapshot = await query.get();
        const filtered = [];
        snapshot.forEach((doc) => {
          const data = doc.data();
          if (prefectures.includes(data.prefecture)) {
            filtered.push({ _id: doc.id, ...data });
          }
        });
        return filtered.slice(offset, offset + limit);
      } else {
        const snapshot = await query.offset(offset).limit(limit).get();
        const mosques = [];
        snapshot.forEach((doc) => {
          mosques.push({ _id: doc.id, ...doc.data() });
        });
        return mosques;
      }
    } catch (err) {
      throw err;
    }
  },

  allMosques: async ({ country }) => {
    try {
      const snapshot = await mosqueCollection
        .where("country", "==", country)
        .get();
      const mosques = [];
      snapshot.forEach((doc) => {
        mosques.push({ _id: doc.id, ...doc.data() });
      });
      return mosques;
    } catch (err) {
      throw err;
    }
  },

  createMosque: async ({ mosqueInput }) => {
    const { name, location, prefecture, country, contact, officialPageLink } =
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
      throw err;
    }
  },
  getMosquesPrefectures: async ({ country }) => {
    try {
      const snapshot = await mosqueCollection
        .where("country", "==", country)
        .select("prefecture")
        .get();

      const prefectures = new Set();
      snapshot.forEach((doc) => {
        const prefecture = doc.data().prefecture;
        if (prefecture) {
          prefectures.add(prefecture);
        }
      });

      return Array.from(prefectures);
    } catch (err) {
      console.error("Error fetching prefectures:", err);
      throw new Error("Failed to fetch prefectures");
    }
  },
};
