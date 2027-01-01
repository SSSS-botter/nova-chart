# NOVA Chart

NOVA Chart is a browser-based market chart prototype with Hyperliquid perpetual
market data, chart indicators, alerts, backtesting, an experimental in-browser ML
signal, and a local paper-trading game.

## Use NOVA Chart

- Browser version: [Open NOVA Chart](https://ssss-botter.github.io/nova-chart/)
- Repository and source: [SSSS-botter/nova-chart](https://github.com/SSSS-botter/nova-chart)
- Windows desktop app: [Download NOVA-Chart-Updated.exe](https://github.com/SSSS-botter/nova-chart/raw/main/downloads/NOVA-Chart-Updated.exe)

The Windows app requires Windows 10/11 and the Microsoft Edge WebView2 Runtime.

## ML signals and paper trading

Select a Hyperliquid perpetual to train the lightweight logistic-regression
model locally on recent candle features. It reports a chronological holdout
score separately from its current experimental signal. The model score is
uncalibrated; neither metric is a guarantee or a validated forecast. Training
is bounded to recent candles, uses no external service, and runs in the browser.
Supertrend (ATR 10, multiplier 3) is used as a simulated stop, not as an ML
prediction.

Paper auto-trading is off by default and must be started from the strategy
panel. It uses a simulated 10,000 USDC balance, risks up to 0.5% of simulated
equity per position, caps notional exposure at 1x, and stops after a 1% daily
realized loss. Simulated trades, results, and practice progress are stored in
the browser's local storage. The level and achievements are for practice only
and have no monetary value.

This static GitHub Pages app does not submit exchange orders. Do not put a
wallet private key, API secret, or account token into the browser or repository.
Exchange testnet/live execution requires a separately deployed, authenticated
backend with server-side secrets and independent risk checks. The current
frontend is not an order-execution or financial-advice service.

Run the built-in logic tests with `node --test tests/*.test.js`.
