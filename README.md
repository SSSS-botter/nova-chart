# NOVA Chart

NOVA Chart is a browser-based market chart prototype with Hyperliquid perpetual
market data, chart indicators, alerts, backtesting, and a local paper strategy.

## Use NOVA Chart

- Browser version: [Open NOVA Chart](https://ssss-botter.github.io/nova-chart/)
- Repository and source: [SSSS-botter/nova-chart](https://github.com/SSSS-botter/nova-chart)
- Windows desktop app: [Download NOVA-Chart-Updated.exe](https://github.com/SSSS-botter/nova-chart/raw/main/downloads/NOVA-Chart-Updated.exe)

The Windows app requires Windows 10/11 and the Microsoft Edge WebView2 Runtime.

## Strategy mode

The current strategy combines Supertrend (ATR 10, multiplier 3) with MA20/MA50.
Paper auto-trading is off by default and must be started from the strategy
panel. It uses a simulated 10,000 USDC balance, risks up to 0.5% of simulated
equity per position, caps notional exposure at 1x, and stops after a 1% daily
realized loss. Simulated state is stored in the browser's local storage.

This static GitHub Pages app does not submit exchange orders. Do not put a
wallet private key, API secret, or account token into the browser or repository.
Exchange testnet/live execution requires a separately deployed, authenticated
backend with server-side secrets and independent risk checks. The current
frontend is not an order-execution or financial-advice service.
