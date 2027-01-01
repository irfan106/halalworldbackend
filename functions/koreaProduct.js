// Finds the ingredients of a Korean product in the open data of Korea's
// Ministry of Food and Drug Safety (foodsafetykorea.go.kr).
//
// C005 turns a barcode into a product report number, and C002 turns that into
// the ingredients the maker reported. Both are free but need a key. Until
// KOREA_FOOD_KEY is set in functions/.env, this answers "off".
const {createLimiter, getVisitor, isOurSite} = require("./readLabel");

const API = "https://openapi.foodsafetykorea.go.kr/api";
// A key may ask for 500 barcodes a day, so answers are kept for a while.
const KEEP_MS = 24 * 60 * 60 * 1000;
const MAX_REPORTS = 3;

const isTooFast = createLimiter(30, 100);
const kept = new Map();

const isKoreanBarcode = (code) =>
  typeof code === "string" && /^880\d{10}$/.test(code);

// The rows of one answer. "INFO-200" is how they say that nothing was found.
const readRows = (service, body) => {
  const answer = (body && body[service]) || body || {};
  if (Array.isArray(answer.row)) return answer.row;
  const code = answer.RESULT && answer.RESULT.CODE;
  if (code === "INFO-200") return [];
  throw new Error(`${service} answered ${code || "without rows"}`);
};

// One barcode can have older reports, and versions made only for export.
// Products that are still made come first.
const pickReports = (rows) => {
  const isOld = (row) => (row.END_DT || row.CLSBIZ_DT ? 1 : 0);
  const seen = new Set();
  return rows
      .filter(({PRDLST_REPORT_NO: number, PRDLST_NM: name}) => {
        if (!number || seen.has(number) || /수출/.test(name)) return false;
        return seen.add(number);
      })
      .sort((a, b) => isOld(a) - isOld(b))
      .slice(0, MAX_REPORTS);
};

const toDate = (text) => /^\d{8}$/.test(text || "") ?
  `${text.slice(0, 4)}-${text.slice(4, 6)}-${text.slice(6)}` : "";

const ask = async (key, service, filter) => {
  const url = `${API}/${key}/${service}/json/1/20/${filter}`;
  let response;
  try {
    response = await fetch(url, {signal: AbortSignal.timeout(8000)});
  } catch (error) {
    // Their messages can hold the address, and the key is part of it.
    throw new Error(`${service} didn't answer`);
  }
  if (!response.ok) throw new Error(`${service} answered ${response.status}`);
  return readRows(service, await response.json().catch(() => null));
};

const findProduct = async (key, code) => {
  const reports = pickReports(await ask(key, "C005", `BAR_CD=${code}`));
  for (const {PRDLST_REPORT_NO: number, PRDLST_NM, BSSH_NM} of reports) {
    const rows = await ask(key, "C002", `PRDLST_REPORT_NO=${number}`);
    const [latest] = rows
        .filter((row) => row.RAWMTRL_NM && row.RAWMTRL_NM.trim())
        .sort((a, b) => (b.CHNG_DT || "").localeCompare(a.CHNG_DT || ""));
    if (latest) {
      return {
        code,
        name: latest.PRDLST_NM || PRDLST_NM || "",
        brand: latest.BSSH_NM || BSSH_NM || "",
        ingredients: latest.RAWMTRL_NM.trim(),
        updated: toDate(latest.CHNG_DT || latest.PRMS_DT),
      };
    }
  }
  return null;
};

const koreaProduct = async (req, res) => {
  const fail = (status, reason) => res.status(status).json({reason});
  const key = process.env.KOREA_FOOD_KEY;
  const code = req.query.code;
  if (!isOurSite(req)) return fail(403, "site");
  if (!isKoreanBarcode(code)) return fail(400, "code");
  if (!key) return fail(404, "off");

  const known = kept.get(code);
  if (known && known.until > Date.now()) {
    return known.product ? res.json(known.product) : fail(404, "unknown");
  }
  if (isTooFast(getVisitor(req))) return fail(429, "fast");
  try {
    const product = await findProduct(key, code);
    if (kept.size > 2000) kept.clear();
    kept.set(code, {product, until: Date.now() + KEEP_MS});
    return product ? res.json(product) : fail(404, "unknown");
  } catch (error) {
    console.error("Looking up a Korean product failed:", error.message);
    return fail(502, "source");
  }
};

module.exports = {koreaProduct, pickReports, readRows, isKoreanBarcode};
