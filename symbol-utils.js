(function (root) {
  function normalizeSymbol(value) {
    const compact = String(value || "")
      .trim()
      .replace(/\s+/g, "")
      .replace(/^HYPERLIQUID:/i, "")
      .replace(/[-_]/g, "");
    const separator = compact.indexOf(":");
    if (separator < 0) return compact.toUpperCase().replace(/PERP$/i, "");

    const dex = compact.slice(0, separator).toLowerCase();
    const coin = compact.slice(separator + 1).toUpperCase().replace(/(?:USDC|USDT|PERP)$/i, "");
    return `${dex}:${coin}`;
  }

  function findSymbolProfile(profiles, normalized) {
    const separator = normalized.indexOf(":");
    const baseName = separator < 0
      ? normalized.replace(/(?:USDC|USDT|PERP)$/g, "")
      : normalized.slice(separator + 1);

    for (const [key, profile] of Object.entries(profiles)) {
      if (normalizeSymbol(key) === normalized) return profile;
      if (profile.coin && normalizeSymbol(profile.coin) === normalized) return profile;
      if (separator < 0 && normalizeSymbol(key) === `${baseName}USDC`) return profile;
      if (profile.name && profile.name.toUpperCase() === baseName) return profile;
    }
    return null;
  }

  const utilities = { normalizeSymbol, findSymbolProfile };
  root.NovaSymbolUtils = utilities;
  if (typeof module === "object" && module.exports) module.exports = utilities;
})(globalThis);
