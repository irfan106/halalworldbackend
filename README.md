# Halal World API

The GraphQL API behind [Halal World](https://halal-world.co.in), a website for finding halal food and places to
pray in Japan, South Korea and Canada. It serves restaurants, mosques and food additives (E-numbers) from Firestore.

The website asks for the lists once, when it is built, and visitors get them from there. This API answers that build,
photos of labels, reports and the admin page.

- **Website:** https://halal-world.co.in
- **Website code:** https://github.com/irfan106/halalworldfrontend
- **API:** https://us-central1-halal-world-dc9dd.cloudfunctions.net/api/api-graph

![The Halal World website, which uses this API](docs/website.webp)

## What's in it

| | Japan (`jp`) | South Korea (`sk`) | Canada (`cand`) | Total |
| --- | --- | --- | --- | --- |
| Restaurants | 942 | 361 | 30 | 1,333 |
| Mosques and prayer rooms | 101 | 123 | 30 | 254 |

There are also 390 food additives with their halal status. Counts are from December 2026.

## Built with

- [Express](https://expressjs.com) and [express-graphql](https://github.com/graphql/express-graphql)
- [Cloud Functions for Firebase](https://firebase.google.com/docs/functions) on Node.js 22
- [Cloud Firestore](https://firebase.google.com/docs/firestore)

## Try it

From a terminal:

```sh
curl https://us-central1-halal-world-dc9dd.cloudfunctions.net/api/api-graph \
  -H "Content-Type: application/json" \
  -d '{"query":"{ mosques(country: \"sk\", limit: 5, offset: 0) { name location } }"}'
```

### Queries

| Query | Returns |
| --- | --- |
| `restaurants(country!, prefectures, limit!, offset!)` | One page of restaurants, in the chosen prefectures or in all of them |
| `allrestaurant(country!)` | Every restaurant in a country |
| `getRestaurantPrefectures(country!)` | Prefectures or provinces that have a restaurant |
| `mosques(country!, prefectures, limit!, offset!)` | One page of mosques and prayer rooms |
| `allMosques(country!)` | Every mosque and prayer room in a country |
| `getMosquesPrefectures(country!)` | Prefectures or provinces that have a mosque |
| `enumbers` | Every food additive |

`country` is `jp`, `sk` or `cand`. All fields are in
[`functions/graphql/schema`](functions/graphql/schema).

When you [run it on your computer](#run-it-on-your-computer), open the API's address in a browser to get GraphiQL, where
you can write a query and browse the schema. The live API doesn't offer it.

![GraphiQL with a query for restaurants in Kyoto and its result](docs/graphiql.webp)

### Limits

- One question may ask for three lists and 40 fields, in up to 3,000 characters and without fragments.
- One visitor may ask 120 questions in ten minutes and 1,000 a day.
- Lists stay in memory for ten minutes, so a change in Firestore can take that long to show here.
- Any website may read the lists. Only Halal World's own pages may send label photos or use the admin page from a browser.
- At most five copies of the function run at once, which keeps a flood of requests from costing money.

### The GraphQL API is read-only

It has no sign-in, so it doesn't offer any way to change data. `createRestaurant`, `createMosque` and
`createENumber` exist only when it runs against the local Firestore emulator. Live listings are corrected on the
website's [admin page](#corrections-reports-and-photos) or in the
[Firebase console](https://console.firebase.google.com/project/halal-world-dc9dd/firestore).

## Run it on your computer

You need:

- [Node.js](https://nodejs.org) 22 or newer
- The [Firebase CLI](https://firebase.google.com/docs/cli): `npm install -g firebase-tools`
- [Java](https://adoptium.net) 21 or newer. The API doesn't use it, but Firebase's local copy of Firestore does.

You don't need a key file or access to the Firebase project.

1. Install the packages:

   ```sh
   git clone https://github.com/irfan106/halalworldbackend.git
   cd halalworldbackend
   npm install
   npm --prefix functions install
   ```

2. Start the API and a local Firestore:

   ```sh
   npm run dev
   ```

3. In a second terminal, copy the live listings into the local Firestore. This only reads from the live API.

   ```sh
   npm run seed
   ```

The API is now at http://localhost:5001/demo-halal-world/us-central1/api/api-graph. The local Firestore starts empty
each time, so run `npm run seed` again after a restart.

To use it with the website, see
[Use a local backend instead](https://github.com/irfan106/halalworldfrontend#use-a-local-backend-instead).

## Commands

| Command | What it does |
| --- | --- |
| `npm run dev` | Starts the API, a local Firestore and a local sign-in |
| `npm run seed` | Fills the local Firestore from the live API |
| `npm --prefix functions test` | Runs the tests |
| `npm --prefix functions run lint` | Checks code style. Deploying runs this too and stops if it fails. |

## Deploy

You need access to the `halal-world-dc9dd` Firebase project.

```sh
firebase deploy --only functions
```

The deployed function uses its own Google Cloud service account, so no key file is needed. Never commit one.

## Reading photos of labels

`POST /read-label` takes `{"image": "<JPEG in base64>"}` and answers `{"text": "..."}`. It passes the photo to
[Google Cloud Vision](https://cloud.google.com/vision/docs/ocr) and doesn't save it.

- The project needs the Cloud Vision API turned on. The function uses its own service account, so there is no key.
- Google reads 1,000 photos a month for free. The function stops at 900 a month and 90 a day, counted in the
  `labelReads` collection, so it doesn't cost anything.
- One visitor can send ten photos in ten minutes and 20 a day. Everyone together can send 25 an hour, so one person
  can't use up the day.
- The emulator has no Google account, so there it checks the photo and then answers `{"reason": "reader"}`.

## Ingredients of Korean products

`GET /korea-product?code=8801111187992` answers `{"code", "name", "brand", "ingredients", "updated"}`. The site asks it
only for Korean barcodes that Open Food Facts has no ingredients for. The data is Korea's Ministry of Food and Drug
Safety open data: [C005](https://www.foodsafetykorea.go.kr/api/openApiInfo.do?svc_no=C005) for the barcode and
[C002](https://www.foodsafetykorea.go.kr/api/openApiInfo.do?svc_no=C002) for the ingredients.

- It needs a free key from foodsafetykorea.go.kr. Until there is one, it answers `{"reason": "off"}` and the site works
  as before.
- Put the key in `functions/.env` as `KOREA_FOOD_KEY=...`, then deploy the functions. Git ignores that file.
- A key may ask for 500 barcodes a day, so answers are kept in memory for a day.

## Corrections, reports and photos

Visitors can say that a listing is right or wrong and send photos. Administrators can correct listings. The listings
themselves stay as they are: every correction is kept beside them and the website puts the two together.

| Address | What it does |
| --- | --- |
| `GET /listings/updates` | Corrections, added places, approved photos and the days visitors confirmed a listing |
| `POST /listings/report` | `{"id", "type", "country", "answer"}`: a listing is right, closed, moved, no longer halal or otherwise wrong |
| `POST /listings/photo` | A JPEG in base64, up to 600 KB, which waits for approval |
| `GET /listings/photo/:id` | An approved photo |
| `/admin/*` | Reports, photos and corrections, for administrators only |

- Administrators sign in with Google. Put their email addresses in `functions/.env.halal-world-dc9dd` as `ADMIN_EMAILS=...`, separated by
  commas, then deploy the functions. Git ignores that file. Until then nobody can use `/admin`.
- The emulator accepts `admin@example.com`.
- Limits on how much one visitor and everyone together can send keep this within Firebase's free amounts. They are at the
  top of [`functions/listings.js`](functions/listings.js).
- Nothing about the visitor is stored. Firestore collections: `site`, `reports`, `photos` and `changeLog`.

## Where things are

```
functions/
  index.js             The Cloud Function: Express, /api-graph, /read-label, /korea-product, /listings and /admin
  listStore.js         Reads the lists from Firestore and keeps them in memory
  graphqlRules.js      How much one question may ask for
  readLabel.js         Reads the text in a photo of a food label
  listings.js          Reports, photos and corrections
  listingRules.js      What a correction may contain
  koreaProduct.js      Finds the ingredients of a Korean product
  graphql/schema/      Types and queries
  graphql/resolvers/   Answers each query from the lists in memory
scripts/
  seed-emulator.js     Copies live listings into the local Firestore
firebase.json          Function and emulator settings
```

`app.js` is an older way to run the API without Firebase's tools. It needs a service account key and reads the live
database, so use `npm run dev` instead. The top-level `graphql/` folder is an older copy that nothing uses.
