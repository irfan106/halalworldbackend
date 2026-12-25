const functions = require("firebase-functions");
const express = require("express");
const bodyParser = require("body-parser");
const {graphqlHTTP} = require("express-graphql");
const cors = require("cors");
const admin = require("firebase-admin");
require("dotenv").config();

if (process.env.FUNCTIONS_EMULATOR === "true") {
  // Local emulator: no key needed, data comes from the Firestore emulator.
  admin.initializeApp();
} else {
  // eslint-disable-next-line max-len
  const serviceAccount = require("./halal-world-dc9dd-firebase-adminsdk-fbsvc-4032ee7a55.json");

  admin.initializeApp({
    credential: admin.credential.cert(serviceAccount),
  });
}

const db = admin.firestore();
global.firestoreDB = db;

const graphQLSchema = require("./graphql/schema/rootSchema");
const graphQLResolvers = require("./graphql/resolvers/rootResolver");

const app = express();

app.use(cors({origin: true}));

// Body Parser
app.use(bodyParser.json());

// GraphQL Endpoint
app.use(
    "/api-graph",
    graphqlHTTP({
      schema: graphQLSchema,
      rootValue: graphQLResolvers,
      graphiql: true,
    }),
);

// Root route (optional)
app.get("/", (req, res) => {
  res.send("Hello from Firebase Cloud Functions!");
});

// Export as Cloud Function
// The emulator treats a request the browser cancelled as a stuck function, then
// can shut down Firestore with it. A longer local limit makes that less likely.
const timeoutSeconds = process.env.FUNCTIONS_EMULATOR === "true" ? 3600 : 60;
exports.api = functions.https.onRequest({timeoutSeconds}, app);
