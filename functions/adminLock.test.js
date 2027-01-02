// Knowing the address of the admin page, or whose account it belongs to, must
// not be enough to read or change anything.
const {after, before, test} = require("node:test");
const assert = require("node:assert");
const express = require("express");
const admin = require("firebase-admin");

process.env.ADMIN_EMAILS = "Owner@example.com";
delete process.env.FUNCTIONS_EMULATOR;
admin.initializeApp({projectId: "demo-lock"});
const {office} = require("./listings");

const SITE = "https://halal-world.co.in";
const OWNER = {
  email: "owner@example.com",
  email_verified: true,
  firebase: {sign_in_provider: "google.com"},
};
const realCheck = admin.auth().verifyIdToken;
let server;
let base;

before(() => new Promise((resolve) => {
  const app = express();
  app.use(express.json());
  app.use("/admin", office);
  server = app.listen(0, "127.0.0.1", () => {
    base = `http://127.0.0.1:${server.address().port}/admin`;
    resolve();
  });
}));
after(() => server.close());

// Signs in as someone Google has vouched for.
const as = (user) => {
  admin.auth().verifyIdToken = async () => user;
};
const ask = async (path = "/new-id", {token = "token", origin = SITE,
  method = "GET"} = {}) => {
  const response = await fetch(base + path, {
    method,
    headers: {origin, ...(token && {authorization: `Bearer ${token}`})},
  });
  return response.status;
};

test("the owner gets in", async () => {
  as(OWNER);
  assert.equal(await ask(), 200);
});

test("nobody gets in without signing in, on any address", async () => {
  as(OWNER);
  const routes = office.stack.filter(({route}) => route)
      .map(({route}) => [route.path, Object.keys(route.methods)[0]]);
  assert.ok(routes.length >= 7);
  for (const [path, method] of routes) {
    const status = await ask(path, {token: "", method: method.toUpperCase()});
    assert.equal(status, 401, `${method} ${path}`);
  }
});

test("a made-up sign-in with the owner's address is refused", async () => {
  admin.auth().verifyIdToken = realCheck;
  const part = (value) =>
    Buffer.from(JSON.stringify(value)).toString("base64url");
  const now = Math.floor(Date.now() / 1000);
  const claims = part({...OWNER, sub: "1", aud: "demo-lock", iat: now,
    exp: now + 3600, iss: "https://securetoken.google.com/demo-lock"});
  assert.equal(await ask("/new-id", {token: "nonsense"}), 401);
  for (const head of [{alg: "none"}, {alg: "HS256", kid: "x"}]) {
    assert.equal(
        await ask("/new-id", {token: `${part(head)}.${claims}.AAAA`}), 401);
  }
});

test("another Google account is refused", async () => {
  as({...OWNER, email: "stranger@example.com"});
  assert.equal(await ask(), 403);
  as({...OWNER, email: "owner@example.com.evil.test"});
  assert.equal(await ask(), 403);
  as({...OWNER, email: undefined});
  assert.equal(await ask(), 403);
});

test("the owner's address counts only when Google vouches for it", async () => {
  as({...OWNER, firebase: {sign_in_provider: "password"}});
  assert.equal(await ask(), 403);
  as({...OWNER, email_verified: false});
  assert.equal(await ask(), 403);
});

test("another website can't use the owner's sign-in", async () => {
  as(OWNER);
  assert.equal(await ask("/new-id", {origin: "https://evil.test"}), 401);
});

test("with no list, nobody gets in", async () => {
  as(OWNER);
  process.env.ADMIN_EMAILS = "";
  assert.equal(await ask(), 403);
  process.env.ADMIN_EMAILS = "Owner@example.com";
});
