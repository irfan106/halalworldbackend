// "Is this still correct?" taps, visitors' photos, and the corrections made on
// the admin page. The site lays the corrections over its own listings.
//
// Everything stays inside what Google gives for free: small answers, photos of
// at most 600 KB, and limits on how many can be sent.
const crypto = require("crypto");
const express = require("express");
const admin = require("firebase-admin");
const {FieldValue} = require("firebase-admin/firestore");
const {
  PLACE_ID,
  readChange,
  readPhotoDetails,
  readReport,
} = require("./listingRules");
const {
  createLimiter,
  getVisitor,
  isOurSite,
  isPhoto,
} = require("./readLabel");

const isLocal = process.env.FUNCTIONS_EMULATOR === "true";
const MAX_PHOTO = 800 * 1024; // in base64, about 600 KB
const MAX_WAITING_PHOTOS = 100;
const MAX_PHOTOS = 1500;
const MAX_WAITING_REPORTS = 500;
const DAY_LIMIT = 300;
const MAX_CONFIRMED = 5000;
// Firestore takes 1 MB in one document.
const MAX_UPDATES = 900 * 1024;
const KEEP_MINUTES = 5;

const isTapTooFast = createLimiter(20, 60);
const isPhotoTooFast = createLimiter(6, 15);

const db = () => global.firestoreDB;
const site = (name) => db().collection("site").doc(name);
const today = () => new Date().toISOString().slice(0, 10);

// Counts what visitors send, so a flood stops after a day's worth.
const takePlace = (name, limit) => {
  const ref = site("sent");
  const day = today();
  return db().runTransaction(async (transaction) => {
    const saved = (await transaction.get(ref)).data() || {};
    const counts = saved.day === day ? saved : {day};
    if ((counts[name] || 0) >= limit) return false;
    transaction.set(ref, {...counts, [name]: (counts[name] || 0) + 1});
    return true;
  });
};

// What the site asks for on every visit, so it is kept in memory for a while.
let kept = null;
const loadUpdates = async () => {
  if (kept && Date.now() - kept.at < KEEP_MINUTES * 60 * 1000) {
    return kept.value;
  }
  const [updates, confirmed] = await Promise.all([
    site("updates").get(),
    site("confirmed").get(),
  ]);
  const value = {
    changes: JSON.parse((updates.data() || {}).json || "{}"),
    confirmed: (confirmed.data() || {}).byId || {},
  };
  kept = {at: Date.now(), value};
  return value;
};

// One document holds every correction as text. The change before is kept too,
// so a mistake can be looked up and undone.
const saveChange = (id, toNext) =>
  db().runTransaction(async (transaction) => {
    const ref = site("updates");
    const saved = (await transaction.get(ref)).data() || {};
    const changes = JSON.parse(saved.json || "{}");
    const before = changes[id] || null;
    const next = toNext(before);
    if (next) changes[id] = next;
    else delete changes[id];
    const json = JSON.stringify(changes);
    if (Buffer.byteLength(json) > MAX_UPDATES) throw new Error("full");
    transaction.set(ref, {json, at: Date.now()});
    transaction.set(db().collection("changeLog").doc(), {
      id,
      before: JSON.stringify(before),
      after: JSON.stringify(next),
      at: Date.now(),
    });
    return next;
  }).then((next) => {
    kept = null;
    return next;
  });

const handle = (work) => async (req, res) => {
  const fail = (status, reason) => res.status(status).json({reason});
  try {
    await work(req, res, fail);
  } catch (error) {
    console.error(`${req.method} ${req.path} failed:`, error.message);
    if (!res.headersSent) fail(error.message === "full" ? 507 : 500, "server");
  }
};

const fromSite = (work) => handle((req, res, fail) =>
  isOurSite(req) ? work(req, res, fail) : fail(403, "site"));

const visitors = new express.Router();

visitors.get("/updates", handle(async (req, res) => {
  const value = await loadUpdates();
  res.set("Cache-Control", `public, max-age=${KEEP_MINUTES * 60}`).json(value);
}));

visitors.post("/report", fromSite(async (req, res, fail) => {
  const report = readReport(req.body);
  if (!report) return fail(400, "report");
  if (isTapTooFast(getVisitor(req))) return fail(429, "fast");
  if (!await takePlace("taps", DAY_LIMIT)) return fail(429, "limit");

  if (report.answer === "right") {
    const ref = site("confirmed");
    const {byId = {}} = (await ref.get()).data() || {};
    if (!byId[report.id] && Object.keys(byId).length >= MAX_CONFIRMED) {
      return fail(429, "limit");
    }
    await ref.set({byId: {[report.id]: today()}}, {merge: true});
    return res.json({ok: true});
  }

  // The same answer about the same place is one line with a count.
  const ref = db().collection("reports").doc(`${report.id}_${report.answer}`);
  const isNew = !(await ref.get()).exists;
  if (isNew) {
    const waiting = await db().collection("reports").count().get();
    if (waiting.data().count >= MAX_WAITING_REPORTS) return fail(429, "limit");
  }
  await ref.set({
    ...report,
    count: FieldValue.increment(1),
    last: today(),
  }, {merge: true});
  return res.json({ok: true});
}));

