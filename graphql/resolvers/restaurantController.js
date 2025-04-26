const admin = require("firebase-admin");
const db = admin.firestore();
const restaurantCollection = db.collection("restaurants");

module.exports = {
  restaurants: async ({country, prefectures, limit = 10, offset = 0}) => {
    const query = restaurantCollection.where("country", "==", country);
    const snapshot = await query.get();
    const filtered = [];

    snapshot.forEach((doc) => {
      const data = doc.data();
      if (
        !prefectures ||
        prefectures.length === 0 ||
        prefectures.includes(data.prefecture)
      ) {
        filtered.push({_id: doc.id, ...data});
      }
    });

    const paginated = filtered.slice(offset, offset + limit);

    return paginated.map((restaurant) => ({
      ...restaurant,
      operatingHours: restaurant.operatingHours ?
        restaurant.operatingHours.map((oh) => ({
          day: oh.day,
          time: oh.time,
        })) :
        [],
    }));
  },

  allrestaurant: async ({country}) => {
    const snapshot = await restaurantCollection
        .where("country", "==", country)
        .get();
    const restaurants = [];
    snapshot.forEach((doc) => {
      restaurants.push({_id: doc.id, ...doc.data()});
    });
    return restaurants;
  },

  restaurant: async ({id}) => {
    const doc = await restaurantCollection.doc(id).get();
    if (!doc.exists) {
      throw new Error("Restaurant not found");
    }

    const data = doc.data();
    return {
      _id: doc.id,
      ...data,
      operatingHours: data.operatingHours ?
        data.operatingHours.map((oh) => ({
          day: oh.day,
          time: oh.time,
        })) :
        [],
    };
  },

  createRestaurant: async ({restaurantInput}) => {
    const docRef = await restaurantCollection.add(restaurantInput);
    const doc = await docRef.get();
    return {
      _id: doc.id,
      ...doc.data(),
    };
  },

  getRestaurantPrefectures: async ({country}) => {
    const snapshot = await restaurantCollection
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
  },
};
