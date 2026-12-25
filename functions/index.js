const functions = require("firebase-functions");
const express = require("express");
const bodyParser = require("body-parser");
const {graphqlHTTP} = require("express-graphql");
const cors = require("cors");
const admin = require("firebase-admin");
require("dotenv").config();

// No key file: Google Cloud runs the function as its own service account, and
// the emulator needs no credentials.
admin.initializeApp();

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
