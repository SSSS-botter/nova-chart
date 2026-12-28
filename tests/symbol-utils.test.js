const assert = require("node:assert/strict");
const test = require("node:test");
const { findSymbolProfile, normalizeSymbol } = require("../symbol-utils.js");

test("normalizes DEX prefixes without changing Hyperliquid's namespace casing", () => {
  assert.equal(normalizeSymbol("XYZ:JP225"), "xyz:JP225");
  assert.equal(normalizeSymbol("XYZ:JP225-PERP"), "xyz:JP225");
  assert.equal(normalizeSymbol("HYPERLIQUID:XYZ:JP225"), "xyz:JP225");
});

test("resolves a DEX profile by its canonical coin name", () => {
  const profile = { name: "JP225", coin: "xyz:JP225", dex: "xyz", hyperliquid: true };
  assert.equal(findSymbolProfile({ "xyz:JP225": profile }, normalizeSymbol("XYZ:JP225")), profile);

  const soxl = { name: "SOXL", coin: "xyz:SOXL", dex: "xyz", hyperliquid: true };
  assert.equal(findSymbolProfile({ "xyz:SOXL": soxl }, normalizeSymbol("XYZ:SOXL")), soxl);
});

test("keeps resolving unprefixed profiles and quote-suffixed input", () => {
  const profile = { name: "Bitcoin", coin: "BTC", hyperliquid: true };
  assert.equal(findSymbolProfile({ BTCUSDC: profile }, normalizeSymbol("BTCUSDC")), profile);
});
