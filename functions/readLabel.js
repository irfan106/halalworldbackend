// Reads the text in a photo of a food label with Google Cloud Vision.
//
// Google reads 1,000 photos a month for free. The limits below stop well before
// that, so this never costs anything. The photo is passed on and not saved.
const admin = require("firebase-admin");

const VISION = "https://vision.googleapis.com/v1/images:annotate";
const MONTH_LIMIT = 900;
const DAY_LIMIT = 90;
const VISITOR_LIMIT = 10;
const VISITOR_MINUTES = 10;
const MAX_BASE64 = 4 * 1024 * 1024;

const SITES = [
  "https://halal-world.co.in",
  "https://www.halal-world.co.in",
];
const isLocal = process.env.FUNCTIONS_EMULATOR === "true";

// One busy visitor shouldn't use up everyone's photos. This is kept in memory,
// so nothing about visitors is stored.
const recent = new Map();
const isTooFast = (visitor, now = Date.now()) => {
  const since = now - VISITOR_MINUTES * 60 * 1000;
  if (recent.size > 5000) recent.clear();
  const times = (recent.get(visitor) || []).filter((time) => time > since);
  if (times.length >= VISITOR_LIMIT) return true;
  recent.set(visitor, [...times, now]);
  return false;
};

// Google counts its free months in Pacific time.
const today = () =>
  new Intl.DateTimeFormat("en-CA", {timeZone: "America/Los_Angeles"})
      .format(new Date());

// Counts the photo before it is sent, so two at once can't pass the limit.
const takePlace = (db) => {
  const day = today();
  const month = db.collection("labelReads").doc(day.slice(0, 7));
  return db.runTransaction(async (transaction) => {
    const saved = (await transaction.get(month)).data() || {};
    const total = saved.total || 0;
    const onDay = (saved.day === day && saved.onDay) || 0;
    if (total >= MONTH_LIMIT || onDay >= DAY_LIMIT) return false;
    transaction.set(month, {total: total + 1, day, onDay: onDay + 1});
    return true;
  });
};

const askGoogle = async (image) => {
  const credential = admin.credential.applicationDefault();
  const token = await credential.getAccessToken();
  const response = await fetch(VISION, {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${token.access_token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      requests: [{
        image: {content: image},
        features: [{type: "DOCUMENT_TEXT_DETECTION"}],
      }],
    }),
  });
  const body = await response.json();
  const [result] = body.responses || [];
  const error = body.error || (result && result.error);
  if (error || !result) {
    throw new Error(error ? error.message : "Empty answer from Vision");
  }
  return result.fullTextAnnotation ? result.fullTextAnnotation.text : "";
};

const readLabel = async (req, res) => {
  const fail = (status, reason) => res.status(status).json({reason});
  if (!isLocal && !SITES.includes(req.get("origin"))) {
    return fail(403, "site");
  }
  const image = req.body && req.body.image;
  // A JPEG in base64 always starts with /9j/.
  if (typeof image !== "string" || !image.startsWith("/9j/")) {
    return fail(400, "photo");
  }
  if (image.length > MAX_BASE64) return fail(413, "size");
  const visitor = (req.get("x-forwarded-for") || req.ip || "").split(",")[0];
  if (isTooFast(visitor)) return fail(429, "fast");
  try {
    if (!await takePlace(global.firestoreDB)) return fail(429, "limit");
    return res.json({text: await askGoogle(image)});
  } catch (error) {
    console.error("Reading a label failed:", error.message);
    return fail(502, "reader");
  }
};

module.exports = {readLabel, takePlace, isTooFast};
