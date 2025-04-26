const admin = require("firebase-admin");
const db = admin.firestore();
const collectionRef = db.collection("enumbers");

module.exports = {
  enumbers: async () => {
    try {
      const snapshot = await collectionRef.get();
      const enumbers = [];
      snapshot.forEach((doc) => {
        enumbers.push({
          _id: doc.id,
          ...doc.data(),
        });
      });
      return enumbers;
    } catch (error) {
      console.error("Failed to fetch enumbers:", error);
      throw error;
    }
  },


  createENumber: async ({input}) => {
    const {Number, Name, HalalStatusFirst, HalalStatusSecond, Tag, Type} =
      input;

    const newENumber = {
      Number,
      Name,
      HalalStatusFirst,
      HalalStatusSecond,
      Tag,
      Type,
    };

    try {
      const docRef = await collectionRef.add(newENumber);
      const savedDoc = await docRef.get();
      return {
        _id: docRef.id,
        ...savedDoc.data(),
      };
    } catch (error) {
      console.error("Failed to Create enumbers:", error);
      throw error;
    }
  },
};
