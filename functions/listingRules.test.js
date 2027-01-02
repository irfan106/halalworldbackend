// Run with: npm --prefix functions test
const test = require("node:test");
const assert = require("node:assert");
const {readChange, readPhotoDetails, readReport} = require("./listingRules");

const place = {
  id: "66093f53f0ba9b88a9b69588",
  type: "restaurants",
  country: "jp",
};
const change = (set, more) => readChange({...place, change: {set, ...more}});

test("a report is one of the answers on the site", () => {
  const report = {...place, name: " Zicon ", answer: "closed", extra: 1};
  assert.deepStrictEqual(readReport(report), {
    ...place, name: "Zicon", answer: "closed",
  });
  assert.strictEqual(readReport({...report, answer: "awful"}), null);
  assert.strictEqual(readReport({...report, id: "../site"}), null);
  assert.strictEqual(readReport({...report, country: "us"}), null);
  assert.strictEqual(readReport({...report, name: ""}), null);
  assert.strictEqual(readReport(undefined), null);
});

test("only a restaurant can stop being halal", () => {
  const mosque = {...place, type: "mosques", name: "A", answer: "not-halal"};
  assert.strictEqual(readReport(mosque), null);
});

test("a photo says what it shows", () => {
  assert.ok(readPhotoDetails({...place, name: "A", kind: "menu"}));
  assert.strictEqual(readPhotoDetails({...place, name: "A"}), null);
});

test("a correction keeps only fields the site knows", () => {
  const {change: kept} = change(
      {name: "New  name", pork: "no", admin: true},
      {checkedOn: "2027-01-03", photos: ["x"]},
  );
  assert.deepStrictEqual(kept, {
    type: "restaurants",
    country: "jp",
    set: {name: "New name", pork: "no"},
    checkedOn: "2027-01-03",
  });
});

test("a correction that can't be right is refused", () => {
  assert.strictEqual(change({name: " "}).reason, "name");
  assert.strictEqual(change({website: "javascript:x"}).reason, "website");
  assert.strictEqual(change({pork: "maybe"}).reason, "facts");
  assert.strictEqual(change({hours: [[[600, 540]]]}).reason, "hours");
  assert.strictEqual(change({coords: [200, 1]}).reason, "coords");
  assert.strictEqual(change({}, {status: "gone"}).reason, "status");
  assert.strictEqual(change({}, {checkedOn: "soon"}).reason, "date");
});

test("a new place needs a name and an area", () => {
  const added = {...place, id: "add-0123456789ab"};
  const without = readChange({...added, change: {set: {name: "A"}}});
  assert.strictEqual(without.reason, "name");
  const set = {name: "A", area: "Tokyo"};
  assert.ok(readChange({...added, change: {set}}).change);
});
