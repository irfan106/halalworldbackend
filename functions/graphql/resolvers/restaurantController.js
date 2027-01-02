const admin = require("firebase-admin");
const {
  listCountry,
  listPrefectures,
  pickPage,
} = require("../../listStore");
const db = admin.firestore();
const restaurantCollection = db.collection("restaurants");

module.exports = {
  restaurants: async ({country, ...page}) =>
    pickPage(await listCountry("restaurants", country), page),

  allrestaurant: ({country}) => listCountry("restaurants", country),

  createRestaurant: async ({restaurantInput}) => {
    const docRef = await restaurantCollection.add(restaurantInput);
    const doc = await docRef.get();
    return {
      _id: doc.id,
      ...doc.data(),
    };
  },

  getRestaurantPrefectures: async ({country}) =>
    listPrefectures(await listCountry("restaurants", country)),
};
