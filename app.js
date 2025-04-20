require("dotenv").config();
const express = require("express");
const bodyParser = require("body-parser");
const { graphqlHTTP } = require("express-graphql");
const cors = require("cors");
const admin = require("firebase-admin");

const serviceAccount = require("./halal-world-dc9dd-firebase-adminsdk-fbsvc-4032ee7a55.json");

admin.initializeApp({
  credential: admin.credential.cert(serviceAccount),
});

const db = admin.firestore();
global.firestoreDB = db;

const graphQLSchema = require("./graphql/schema/rootSchema");
const graphQLResolvers = require("./graphql/resolvers/rootResolver");

const app = express();
const PORT = process.env.PORT || 5000;

app.use(bodyParser.json());

app.use(
  cors({
    origin: "http://localhost:3000",
  })
);

app.use(
  "/api-graph",
  graphqlHTTP({
    schema: graphQLSchema,
    rootValue: graphQLResolvers,
    graphiql: true,
  })
);

app.get("/", (req, res) => {
  res.send("Hello World!!");
});

app.listen(PORT, () => {
  console.log(`Server is running on http://localhost:${PORT}`);
});