visitors.post("/photo", fromSite(async (req, res, fail) => {
  const details = readPhotoDetails(req.body);
  const image = req.body && req.body.image;
  if (!details) return fail(400, "place");
  if (typeof image === "string" && image.length > MAX_PHOTO) {
    return fail(413, "size");
  }
  if (!isPhoto(image)) return fail(400, "photo");
  if (isPhotoTooFast(getVisitor(req))) return fail(429, "fast");
  const photos = db().collection("photos");
  const [waiting, all] = await Promise.all([
    photos.where("approved", "==", false).count().get(),
    photos.count().get(),
  ]);
  if (waiting.data().count >= MAX_WAITING_PHOTOS ||
      all.data().count >= MAX_PHOTOS ||
      !await takePlace("photos", 40)) return fail(429, "limit");
  await photos.add({
    ...details,
    image: Buffer.from(image, "base64"),
    approved: false,
    on: today(),
  });
  return res.json({ok: true});
}));

const sendPhoto = (res, photo, cache) =>
  res.set({
    "Content-Type": "image/jpeg",
    "Cache-Control": cache,
    "X-Content-Type-Options": "nosniff",
  }).send(Buffer.from(photo.image));

visitors.get("/photo/:id", handle(async (req, res, fail) => {
  const photo = /^\w{10,40}$/.test(req.params.id) &&
    (await db().collection("photos").doc(req.params.id).get()).data();
  if (!photo || !photo.approved) return fail(404, "photo");
  return sendPhoto(res, photo, "public, max-age=86400");
}));

// Only Google accounts named in ADMIN_EMAILS get in. That list is in
// functions/.env.halal-world-dc9dd, which git ignores.
const admins = () => (process.env.ADMIN_EMAILS ||
    (isLocal ? "admin@example.com" : ""))
    .toLowerCase().split(",").map((email) => email.trim()).filter(Boolean);

const checkAdmin = async (req, res, next) => {
  res.set("Cache-Control", "no-store");
  const token = (req.get("authorization") || "").replace(/^Bearer /, "");
  if (!isOurSite(req) || !token) {
    return res.status(401).json({reason: "signin"});
  }
  let user;
  try {
    user = await admin.auth().verifyIdToken(token);
  } catch (error) {
    return res.status(401).json({reason: "signin"});
  }
  const isGoogle = user.firebase &&
    user.firebase.sign_in_provider === "google.com";
  const isAllowed = isGoogle && user.email_verified &&
    admins().includes((user.email || "").toLowerCase());
  return isAllowed ? next() : res.status(403).json({reason: "account"});
};

const office = new express.Router();
office.use(checkAdmin);

const withoutImage = (doc) => {
  const {id: placeId, type, country, name, kind, on} = doc.data();
  return {id: doc.id, placeId, type, country, name, kind, on};
};

office.get("/inbox", handle(async (req, res) => {
  const [reports, photos] = await Promise.all([
    db().collection("reports").get(),
    db().collection("photos").where("approved", "==", false)
        .select("id", "type", "country", "name", "kind", "on").get(),
  ]);
  kept = null;
  res.json({
    reports: reports.docs.map((doc) => ({...doc.data(), key: doc.id}))
        .sort((one, other) => other.count - one.count),
    photos: photos.docs.map(withoutImage),
    updates: await loadUpdates(),
  });
}));

office.get("/photo/:id", handle(async (req, res, fail) => {
  const doc = await db().collection("photos").doc(req.params.id).get();
  return doc.exists ? sendPhoto(res, doc.data(), "no-store") :
    fail(404, "photo");
}));

// A correction replaces the one before, but never the place's photos.
office.post("/change", handle(async (req, res, fail) => {
  const {reason, id, change} = readChange(req.body);
  if (reason) return fail(400, reason);
  const saved = await saveChange(id, (before) =>
    before && before.photos ? {...change, photos: before.photos} : change);
  return res.json({change: saved});
}));

// Back to how the listing was. A place added by hand disappears.
office.post("/undo-change", handle(async (req, res, fail) => {
  const {id} = req.body || {};
  if (!PLACE_ID.test(id)) return fail(400, "place");
  const saved = await saveChange(id, (before) => {
    if (!before || !before.photos || id.startsWith("add-")) return null;
    const {type, country, name, photos} = before;
    return {type, country, name, photos};
  });
  return res.json({change: saved});
}));

office.post("/report-done", handle(async (req, res, fail) => {
  const {key} = req.body || {};
  if (!/^[\w-]{10,60}$/.test(key)) return fail(400, "report");
  await db().collection("reports").doc(key).delete();
  return res.json({ok: true});
}));

office.post("/photo", handle(async (req, res, fail) => {
  const {id, action} = req.body || {};
  if (!/^\w{10,40}$/.test(id) || !["approve", "delete"].includes(action)) {
    return fail(400, "photo");
  }
  const ref = db().collection("photos").doc(id);
  const doc = await ref.get();
  if (!doc.exists) return fail(404, "photo");
  const {id: placeId, type, country, name, kind, on} = doc.data();
  const isApproved = action === "approve";
  const change = await saveChange(placeId, (before) => {
    const others = ((before && before.photos) || [])
        .filter((photo) => photo.id !== id);
    const photos = isApproved ? [...others, {id, kind, on}] : others;
    const next = {...(before || {type, country, name})};
    delete next.photos;
    if (photos.length > 0) next.photos = photos;
    const {set, status, checkedOn} = next;
    return set || status || checkedOn || next.photos ? next : null;
  });
  if (isApproved) await ref.update({approved: true});
  else await ref.delete();
  return res.json({change});
}));

office.get("/new-id", (req, res) =>
  res.json({id: `add-${crypto.randomBytes(6).toString("hex")}`}));

module.exports = {visitors, office};
