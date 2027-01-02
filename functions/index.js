const functions = require("firebase-functions");
const express = require("express");
const compression = require("compression");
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
const {checkQuestion, hideOurErrors, liveRules} = require("./graphqlRules");
const {
  SITES,
  createLimiter,
  getVisitor,
  readLabel,
} = require("./readLabel");
const {koreaProduct} = require("./koreaProduct");
const {visitors, office} = require("./listings");

const isLocal = process.env.FUNCTIONS_EMULATOR === "true";
const app = express();
app.disable("x-powered-by");
app.use((req, res, next) => {
  res.set("X-Content-Type-Options", "nosniff");
  next();
});
app.use(compression());

// The listings are public, so any site may read them. Everything else answers
// only our own. There are no cookies, so no site can act as a visitor.
const forAnyone = cors();
const forOurSite = cors({origin: isLocal ? true : SITES});

app.use("/read-label", forOurSite);
app.use("/listings", forAnyone);

// Only the addresses that take a photo accept something large. Live, Firebase
// has read the request before this runs, so its size is checked here as well.
const accept = (kilobytes) => {
  const parse = express.json({limit: `${kilobytes}kb`});
  return (req, res, next) =>
    req.rawBody && req.rawBody.length > kilobytes * 1024 ?
      res.status(413).json({reason: "size"}) : parse(req, res, next);
};
const acceptLabel = accept(5 * 1024);
const acceptPhoto = accept(1024);
const acceptText = accept(100);
app.use((req, res, next) => {
  if (req.path === "/read-label") return acceptLabel(req, res, next);
  if (req.path === "/listings/photo") return acceptPhoto(req, res, next);
  return acceptText(req, res, next);
});

// GraphQL Endpoint. The page for trying out questions is for the emulator.
const isAskingTooFast = createLimiter(120, 1000);
const answerQuestion = graphqlHTTP({
  schema: graphQLSchema,
  rootValue: graphQLResolvers,
  graphiql: isLocal,
  validationRules: isLocal ? [] : liveRules,
  customFormatErrorFn: hideOurErrors,
});
app.use("/api-graph", forAnyone, (req, res) => {
  const fail = (status, message) =>
    res.status(status).json({errors: [{message}]});
  if (!isLocal && isAskingTooFast(getVisitor(req))) {
    return fail(429, "Too many questions. Try again in ten minutes.");
  }
  const {status} = checkQuestion(req);
  if (status === 413) return fail(status, "This question is too long.");
  if (status === 400) return fail(status, "Send the question as JSON.");
  return answerQuestion(req, res);
});

// Photo of a label in, its text out
app.post("/read-label", readLabel);

// Korean barcode in, its ingredients from the government's data out
app.get("/korea-product", forOurSite, koreaProduct);

// Visitors' answers and photos, and the admin page that goes through them
app.use("/listings", visitors);
app.use("/admin", forOurSite, office);

app.use((req, res) => res.status(404).json({reason: "address"}));

// A broken or oversized request. Express would answer with the code's location.
// It counts the arguments, so all four have to be there.
// eslint-disable-next-line no-unused-vars
app.use((error, req, res, next) => {
  const status = error.status >= 400 && error.status < 500 ? error.status : 500;
  if (status === 500) console.error(`${req.path} failed:`, error.message);
  res.status(status).json({reason: status === 413 ? "size" : "request"});
});

// Export as Cloud Function
// The emulator treats a request the browser cancelled as a stuck function, then
// can shut down Firestore with it. A longer local limit makes that less likely.
const timeoutSeconds = isLocal ? 3600 : 60;
// A flood of visitors gets slower answers, not a large bill.
exports.api = functions.https.onRequest({timeoutSeconds, maxInstances: 5}, app);
