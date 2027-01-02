// Reads the text in a photo of a food label with Google Cloud Vision.
//
// Google reads 1,000 photos a month for free. The limits below stop well before
// that, so this never costs anything. The photo is passed on and not saved.
const admin = require("firebase-admin");

const VISION = "https://vision.googleapis.com/v1/images:annotate";
const MONTH_LIMIT = 900;
const DAY_LIMIT = 90;
// So that someone who uses them up on purpose stops it for an hour, not a day.
const HOUR_LIMIT = 25;
const VISITOR_LIMIT = 10;
const VISITOR_MINUTES = 10;
const VISITOR_DAY_LIMIT = 20;
const MAX_BASE64 = 4 * 1024 * 1024;

const SITES = [
  "https://halal-world.co.in",
  "https://www.halal-world.co.in",
];
const isLocal = process.env.FUNCTIONS_EMULATOR === "true";

// One busy visitor shouldn't use up everyone's photos. This is kept in memory,
// so nothing about visitors is stored.
const createLimiter = (limit, dayLimit) => {
  const recent = new Map();
  return (visitor, now = Date.now()) => {
    const since = now - VISITOR_MINUTES * 60 * 1000;
    const dayAgo = now - 24 * 60 * 60 * 1000;
    if (recent.size > 5000) recent.clear();
    const times = (recent.get(visitor) || []).filter((time) => time > dayAgo);
    const justNow = times.filter((time) => time > since);
    if (justNow.length >= limit || times.length >= dayLimit) return true;
    recent.set(visitor, [...times, now]);
    return false;
  };
};
const isTooFast = createLimiter(VISITOR_LIMIT, VISITOR_DAY_LIMIT);

// Anyone can send an X-Forwarded-For header. Google adds the real address to
// the end of it, so only the last one counts. Homes get a whole block of IPv6
// addresses, which is why those are cut to the part that stays the same.
const getVisitor = (req) => {
  const forwarded = (req.get("x-forwarded-for") || "").split(",");
  const address = forwarded[forwarded.length - 1].trim() || req.ip || "";
  return address.includes(":") ?
    address.split(":").slice(0, 4).join(":") : address;
};

// A whole JPEG, so that junk doesn't use up one of the month's photos.
const isPhoto = (image) => {
  if (typeof image !== "string" || !image.startsWith("/9j/")) return false;
  const bytes = Buffer.from(image, "base64");
  const end = bytes.subarray(-2);
  return bytes.length > 2000 && end[0] === 0xff && end[1] === 0xd9;
};

// Google counts its free months in Pacific time.
const today = () =>
  new Intl.DateTimeFormat("en-CA", {timeZone: "America/Los_Angeles"})
      .format(new Date());

// Counts the photo before it is sent, so two at once can't pass the limit.
const takePlace = (db, now = Date.now()) => {
  const day = today();
  const hour = Math.floor(now / (60 * 60 * 1000));
  const month = db.collection("labelReads").doc(day.slice(0, 7));
  return db.runTransaction(async (transaction) => {
    const saved = (await transaction.get(month)).data() || {};
    const total = saved.total || 0;
    const onDay = (saved.day === day && saved.onDay) || 0;
    const inHour = (saved.hour === hour && saved.inHour) || 0;
    if (total >= MONTH_LIMIT || onDay >= DAY_LIMIT || inHour >= HOUR_LIMIT) {
      return false;
    }
    transaction.set(month, {
      total: total + 1,
      day,
      onDay: onDay + 1,
      hour,
      inHour: inHour + 1,
    });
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

const isOurSite = (req) => isLocal || SITES.includes(req.get("origin"));

const readLabel = async (req, res) => {
  const fail = (status, reason) => res.status(status).json({reason});
  if (!isOurSite(req)) return fail(403, "site");
  const image = req.body && req.body.image;
  if (image && image.length > MAX_BASE64) return fail(413, "size");
  if (!isPhoto(image)) return fail(400, "photo");
  if (isTooFast(getVisitor(req))) return fail(429, "fast");
  try {
    if (!await takePlace(global.firestoreDB)) return fail(429, "limit");
    return res.json({text: await askGoogle(image)});
  } catch (error) {
    console.error("Reading a label failed:", error.message);
    return fail(502, "reader");
  }
};

module.exports = {
  SITES,
  readLabel,
  takePlace,
  isTooFast,
  createLimiter,
  isOurSite,
  getVisitor,
  isPhoto,
};
