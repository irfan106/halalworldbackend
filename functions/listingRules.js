// What a report, a photo and a correction may contain. Nothing here talks to
// the database, so all of it can be tested on its own.

// An id from the database, from OpenStreetMap, or of a place added by hand.
const PLACE_ID = /^([0-9a-f]{24}|osm-[nwr]\d{1,15}|add-[a-z0-9]{8,20})$/;
const TYPES = ["restaurants", "mosques"];
const COUNTRIES = ["jp", "sk", "cand"];
const ANSWERS = ["right", "closed", "moved", "not-halal"];
const PHOTO_KINDS = ["menu", "certificate", "place"];
const FACTS = ["certified", "pork", "alcohol", "prayerRoom", "muslimMenu"];
const FACT_VALUES = ["yes", "no", "unknown"];
const STATUSES = ["open", "closed", "hidden"];
const TEXT_LIMITS = {
  name: 120,
  localName: 120,
  area: 60,
  address: 300,
  localAddress: 300,
  station: 200,
  description: 1000,
  phone: 30,
  website: 300,
};
const DAY = /^\d{4}-\d{2}-\d{2}$/;

const isPlace = ({id, type, country}) =>
  PLACE_ID.test(id) && TYPES.includes(type) && COUNTRIES.includes(country);

const toText = (value, limit) =>
  typeof value === "string" ?
    value.replace(/\s+/g, " ").trim().slice(0, limit) : "";

// What a visitor tapped, or null if it isn't something the site sends.
const readReport = (body) => {
  const {id, type, country, answer} = body || {};
  if (!isPlace({id, type, country}) || !ANSWERS.includes(answer)) return null;
  if (answer === "not-halal" && type !== "restaurants") return null;
  const name = toText(body.name, TEXT_LIMITS.name);
  return name ? {id, type, country, answer, name} : null;
};

const readPhotoDetails = (body) => {
  const {id, type, country, kind} = body || {};
  if (!isPlace({id, type, country}) || !PHOTO_KINDS.includes(kind)) return null;
  const name = toText(body.name, TEXT_LIMITS.name);
  return name ? {id, type, country, kind, name} : null;
};

const isTime = (minutes) =>
  Number.isInteger(minutes) && minutes >= 0 && minutes <= 2880;

// Seven days from Sunday, each a list of [opens, closes] in minutes.
const isHours = (hours) =>
  Array.isArray(hours) && hours.length === 7 && hours.every((day) =>
    Array.isArray(day) && day.length <= 4 && day.every((span) =>
      Array.isArray(span) && span.length === 2 &&
      span.every(isTime) && span[0] < span[1]));

const isCoords = (coords) =>
  Array.isArray(coords) && coords.length === 2 &&
  coords.every(Number.isFinite) &&
  Math.abs(coords[0]) <= 90 && Math.abs(coords[1]) <= 180;

const isWebsite = (value) => /^https?:\/\/[^\s"<>]+$/i.test(value);

// Keeps only the fields the site knows, or answers what is wrong with them.
const readChange = (body) => {
  const {id, type, country, change} = body || {};
  if (!isPlace({id, type, country})) return {reason: "place"};
  if (!change || typeof change !== "object") return {reason: "change"};
  const kept = {type, country};
  const name = toText(body.name, TEXT_LIMITS.name);
  if (name) kept.name = name;
  const set = {};
  const given = change.set || {};
  for (const [key, limit] of Object.entries(TEXT_LIMITS)) {
    if (typeof given[key] === "string") set[key] = toText(given[key], limit);
  }
  if (set.name === "") return {reason: "name"};
  if (set.website && !isWebsite(set.website)) return {reason: "website"};
  for (const key of FACTS) {
    if (given[key] === undefined) continue;
    if (!FACT_VALUES.includes(given[key])) return {reason: "facts"};
    set[key] = given[key];
  }
  if (given.hours !== undefined && given.hours !== null) {
    if (!isHours(given.hours)) return {reason: "hours"};
    set.hours = given.hours;
  }
  if (given.coords) {
    if (!isCoords(given.coords)) return {reason: "coords"};
    set.coords = given.coords;
  }
  if (Object.keys(set).length > 0) kept.set = set;
  if (change.status) {
    if (!STATUSES.includes(change.status)) return {reason: "status"};
    kept.status = change.status;
  }
  if (change.checkedOn) {
    if (!DAY.test(change.checkedOn)) return {reason: "date"};
    kept.checkedOn = change.checkedOn;
  }
  if (id.startsWith("add-") && !(set.name && set.area)) {
    return {reason: "name"};
  }
  return {id, change: kept};
};

module.exports = {
  PLACE_ID,
  isHours,
  readChange,
  readPhotoDetails,
  readReport,
};
