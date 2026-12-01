const test = require("node:test");
const assert = require("node:assert");
const {normalizeCode, licenseFromCode} = require("../activate_license");

test("normalizeCode formats and rejects", () => {
  assert.strictEqual(normalizeCode("uw47uhrm"), "UW47-UHRM");
  assert.strictEqual(normalizeCode(" UW47-UHRM "), "UW47-UHRM");
  assert.throws(() => normalizeCode("UW47"), /giltig kod/);
  assert.throws(() => normalizeCode(undefined), /giltig kod/);
});

test("licenseFromCode maps article to features", () => {
  const l = licenseFromCode(
      {status: "ledig", articleId: "VERIFONE_STANDARD"}, "abcdefghij",
      "UW47-UHRM");
  assert.deepStrictEqual(l.features, {cardPayment: true});
  assert.strictEqual(l.status, "active");
  assert.strictEqual(l.licenseId, "PGP-ABCDEFG");
  assert.strictEqual(l.activatedWithCode, "UW47-UHRM");
});

test("licenseFromCode rejects used codes and unknown articles", () => {
  assert.throws(() => licenseFromCode(
      {status: "använd", articleId: "PGP_STANDARD"}, "u", "AAAA-BBBB"),
  /redan använd/);
  assert.throws(() => licenseFromCode(
      {status: "ledig", articleId: "NOPE"}, "u", "AAAA-BBBB"),
  /giltig artikel/);
});
