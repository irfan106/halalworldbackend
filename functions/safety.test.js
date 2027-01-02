// What a stranger can make the server do: nothing expensive, and nothing that
// shows how it works inside.
const {after, before, test} = require("node:test");
const assert = require("node:assert");
const admin = require("firebase-admin");

delete process.env.FUNCTIONS_EMULATOR;
delete process.env.FIRESTORE_EMULATOR_HOST;
process.env.GCLOUD_PROJECT = "demo-safety";
const {api} = require("./index");
const {createStore, pickPage} = require("./listStore");
const {takePlace} = require("./readLabel");

const SITE = "https://halal-world.co.in";
const rows = Array.from({length: 300}, (_, index) =>
  ({name: `Place ${index}`, country: "jp", prefecture: "Tokyo"}));
let reads = 0;
let server;
let base;

before(() => new Promise((resolve) => {
  global.firestoreDB = {
    collection: () => ({
      where: (field, same, country) => ({
        get: async () => {
          reads += 1;
          if (country === "cand") throw new Error("secret database detail");
          return {docs: rows.map((row, index) =>
            ({id: String(index), data: () => row}))};
        },
      }),
    }),
  };
  server = require("node:http").createServer(api).listen(0, "127.0.0.1", () => {
    base = `http://127.0.0.1:${server.address().port}`;
    resolve();
  });
}));
after(async () => {
  server.close();
  await Promise.all(admin.apps.map((app) => app.delete()));
});

const ask = async (query, visitor = "10.0.0.1") => {
  const response = await fetch(`${base}/api-graph`, {
    method: "POST",
    headers: {"content-type": "application/json", "x-forwarded-for": visitor},
    body: JSON.stringify({query}),
  });
  return {status: response.status, headers: response.headers,
    body: await response.json()};
};
const LIST =
  "restaurants(country: \"jp\", limit: 1000, offset: 0) { _id name }";

test("a list is read from the database once, however often it's asked for",
    async () => {
      const answers = await Promise.all([1, 2, 3, 4].map(() =>
        ask(`{ ${LIST} }`)));
      answers.forEach(({body}) =>
        assert.equal(body.data.restaurants.length, 300));
      assert.equal(reads, 1);
      assert.equal(answers[0].headers.get("content-encoding"), "gzip");
      assert.equal(answers[0].headers.get("x-powered-by"), null);
    });

test("one question can't ask for many lists or many copies", async () => {
  const many = Array.from({length: 5}, (_, n) => `a${n}: ${LIST}`).join(" ");
  const copies = Array.from({length: 60}, (_, n) => `a${n}: name`).join(" ");
  assert.equal((await ask(`{ ${many} }`)).status, 400);
  assert.equal((await ask(`{ ${LIST.replace("name", copies)} }`)).status, 400);
  assert.equal((await ask(`{ ${LIST} } #${"x".repeat(4000)}`)).status, 413);
});

test("a question can't hide its size", async () => {
  const many = Array.from({length: 30}, (_, i) => `a${i}: name`).join(" ");
  const spread = await ask(`{ restaurants(country: "jp", limit: 9, offset: 0)
    { ...F } } fragment F on Restaurant { ${many} }`, "10.0.1.1");
  assert.equal(spread.status, 400);
  assert.match(spread.body.errors[0].message, /no fragments/);

  const long = `{ ${LIST} }${" ".repeat(4000)}`;
  const send = async (path, type, body) => (await fetch(base + path, {
    method: body ? "POST" : "GET", body,
    headers: {"content-type": type, "x-forwarded-for": "10.0.1.2"},
  })).status;
  const json = "application/json";
  const address = `query=${encodeURIComponent(long)}`;
  assert.equal(await send("/api-graph", json, JSON.stringify({query: long})),
      413);
  assert.equal(await send("/api-graph", json, JSON.stringify({query: [long]})),
      400);
  assert.equal(await send("/api-graph", "application/graphql", long), 400);
  assert.equal(await send(`/api-graph?${address}`, json), 413);
  assert.equal(await send(`/api-graph?${address}&query=x`, json), 413);
  assert.equal(await send(`/api-graph?${"a&".repeat(1001)}${address}`, json),
      413);
});

test("nobody can change data or read the plan of the API", async () => {
  const change = "mutation { createMosque(mosqueInput: " +
    "{name: \"x\", country: \"jp\"}) { _id } }";
  assert.equal((await ask(change)).status, 400);
  assert.equal((await ask("{ __schema { types { name } } }")).status, 400);
  const page = await fetch(`${base}/api-graph`,
      {headers: {accept: "text/html"}});
  assert.doesNotMatch(await page.text(), /graphiql/i);
});

test("errors don't show what went wrong inside", async () => {
  const {body} = await ask(`{ ${LIST.replace("jp", "cand")} }`);
  assert.doesNotMatch(JSON.stringify(body), /secret/);
  const broken = await fetch(`${base}/admin/inbox`, {
    method: "POST",
    headers: {"content-type": "application/json"},
    body: "{broken",
  });
  assert.equal(broken.status, 400);
  assert.deepEqual(await broken.json(), {reason: "request"});
});

test("only the photo addresses take something large", async () => {
  const send = (path) => fetch(base + path, {
    method: "POST",
    headers: {"content-type": "application/json", "origin": SITE},
    body: JSON.stringify({image: "x".repeat(300 * 1024)}),
  });
  assert.equal((await send("/listings/report")).status, 413);
  assert.equal((await send("/read-label")).status, 400);
});

test("another site may read the lists, but not use the rest", async () => {
  const allowed = async (path) => (await fetch(base + path, {
    method: "OPTIONS",
    headers: {"origin": "https://evil.example",
      "access-control-request-method": "POST"},
  })).headers.get("access-control-allow-origin");
  assert.equal(await allowed("/api-graph"), "*");
  assert.equal(await allowed("/admin/inbox"), null);
  assert.equal(await allowed("/read-label"), null);
});

test("a visitor who asks without stopping is turned away", async () => {
  let status = 200;
  for (let count = 0; count < 130 && status === 200; count += 1) {
    status = (await ask("{ enumbers { Number } }", "10.0.0.9")).status === 429 ?
      429 : 200;
  }
  assert.equal(status, 429);
  assert.equal((await ask(`{ ${LIST} }`, "10.0.0.8")).status, 200);
});

test("a failed reading is tried again", async () => {
  let count = 0;
  const read = createStore(async () => {
    count += 1;
    if (count === 1) throw new Error("no answer");
    return ["row"];
  });
  await assert.rejects(read("a"));
  assert.deepEqual(await read("a"), ["row"]);
});

test("a page can't start before the list or end below zero", () => {
  assert.deepEqual(pickPage([1, 2, 3], {limit: 2, offset: -1}), [1, 2]);
  assert.deepEqual(pickPage([1, 2, 3], {limit: -1, offset: 0}), []);
});

test("photos used up in an hour come back in the next", async () => {
  let saved = {};
  const db = {
    collection: () => ({doc: () => ({})}),
    runTransaction: (work) => work({
      get: async () => ({data: () => saved}),
      set: (_, next) => (saved = next),
    }),
  };
  const now = Date.now();
  const taken = [];
  for (let count = 0; count < 30; count += 1) {
    taken.push(await takePlace(db, now));
  }
  assert.equal(taken.filter(Boolean).length, 25);
  assert.equal(await takePlace(db, now + 60 * 60 * 1000), true);
});
