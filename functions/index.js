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
const {readLabel} = require("./readLabel");
const {koreaProduct} = require("./koreaProduct");
const {visitors, office} = require("./listings");

const app = express();

app.use(cors({origin: true}));

// Body Parser. A photo of a label is up to 4 MB.
app.use(bodyParser.json({limit: "5mb"}));

// GraphQL Endpoint
app.use(
    "/api-graph",
    graphqlHTTP({
      schema: graphQLSchema,
      rootValue: graphQLResolvers,
      graphiql: true,
    }),
);

// Photo of a label in, its text out
app.post("/read-label", readLabel);

// Korean barcode in, its ingredients from the government's data out
app.get("/korea-product", koreaProduct);

// Visitors' answers and photos, and the admin page that goes through them
app.use("/listings", visitors);
app.use("/admin", office);

// Root route (optional)
app.get("/", (req, res) => {
  res.send("Hello from Firebase Cloud Functions!");
});

// Export as Cloud Function
// The emulator treats a request the browser cancelled as a stuck function, then
// can shut down Firestore with it. A longer local limit makes that less likely.
const timeoutSeconds = process.env.FUNCTIONS_EMULATOR === "true" ? 3600 : 60;
exports.api = functions.https.onRequest({timeoutSeconds}, app);
