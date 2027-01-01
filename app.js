const canvas = document.getElementById("chartCanvas");
const ctx = canvas.getContext("2d");
const secondaryCanvas = document.getElementById("secondaryCanvas");
const secondaryCtx = secondaryCanvas.getContext("2d");
const legend = document.getElementById("chartLegend");
const tooltip = document.getElementById("crosshairTooltip");
const { findSymbolProfile, normalizeSymbol } = window.NovaSymbolUtils;
const { analyze: analyzePaperModel } = window.NovaPaperModel;

let candleCount = 110;
let viewStart = 20;
let crosshair = null;
let showMA = true;
let showRSI = true;
let showVolume = true;
let showSupertrend = false;
let activeDraw = null;
let drawings = [];
let candleType = "candles";
let secondaryCandles = [];
let secondaryProfile = null;
let secondaryDrawings = [];
let secondaryActiveDraw = false;
let secondaryCrosshair = null;
let secondarySocket = null;
let secondaryLoadRequestId = 0;

const symbolProfiles = {
  "N225": { name: "日経平均株価", base: 49875, volatility: 85 },
  "TOPIX": { name: "TOPIX", base: 3426, volatility: 18 },
  "7203": { name: "トヨタ自動車", base: 2948, volatility: 24 },
  "9984": { name: "ソフトバンクグループ", base: 4182, volatility: 42 },
  "BTCUSDC": { name: "Bitcoin / USD Coin", base: 95000, volatility: 300, coin: "BTC", hyperliquid: true },
  "ZECUSDC": { name: "Zcash / USD Coin", base: 400, volatility: 8, coin: "ZEC", hyperliquid: true },
  "XYZ:TSLA": { name: "TSLA", base: 390, volatility: 3, coin: "xyz:TSLA", dex: "xyz", hyperliquid: true },
  "PARA:TOTAL2": { name: "TOTAL2", base: 760, volatility: 5, coin: "para:TOTAL2", dex: "para", hyperliquid: true },
};

function seededRandom(seed) {
  let value = seed % 2147483647;
  return () => {
    value = value * 16807 % 2147483647;
    return (value - 1) / 2147483646;
  };
}

function generateCandles(count, profile) {
  const random = seededRandom(22921 + Math.round(profile.base));
  const candles = [];
  let close = profile.base - profile.volatility * 19;
  let trend = 0.42;
  for (let i = 0; i < count; i++) {
    if (i > 60) trend = 0.75;
    if (i > 88) trend = 1.05;
    const drift = trend * profile.volatility * (0.24 + random() * 0.36);
    const open = close + (random() - 0.5) * profile.volatility * 0.5;
    close = open + drift + (random() - 0.48) * profile.volatility;
    const high = Math.max(open, close) + random() * profile.volatility * 0.75;
    const low = Math.min(open, close) - random() * profile.volatility * 0.75;
    const volume = 900000 + random() * 1800000 + (i > 88 ? random() * 1400000 : 0);
    candles.push({
      time: new Date(Date.now() - (count - i) * 15 * 60 * 1000),
      open, high, low, close, volume
    });
  }
  return candles;
}

let profile = symbolProfiles.N225;
let candles = generateCandles(candleCount, profile);

function movingAverage(period) {
  return candles.map((candle, i) => {
    if (i < period - 1) return null;
    const sum = candles.slice(i - period + 1, i + 1).reduce((acc, item) => acc + item.close, 0);
    return sum / period;
  });
}

function rsi(period = 14) {
  const values = new Array(candles.length).fill(null);
  for (let i = period; i < candles.length; i++) {
    let gains = 0;
    let losses = 0;
    for (let j = i - period + 1; j <= i; j++) {
      const change = candles[j].close - candles[j - 1].close;
      if (change >= 0) gains += change;
      else losses -= change;
    }
    const rs = losses === 0 ? 100 : gains / losses;
    values[i] = 100 - (100 / (1 + rs));
  }
  return values;
}

function calculateSupertrend(source, atrPeriod = 10, multiplier = 3) {
  if (!source || source.length < atrPeriod + 2) return { line: new Array(source?.length || 0).fill(null), direction: new Array(source?.length || 0).fill(1) };
  const tr = new Array(source.length).fill(0);
  const atr = new Array(source.length).fill(null);
  tr[0] = source[0].high - source[0].low;
  for (let i = 1; i < source.length; i++) {
    tr[i] = Math.max(
      source[i].high - source[i].low,
      Math.abs(source[i].high - source[i - 1].close),
      Math.abs(source[i].low - source[i - 1].close)
    );
  }
  let sum = 0;
  for (let i = 0; i < atrPeriod; i++) sum += tr[i];
  atr[atrPeriod - 1] = sum / atrPeriod;
  for (let i = atrPeriod; i < source.length; i++) {
    atr[i] = (atr[i - 1] * (atrPeriod - 1) + tr[i]) / atrPeriod;
  }

  const line = new Array(source.length).fill(null);
  const direction = new Array(source.length).fill(1);
  const finalUpper = new Array(source.length).fill(null);
  const finalLower = new Array(source.length).fill(null);
  let trend = 1;
  for (let i = atrPeriod - 1; i < source.length; i++) {
    const basicUpper = (source[i].high + source[i].low) / 2 + multiplier * atr[i];
    const basicLower = (source[i].high + source[i].low) / 2 - multiplier * atr[i];
    if (i > atrPeriod - 1) {
      finalUpper[i] = basicUpper < finalUpper[i - 1] || source[i - 1].close > finalUpper[i - 1]
        ? basicUpper : finalUpper[i - 1];
      finalLower[i] = basicLower > finalLower[i - 1] || source[i - 1].close < finalLower[i - 1]
        ? basicLower : finalLower[i - 1];
    } else {
      finalUpper[i] = basicUpper;
      finalLower[i] = basicLower;
    }

    if (i === atrPeriod - 1) {
      trend = source[i].close >= (source[i].high + source[i].low) / 2 ? 1 : -1;
    } else if (trend === -1 && source[i].close > finalUpper[i - 1]) {
      trend = 1;
    } else if (trend === 1 && source[i].close < finalLower[i - 1]) {
      trend = -1;
    }
    direction[i] = trend;
    line[i] = trend === 1 ? finalLower[i] : finalUpper[i];
  }
  return { line, direction };
}

function readPaperState() {
  const initial = {
    enabled: false,
    initialEquity: 10000,
    equity: 10000,
    dailyStartEquity: 10000,
    day: new Date().toISOString().slice(0, 10),
    position: null,
    trades: [],
    totalPnl: 0,
    completedTrades: 0,
    winningTrades: 0,
    xp: 0,
    currentStreak: 0,
    bestStreak: 0,
    dailyTrades: 0
  };
  try {
    const saved = JSON.parse(localStorage.getItem("nova-paper-strategy") || "null");
    if (!saved || typeof saved !== "object") return initial;
    const trades = Array.isArray(saved.trades) ? saved.trades.slice(0, 50) : [];
    const hasSavedValue = key => Object.prototype.hasOwnProperty.call(saved, key);
    const legacyTotalPnl = Number.isFinite(Number(saved.equity)) && Number.isFinite(Number(saved.initialEquity))
      ? Number(saved.equity) - Number(saved.initialEquity)
      : trades.reduce((sum, trade) => sum + (Number(trade.pnl) || 0), 0);
    return {
      ...initial,
      ...saved,
      enabled: false,
      trades,
      totalPnl: hasSavedValue("totalPnl") && Number.isFinite(Number(saved.totalPnl))
        ? Number(saved.totalPnl) : legacyTotalPnl,
      completedTrades: hasSavedValue("completedTrades") && Number.isFinite(Number(saved.completedTrades))
        ? Math.max(0, Number(saved.completedTrades)) : trades.length,
      winningTrades: hasSavedValue("winningTrades") && Number.isFinite(Number(saved.winningTrades))
        ? Math.max(0, Number(saved.winningTrades))
        : trades.filter(trade => Number(trade.pnl) > 0).length,
      xp: Math.max(0, Number(saved.xp) || 0),
      currentStreak: Math.max(0, Number(saved.currentStreak) || 0),
      bestStreak: Math.max(0, Number(saved.bestStreak) || 0),
      dailyTrades: Math.max(0, Number(saved.dailyTrades) || 0)
    };
  } catch {
    return initial;
  }
}

let paperState = readPaperState();
let lastProcessedCandleTime = null;
let modelAnalysisCache = null;

function persistPaperState() {
  localStorage.setItem("nova-paper-strategy", JSON.stringify(paperState));
}

function currentStrategySignal(source = candles) {
  if (!profile.hyperliquid) return { side: "flat", reason: "実データを選択してください", stop: null };
  if (source.length < 62) return { side: "flat", reason: "学習データ不足", stop: null };
  const analysis = getModelAnalysis(source);
  const trend = calculateSupertrend(source, 10, 3);
  const lastIndex = source.length - 1;
  const stop = trend.line[lastIndex];
  return { side: analysis.side, reason: analysis.reason, stop, analysis };
}

function getModelAnalysis(source = candles) {
  const last = source.at(-1);
  const close = last?.close;
  const now = Date.now();
  if (modelAnalysisCache && modelAnalysisCache.symbol === profile.coin &&
    modelAnalysisCache.interval === activeInterval && modelAnalysisCache.length === source.length &&
    modelAnalysisCache.close === close && now - modelAnalysisCache.updatedAt < 1500) {
    return modelAnalysisCache.analysis;
  }
  const analysis = analyzePaperModel(source);
  modelAnalysisCache = { symbol: profile.coin, interval: activeInterval, length: source.length, close, updatedAt: now, analysis };
  return analysis;
}

function updateModelView() {
  const signalNode = document.getElementById("mlSignal");
  const accuracyNode = document.getElementById("modelAccuracy");
  const samplesNode = document.getElementById("modelSamples");
  if (!profile.hyperliquid) {
    signalNode.textContent = "実データを待っています";
    signalNode.className = "signal";
    document.getElementById("aiText").textContent =
      "Hyperliquidの先物銘柄を選ぶと、ローソク足データでブラウザー内学習します。";
    document.getElementById("modelScoreBar").style.width = "0%";
    document.getElementById("modelScoreValue").textContent = "--";
    accuracyNode.textContent = "--";
    samplesNode.textContent = "--";
    return;
  }
  const analysis = getModelAnalysis();
  const label = analysis.side === "long" ? "上昇予測" :
    analysis.side === "short" ? "下落予測" : analysis.reason;
  signalNode.textContent = label;
  signalNode.className = `signal ${analysis.side === "long" ? "positive" : analysis.side === "short" ? "negative" : ""}`;
  document.getElementById("aiText").textContent = analysis.probability === null
    ? "予測に必要な履歴が不足しています。より多くのローソク足を読み込んでください。"
    : `過去データの特徴から次の足を推定しています。未校正のモデル上昇スコア ${Math.round(analysis.probability * 100)}%。売買推奨ではありません。`;
  const probability = analysis.probability;
  document.getElementById("modelScoreBar").style.width =
    `${probability === null ? 0 : Math.round(probability * 100)}%`;
  document.getElementById("modelScoreValue").textContent =
    probability === null ? "--" : `${Math.round(probability * 100)}%`;
  accuracyNode.textContent = analysis.holdoutAccuracy === null
    ? "--" : `${(analysis.holdoutAccuracy * 100).toFixed(1)}%`;
  samplesNode.textContent = analysis.holdoutAccuracy === null
    ? `${analysis.sampleCount} (不足)` : `${analysis.trainingSamples} / ${analysis.holdoutSamples}`;
}

function updateGameView() {
  const level = Math.floor(paperState.xp / 100) + 1;
  const xpInLevel = paperState.xp % 100;
  document.getElementById("paperLevel").textContent = `LEVEL ${level}`;
  document.getElementById("paperXp").textContent = String(paperState.xp);
  document.getElementById("paperXpBar").style.width = `${xpInLevel}%`;
  const progress = document.querySelector(".progress-track");
  progress.setAttribute("aria-valuenow", String(xpInLevel));
  document.getElementById("dailyQuest").textContent = `${Math.min(3, paperState.dailyTrades)} / 3`;
  document.getElementById("paperAchievement").textContent = paperState.completedTrades === 0
    ? "🏁 最初の仮想取引を完了して実績を解除"
    : paperState.bestStreak >= 3 ? `🏆 3連勝達成 · 最長 ${paperState.bestStreak} 連勝`
      : `🏅 練習中 · 仮想取引 ${paperState.completedTrades} 件完了`;
  document.getElementById("paperTotalPnl").textContent =
    `${paperState.totalPnl >= 0 ? "+" : ""}${paperState.totalPnl.toFixed(2)} USDC`;
  document.getElementById("paperTotalPnl").className = paperState.totalPnl >= 0 ? "positive" : "negative";
  document.getElementById("paperWinRate").textContent = paperState.completedTrades
    ? `${(paperState.winningTrades / paperState.completedTrades * 100).toFixed(1)}%` : "--";
  document.getElementById("paperTradeCount").textContent = String(paperState.completedTrades);
  document.getElementById("paperBestStreak").textContent = String(paperState.bestStreak);

  const list = document.getElementById("paperTradeHistory");
  list.textContent = "";
  if (!paperState.trades.length) {
    const empty = document.createElement("li");
    empty.className = "trade-empty";
    empty.textContent = "仮想取引はまだありません";
    list.appendChild(empty);
    return;
  }
  paperState.trades.slice(0, 5).forEach(trade => {
    const item = document.createElement("li");
    const details = document.createElement("span");
    const pnl = document.createElement("strong");
    const direction = trade.side === "long" ? "買い" : "売り";
    details.textContent = `${trade.coin} · ${direction} · ${new Date(trade.time).toLocaleDateString("ja-JP", { month: "2-digit", day: "2-digit" })}`;
    pnl.textContent = `${Number(trade.pnl) >= 0 ? "+" : ""}${Number(trade.pnl).toFixed(2)}`;
    pnl.className = Number(trade.pnl) >= 0 ? "positive" : "negative";
    item.append(details, pnl);
    list.appendChild(item);
  });
}

function updateStrategyView(signal, statusText) {
  const signalNode = document.getElementById("strategySignal");
  const marketReady = Boolean(profile.hyperliquid);
  const label = !marketReady ? "Hyperliquid銘柄を選択してください" :
    signal.side === "long" ? "買いシグナル" : signal.side === "short" ? "売りシグナル" : signal.reason;
  signalNode.textContent = label;
  signalNode.className = marketReady && signal.side === "long" ? "positive" :
    marketReady && signal.side === "short" ? "negative" : "";
  document.getElementById("paperEquity").textContent = `${paperState.equity.toFixed(2)} USDC`;
  document.getElementById("paperPosition").textContent = paperState.position
    ? `${paperState.position.side === "long" ? "買い" : "売り"} ${paperState.position.coin} · ${paperState.position.quantity.toFixed(5)}`
    : "なし";
  const dailyPnl = paperState.equity - paperState.dailyStartEquity;
  const pnlNode = document.getElementById("paperDailyPnl");
  pnlNode.textContent = `${dailyPnl >= 0 ? "+" : ""}${dailyPnl.toFixed(2)} USDC`;
  pnlNode.className = dailyPnl >= 0 ? "positive" : "negative";
  const button = document.getElementById("strategyToggle");
  button.disabled = !marketReady && !paperState.enabled;
  button.textContent = paperState.enabled ? "ペーパー自動売買を停止" : "ペーパー自動売買を開始";
  button.classList.toggle("running", paperState.enabled);
  document.getElementById("strategyStatus").textContent =
    statusText || (!marketReady ? "デモ価格のため停止 · ペーパー専用 · 実注文は行いません" :
      paperState.enabled ? "稼働中 · ページを開いている間のみ監視 · 仮想約定のみ" : "停止中 · 実注文は行いません");
  updateModelView();
  updateGameView();
}

function closePaperPosition(price, reason) {
  const position = paperState.position;
  if (!position) return;
  const direction = position.side === "long" ? 1 : -1;
  const grossPnl = (price - position.entry) * position.quantity * direction;
  const fees = (position.entry + price) * position.quantity * 0.0004;
  const pnl = grossPnl - fees;
  paperState.equity += pnl;
  paperState.totalPnl += pnl;
  paperState.completedTrades += 1;
  paperState.winningTrades += pnl > 0 ? 1 : 0;
  paperState.currentStreak = pnl > 0 ? paperState.currentStreak + 1 : 0;
  paperState.bestStreak = Math.max(paperState.bestStreak, paperState.currentStreak);
  paperState.xp += 10;
  paperState.dailyTrades += 1;
  paperState.trades.unshift({
    coin: position.coin,
    side: position.side,
    entry: position.entry,
    exit: price,
    pnl,
    reason,
    time: new Date().toISOString()
  });
  paperState.trades = paperState.trades.slice(0, 50);
  paperState.position = null;
}

function runPaperStrategy(signal, candle) {
  const today = new Date().toISOString().slice(0, 10);
  if (paperState.day !== today) {
    paperState.day = today;
    paperState.dailyStartEquity = paperState.equity;
    paperState.dailyTrades = 0;
  }

  const currentPosition = paperState.position;
  const currentCoin = profile.coin || profile.name;
  if (currentPosition && currentPosition.coin !== currentCoin) {
    persistPaperState();
    return `${currentPosition.coin}の仮想ポジション保有中 · 同銘柄チャートで管理`;
  }
  if (currentPosition) {
    const stopHit = currentPosition.side === "long"
      ? candle.low <= currentPosition.stop
      : candle.high >= currentPosition.stop;
    if (stopHit) {
      closePaperPosition(currentPosition.stop, "Supertrend stop");
    } else if (signal.side !== currentPosition.side) {
      closePaperPosition(candle.close, "signal changed");
    } else if (signal.stop && (
      (currentPosition.side === "long" && signal.stop > currentPosition.stop) ||
      (currentPosition.side === "short" && signal.stop < currentPosition.stop)
    )) {
      currentPosition.stop = signal.stop;
    }
  }

  const dailyLossLimit = paperState.dailyStartEquity * 0.01;
  if (paperState.dailyStartEquity - paperState.equity >= dailyLossLimit) {
    paperState.enabled = false;
    persistPaperState();
    return "日次損失上限1%に到達 · 自動売買停止";
  }

  if (paperState.enabled && !paperState.position && signal.side !== "flat") {
    const entry = candle.close;
    const fallbackDistance = Math.max(candle.high - candle.low, entry * 0.002);
    const validStop = Number.isFinite(signal.stop) && signal.stop > 0 &&
      (signal.side === "long" ? signal.stop < entry : signal.stop > entry);
    const stop = validStop ? signal.stop :
      entry + (signal.side === "long" ? -fallbackDistance : fallbackDistance);
    const stopDistance = Math.abs(entry - stop);
    const riskBudget = paperState.equity * 0.005;
    const riskQuantity = riskBudget / Math.max(stopDistance, entry * 0.0001);
    const notionalQuantity = paperState.equity / entry;
    const quantity = Math.min(riskQuantity, notionalQuantity);
    if (quantity > 0 && Number.isFinite(quantity)) {
      paperState.position = {
        coin: currentCoin,
        side: signal.side,
        entry,
        stop,
        quantity
      };
    }
  }
  persistPaperState();
  updateStrategyView(signal);
}

function refreshStrategySignal(candle = candles.at(-1), processCandle = false) {
  if (!candle) return;
  const signal = currentStrategySignal(candles);
  let statusText;
  if (processCandle && candle.time.getTime() !== lastProcessedCandleTime) {
    lastProcessedCandleTime = candle.time.getTime();
    if (paperState.enabled && profile.hyperliquid) statusText = runPaperStrategy(signal, candle);
  }
  updateStrategyView(signal, statusText);
}

function formatPrice(value) {
  return profile.base > 10000 ? value.toLocaleString("ja-JP", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) :
    value.toLocaleString("ja-JP", { maximumFractionDigits: 0 });
}

function toHeikinAshi(source) {
  if (!Array.isArray(source) || source.length === 0) return [];
  const result = [];
  source.forEach((candle, i) => {
    const haClose = (candle.open + candle.high + candle.low + candle.close) / 4;
    const haOpen = i === 0
      ? (candle.open + candle.close) / 2
      : (result[i - 1].open + result[i - 1].close) / 2;
    result.push({
      ...candle,
      open: haOpen,
      close: haClose,
      high: Math.max(candle.high, haOpen, haClose),
      low: Math.min(candle.low, haOpen, haClose)
    });
  });
  return result;
}

async function fetchHyperliquidCandles(selectedProfile, interval = "15m", limitHours = 48) {
  const endTime = Date.now();
  const startTime = endTime - limitHours * 60 * 60 * 1000;
  const response = await fetch("https://api.hyperliquid.xyz/info", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      type: "candleSnapshot",
      req: {
        coin: selectedProfile.coin,
        interval,
        startTime,
        endTime
      }
    })
  });

  if (!response.ok) throw new Error(`Hyperliquid API: ${response.status}`);
  const rows = await response.json();
  if (!Array.isArray(rows) || rows.length === 0) {
    throw new Error(`${selectedProfile.coin}のローソク足がありません`);
  }

  return rows.map(row => ({
    time: new Date(row.t),
    open: Number(row.o),
    high: Number(row.h),
    low: Number(row.l),
    close: Number(row.c),
    volume: Number(row.v)
  }));
}

let liveSocket = null;
let liveReconnectTimer = null;

function intervalToSeconds(interval) {
  if (interval === "1d") return 86400;
  if (interval === "1h") return 3600;
  if (interval.endsWith("m")) return Number(interval.slice(0, -1)) * 60;
  return 900;
}

function subscribeHyperliquidCandle(selectedProfile, interval = "15m") {
  if (!selectedProfile?.hyperliquid) return;
  if (liveSocket) {
    liveSocket.close();
    liveSocket = null;
  }

  const socket = new WebSocket("wss://api.hyperliquid.xyz/ws");
  liveSocket = socket;
  socket.addEventListener("open", () => {
    socket.send(JSON.stringify({
      method: "subscribe",
      subscription: { type: "candle", coin: selectedProfile.coin, interval }
    }));
  });
  socket.addEventListener("message", event => {
    let message;
    try { message = JSON.parse(event.data); } catch { return; }
    if (message.channel !== "candle" || !message.data) return;
    const row = Array.isArray(message.data) ? message.data.at(-1) : message.data;
    if (!row || row.s !== selectedProfile.coin) return;
    const incoming = {
      time: new Date(row.t),
      open: Number(row.o),
      high: Number(row.h),
      low: Number(row.l),
      close: Number(row.c),
      volume: Number(row.v)
    };
    const seconds = intervalToSeconds(interval) * 1000;
    const bucket = Math.floor(incoming.time.getTime() / seconds) * seconds;
    const last = candles[candles.length - 1];
    const lastBucket = last ? Math.floor(last.time.getTime() / seconds) * seconds : -1;
    if (last && bucket === lastBucket) {
      candles[candles.length - 1] = incoming;
    } else {
      if (last) refreshStrategySignal(last, true);
      candles.push(incoming);
    }
    document.getElementById("currentPrice").textContent = formatPrice(incoming.close);
    checkPriceAlert(incoming.close);
    refreshStrategySignal(incoming, false);
    draw();
  });
  socket.addEventListener("close", () => {
    if (liveSocket !== socket) return;
    if (!profile?.hyperliquid || !liveReconnectTimer) {
      liveReconnectTimer = setTimeout(() => {
        liveReconnectTimer = null;
        subscribeHyperliquidCandle(profile, activeInterval);
      }, 4000);
    }
  });
  liveSocket.addEventListener("error", () => liveSocket.close());
}

function resizeCanvas() {
  const rect = canvas.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.round(rect.width * dpr);
  canvas.height = Math.round(rect.height * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  if (secondaryCanvas.offsetParent) {
    const secondaryRect = secondaryCanvas.getBoundingClientRect();
    secondaryCanvas.width = Math.round(secondaryRect.width * dpr);
    secondaryCanvas.height = Math.round(secondaryRect.height * dpr);
    secondaryCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  draw();
}

function draw() {
  const rect = canvas.getBoundingClientRect();
  const width = rect.width;
  const height = rect.height;
  const styles = getComputedStyle(document.body);
  const bg = styles.getPropertyValue("--bg").trim();
  const line = styles.getPropertyValue("--line").trim();
  const text = styles.getPropertyValue("--muted").trim();
  const green = styles.getPropertyValue("--green").trim();
  const red = styles.getPropertyValue("--red").trim();
  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, height);

  const rightPad = 68;
  const bottomPad = 24;
  const rsiHeight = showRSI ? 82 : 0;
  const volumeHeight = showVolume ? 70 : 0;
  const plotBottom = height - bottomPad - rsiHeight - volumeHeight;
  const visibleCount = Math.min(viewStart, candles.length);
  viewStart = Math.max(20, visibleCount);
  const sourceVisible = candles.slice(candles.length - viewStart);
  const visible = candleType === "heikin" ? toHeikinAshi(sourceVisible) : sourceVisible;

  const highs = visible.map(c => c.high);
  const lows = visible.map(c => c.low);
  let maxPrice = Math.max(...highs);
  let minPrice = Math.min(...lows);
  const padding = (maxPrice - minPrice) * 0.08;
  maxPrice += padding;
  minPrice -= padding;
  const plotWidth = width - rightPad;
  const plotHeight = plotBottom;
  const step = plotWidth / visible.length;
  const candleWidth = Math.max(2, Math.min(12, step * 0.62));

  ctx.font = "10px Segoe UI";
  ctx.strokeStyle = line;
  ctx.fillStyle = text;
  ctx.lineWidth = 1;
  for (let i = 0; i <= 5; i++) {
    const y = i * plotHeight / 5;
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(plotWidth, y); ctx.stroke();
    const value = maxPrice - (maxPrice - minPrice) * i / 5;
    ctx.fillText(formatPrice(value), plotWidth + 8, y + 3);
  }
  for (let i = 0; i <= 8; i++) {
    const x = i * plotWidth / 8;
    ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, height - bottomPad); ctx.stroke();
  }

  const yForPrice = price => plotHeight - ((price - minPrice) / (maxPrice - minPrice)) * plotHeight;

  if (showVolume) {
    const volumeTop = plotBottom;
    const maxVolume = Math.max(...visible.map(c => c.volume));
    visible.forEach((candle, i) => {
      const x = i * step + step / 2;
      const barHeight = candle.volume / maxVolume * (volumeHeight - 12);
      ctx.fillStyle = candle.close >= candle.open ? "rgba(25,199,160,.38)" : "rgba(243,107,120,.38)";
      ctx.fillRect(x - candleWidth / 2, volumeTop + volumeHeight - barHeight, candleWidth, barHeight);
    });
  }

  visible.forEach((candle, i) => {
    const x = i * step + step / 2;
    const openY = yForPrice(candle.open);
    const closeY = yForPrice(candle.close);
    const highY = yForPrice(candle.high);
    const lowY = yForPrice(candle.low);
    ctx.strokeStyle = candle.close >= candle.open ? green : red;
    ctx.fillStyle = candle.close >= candle.open ? green : red;
    ctx.beginPath();
    ctx.moveTo(x, highY);
    ctx.lineTo(x, lowY);
    ctx.stroke();
    const bodyY = Math.min(openY, closeY);
    const bodyHeight = Math.max(1, Math.abs(closeY - openY));
    ctx.fillRect(x - candleWidth / 2, bodyY, candleWidth, bodyHeight);
  });

  if (showMA) {
    const ma20 = movingAverage(20).slice(candles.length - viewStart);
    const ma50 = movingAverage(50).slice(candles.length - viewStart);
    drawLine(ma20, "#8b7cff", step, yForPrice);
    drawLine(ma50, "#d7a84f", step, yForPrice);
  }

  if (showSupertrend) {
    const supertrend = calculateSupertrend(visible, 10, 3);
    for (let i = 1; i < supertrend.line.length; i++) {
      if (supertrend.line[i] === null || supertrend.line[i - 1] === null) continue;
      const x1 = (i - 1) * step + step / 2;
      const x2 = i * step + step / 2;
      ctx.strokeStyle = supertrend.direction[i] === 1 ? green : red;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x1, yForPrice(supertrend.line[i - 1]));
      ctx.lineTo(x2, yForPrice(supertrend.line[i]));
      ctx.stroke();
    }
    ctx.lineWidth = 1;
  }

  if (showRSI) {
    const rsiTop = height - bottomPad - rsiHeight;
    ctx.strokeStyle = line;
    ctx.beginPath(); ctx.moveTo(0, rsiTop); ctx.lineTo(width, rsiTop); ctx.stroke();
    ctx.fillStyle = text;
    ctx.fillText("RSI 14", 8, rsiTop + 12);
    [30, 70].forEach(level => {
      const y = rsiTop + rsiHeight - level / 100 * rsiHeight;
      ctx.setLineDash([3, 4]); ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(plotWidth, y); ctx.stroke(); ctx.setLineDash([]);
    });
    const rsiValues = rsi().slice(candles.length - viewStart);
    ctx.strokeStyle = "#b888ff";
    ctx.beginPath();
    rsiValues.forEach((value, i) => {
      if (value === null) return;
      const x = i * step + step / 2;
      const y = rsiTop + rsiHeight - value / 100 * rsiHeight;
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    });
    ctx.stroke();
  }

  ctx.fillStyle = text;
  visible.forEach((candle, i) => {
    if (i % Math.max(1, Math.floor(visible.length / 7)) !== 0) return;
    const x = i * step + step / 2;
    const time = candle.time;
    ctx.fillText(time.toLocaleTimeString("ja-JP", { hour: "2-digit", minute: "2-digit" }), x - 18, height - 7);
  });

  drawings.forEach(drawing => {
    ctx.strokeStyle = "#9b8cff";
    ctx.setLineDash([5, 4]);
    ctx.beginPath();
    ctx.moveTo(drawing.x1, drawing.y1);
    ctx.lineTo(drawing.x2, drawing.y2);
    ctx.stroke();
    ctx.setLineDash([]);
  });

  if (crosshair) {
    ctx.strokeStyle = "rgba(160,168,184,.45)";
    ctx.setLineDash([3, 3]);
    ctx.beginPath(); ctx.moveTo(crosshair.x, 0); ctx.lineTo(crosshair.x, plotBottom); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, crosshair.y); ctx.lineTo(plotWidth, crosshair.y); ctx.stroke();
    ctx.setLineDash([]);
  }

  drawSecondaryChart();
  updateLegend(visible);
}

function drawSecondaryChart() {
  if (!secondaryCandles.length || secondaryCanvas.offsetParent === null) return;
  const rect = secondaryCanvas.getBoundingClientRect();
  const width = rect.width;
  const height = rect.height;
  const visible = candleType === "heikin"
    ? toHeikinAshi(secondaryCandles.slice(-110))
    : secondaryCandles.slice(-110);
  secondaryCtx.clearRect(0, 0, width, height);
  secondaryCtx.fillStyle = getComputedStyle(document.body).getPropertyValue("--bg").trim();
  secondaryCtx.fillRect(0, 0, width, height);
  if (!visible.length) return;

  const rightPad = 56;
  const bottomPad = 22;
  const rsiHeight = showRSI ? 58 : 0;
  const volumeHeight = showVolume ? 48 : 0;
  const plotBottom = height - bottomPad - rsiHeight - volumeHeight;
  const plotWidth = width - rightPad;
  const plotHeight = plotBottom;
  let maxPrice = Math.max(...visible.map(candle => candle.high));
  let minPrice = Math.min(...visible.map(candle => candle.low));
  const padding = (maxPrice - minPrice) * 0.08;
  maxPrice += padding;
  minPrice -= padding;
  const step = plotWidth / visible.length;
  const candleWidth = Math.max(2, Math.min(9, step * 0.62));
  const green = getComputedStyle(document.body).getPropertyValue("--green").trim();
  const red = getComputedStyle(document.body).getPropertyValue("--red").trim();
  const line = getComputedStyle(document.body).getPropertyValue("--line").trim();
  const muted = getComputedStyle(document.body).getPropertyValue("--muted").trim();

  secondaryCtx.strokeStyle = line;
  for (let i = 0; i <= 4; i++) {
    const y = i * plotHeight / 4;
    secondaryCtx.beginPath();
    secondaryCtx.moveTo(0, y);
    secondaryCtx.lineTo(plotWidth, y);
    secondaryCtx.stroke();
  }

  visible.forEach((candle, i) => {
    const x = i * step + step / 2;
    const yForPrice = price => plotHeight - (price - minPrice) / (maxPrice - minPrice) * plotHeight;
    const openY = yForPrice(candle.open);
    const closeY = yForPrice(candle.close);
    const highY = yForPrice(candle.high);
    const lowY = yForPrice(candle.low);
    const color = candle.close >= candle.open ? green : red;
    secondaryCtx.strokeStyle = color;
    secondaryCtx.fillStyle = color;
    secondaryCtx.beginPath();
    secondaryCtx.moveTo(x, highY);
    secondaryCtx.lineTo(x, lowY);
    secondaryCtx.stroke();
    secondaryCtx.fillRect(x - candleWidth / 2, Math.min(openY, closeY), candleWidth, Math.max(1, Math.abs(closeY - openY)));
  });

  if (showVolume) {
    const maxVolume = Math.max(...visible.map(candle => candle.volume));
    visible.forEach((candle, i) => {
      const x = i * step + step / 2;
      const barHeight = candle.volume / maxVolume * (volumeHeight - 8);
      secondaryCtx.fillStyle = candle.close >= candle.open ? "rgba(25,199,160,.35)" : "rgba(243,107,120,.35)";
      secondaryCtx.fillRect(x - candleWidth / 2, height - bottomPad - rsiHeight - barHeight, candleWidth, barHeight);
    });
  }

  const ma = (period) => {
    const values = new Array(visible.length).fill(null);
    for (let i = period - 1; i < visible.length; i++) {
      let sum = 0;
      for (let j = i - period + 1; j <= i; j++) sum += visible[j].close;
      values[i] = sum / period;
    }
    return values;
  };
  const drawSecondaryLine = (values, color) => {
    secondaryCtx.strokeStyle = color;
    secondaryCtx.lineWidth = 1.5;
    secondaryCtx.beginPath();
    values.forEach((value, i) => {
      if (value === null) return;
      const x = i * step + step / 2;
      const y = plotHeight - (value - minPrice) / (maxPrice - minPrice) * plotHeight;
      if (i === 0) secondaryCtx.moveTo(x, y); else secondaryCtx.lineTo(x, y);
    });
    secondaryCtx.stroke();
  };

  if (showMA) {
    drawSecondaryLine(ma(20), "#8b7cff");
    drawSecondaryLine(ma(50), "#d7a84f");
  }

  if (showSupertrend) {
    const supertrend = calculateSupertrend(visible, 10, 3);
    secondaryCtx.lineWidth = 2;
    for (let i = 1; i < supertrend.line.length; i++) {
      if (supertrend.line[i] === null || supertrend.line[i - 1] === null) continue;
      const y1 = plotHeight - (supertrend.line[i - 1] - minPrice) / (maxPrice - minPrice) * plotHeight;
      const y2 = plotHeight - (supertrend.line[i] - minPrice) / (maxPrice - minPrice) * plotHeight;
      const x1 = (i - 1) * step + step / 2;
      const x2 = i * step + step / 2;
      secondaryCtx.strokeStyle = supertrend.direction[i] === 1 ? green : red;
      secondaryCtx.beginPath();
      secondaryCtx.moveTo(x1, y1);
      secondaryCtx.lineTo(x2, y2);
      secondaryCtx.stroke();
    }
    secondaryCtx.lineWidth = 1;
  }

  if (showRSI) {
    const rsiTop = height - bottomPad - rsiHeight;
    secondaryCtx.strokeStyle = line;
    secondaryCtx.beginPath();
    secondaryCtx.moveTo(0, rsiTop);
    secondaryCtx.lineTo(plotWidth, rsiTop);
    secondaryCtx.stroke();
  }

  secondaryDrawings.forEach(drawing => {
    secondaryCtx.strokeStyle = "#9b8cff";
    secondaryCtx.setLineDash([5, 4]);
    secondaryCtx.beginPath();
    secondaryCtx.moveTo(drawing.x1, drawing.y1);
    secondaryCtx.lineTo(drawing.x2, drawing.y2);
    secondaryCtx.stroke();
    secondaryCtx.setLineDash([]);
  });

  if (secondaryCrosshair) {
    secondaryCtx.strokeStyle = "rgba(160,168,184,.45)";
    secondaryCtx.setLineDash([3, 3]);
    secondaryCtx.beginPath();
    secondaryCtx.moveTo(secondaryCrosshair.x, 0);
    secondaryCtx.lineTo(secondaryCrosshair.x, plotBottom);
    secondaryCtx.stroke();
    secondaryCtx.setLineDash([]);
  }

  secondaryCtx.fillStyle = muted;
  secondaryCtx.font = "10px Segoe UI";
  for (let i = 0; i <= 4; i++) {
    const y = i * plotHeight / 4;
    const value = maxPrice - (maxPrice - minPrice) * i / 4;
    secondaryCtx.fillText(formatPrice(value), plotWidth + 6, y + 3);
  }
}

function drawLine(values, color, step, yForPrice) {
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  values.forEach((value, i) => {
    if (value === null) return;
    const x = i * step + step / 2;
    const y = yForPrice(value);
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  });
  ctx.stroke();
  ctx.lineWidth = 1;
}

function updateLegend(visible) {
  if (!visible.length) return;
  const last = visible[visible.length - 1];
  const change = last.close - visible[0].open;
  const pct = change / visible[0].open * 100;
  legend.innerHTML = `<b>${profile.name} · 15分</b> O ${formatPrice(last.open)} &nbsp; H ${formatPrice(last.high)} &nbsp; L ${formatPrice(last.low)} &nbsp; C ${formatPrice(last.close)} &nbsp; <span class="${pct >= 0 ? "positive" : "negative"}">${pct >= 0 ? "+" : ""}${pct.toFixed(2)}%</span>`;
}

canvas.addEventListener("mousemove", event => {
  const rect = canvas.getBoundingClientRect();
  crosshair = { x: event.clientX - rect.left, y: event.clientY - rect.top };
  const rightPad = 68;
  const plotWidth = rect.width - rightPad;
  const visible = candles.slice(candles.length - viewStart);
  const step = plotWidth / visible.length;
  const index = Math.max(0, Math.min(visible.length - 1, Math.floor(crosshair.x / step)));
  const candle = visible[index];
  if (candle) {
    tooltip.style.display = "block";
    tooltip.style.left = `${Math.min(rect.width - 180, crosshair.x + 10)}px`;
    tooltip.style.top = `${Math.max(8, crosshair.y - 48)}px`;
    tooltip.textContent = `${candle.time.toLocaleTimeString("ja-JP", { hour: "2-digit", minute: "2-digit" })}  O ${formatPrice(candle.open)}  C ${formatPrice(candle.close)}  V ${(candle.volume / 1000000).toFixed(2)}M`;
  }
  draw();
});

canvas.addEventListener("mouseleave", () => {
  crosshair = null;
  tooltip.style.display = "none";
  draw();
});

canvas.addEventListener("wheel", event => {
  event.preventDefault();
  viewStart = Math.max(20, Math.min(candles.length, viewStart + (event.deltaY > 0 ? 10 : -10)));
  draw();
}, { passive: false });

canvas.addEventListener("click", event => {
  if (!activeDraw) return;
  const rect = canvas.getBoundingClientRect();
  const point = { x: event.clientX - rect.left, y: event.clientY - rect.top };
  if (!canvas.drawStart) {
    canvas.drawStart = point;
  } else {
    drawings.push({ x1: canvas.drawStart.x, y1: canvas.drawStart.y, x2: point.x, y2: point.y });
    canvas.drawStart = null;
    activeDraw = null;
    document.querySelectorAll(".rail-button").forEach(button => button.classList.remove("active"));
  }
  draw();
});

document.querySelectorAll("[data-draw]").forEach(button => {
  button.addEventListener("click", () => {
    activeDraw = button.dataset.draw;
    document.querySelectorAll(".rail-button").forEach(item => item.classList.remove("active"));
    button.classList.add("active");
    showToast("キャンバス上で始点と終点を選択");
  });
});

document.getElementById("zoomIn").addEventListener("click", () => { viewStart = Math.max(20, viewStart - 15); draw(); });
document.getElementById("zoomOut").addEventListener("click", () => { viewStart = Math.min(candles.length, viewStart + 15); draw(); });
document.getElementById("resetView").addEventListener("click", () => { viewStart = 110; draw(); });

document.getElementById("timeframes").addEventListener("click", event => {
  if (!event.target.dataset.timeframe) return;
  document.querySelectorAll("#timeframes button").forEach(button => button.classList.remove("active"));
  event.target.classList.add("active");
  const intervalMap = { "1": "1m", "5": "5m", "15": "15m", "60": "1h", "D": "1d" };
  const interval = intervalMap[event.target.dataset.timeframe];
  if (profile.hyperliquid) loadHyperliquidCandles(profile, interval);
  if (!document.getElementById("secondaryPane").hidden && secondaryProfile) {
    loadSecondarySymbol(secondaryProfile.coin, interval);
  } else if (!profile.hyperliquid) {
    showToast(`${event.target.textContent}を表示`);
  }
});

const dialog = document.getElementById("indicatorDialog");
document.getElementById("indicatorButton").addEventListener("click", () => dialog.showModal());
document.getElementById("maToggle").addEventListener("change", event => { showMA = event.target.checked; draw(); });
document.getElementById("rsiToggle").addEventListener("change", event => { showRSI = event.target.checked; draw(); });
document.getElementById("volumeToggle").addEventListener("change", event => { showVolume = event.target.checked; draw(); });
document.getElementById("supertrendToggle").addEventListener("change", event => { showSupertrend = event.target.checked; draw(); });
document.getElementById("strategyToggle").addEventListener("click", () => {
  if (!profile.hyperliquid) return;
  paperState.enabled = !paperState.enabled;
  const today = new Date().toISOString().slice(0, 10);
  if (paperState.day !== today) {
    paperState.day = today;
    paperState.dailyStartEquity = paperState.equity;
    paperState.dailyTrades = 0;
  }
  if (!paperState.dailyStartEquity) paperState.dailyStartEquity = paperState.equity;
  persistPaperState();
  updateStrategyView(currentStrategySignal());
  showToast(paperState.enabled ? "ペーパー自動売買を開始しました" : "ペーパー自動売買を停止しました");
});

document.getElementById("themeButton").addEventListener("click", () => {
  document.body.classList.toggle("light");
  draw();
});

document.getElementById("shareButton").addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(location.href);
    showToast("共有リンクをコピーしました");
  } catch {
    showToast("現在のURLを共有できます");
  }
});

let activeInterval = "15m";
let chartLoadRequestId = 0;

function symbolInputValue(selectedProfile) {
  if (selectedProfile.dex) return selectedProfile.coin;
  if (selectedProfile.hyperliquid) return `${selectedProfile.coin}USDC`;
  return selectedProfile.name;
}

async function resolveDexProfile(normalized) {
  const dex = normalized.slice(0, normalized.indexOf(":"));
  const response = await fetch("https://api.hyperliquid.xyz/info", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ type: "meta", dex })
  });
  if (!response.ok) throw new Error(`銘柄一覧を取得できません (${response.status})`);
  const meta = await response.json();
  const asset = (meta.universe || []).find(item =>
    !item.isDelisted && normalizeSymbol(item.name) === normalized
  );
  if (!asset) throw new Error(`${normalized}の銘柄データが見つかりません`);
  return {
    name: asset.name.slice(asset.name.indexOf(":") + 1),
    base: 100,
    volatility: 1,
    coin: asset.name,
    dex,
    hyperliquid: true
  };
}

async function loadHyperliquidCandles(selectedProfile, interval = activeInterval, requestId = ++chartLoadRequestId) {
  const symbolLabel = selectedProfile.dex ? selectedProfile.coin : `${selectedProfile.coin}USDC`;
  showToast(`${symbolLabel} のデータを取得中...`);
  try {
    const limitHours = interval === "1d" ? 24 * 180 : interval === "1h" ? 24 * 30 : 48;
    const loadedCandles = await fetchHyperliquidCandles(selectedProfile, interval, limitHours);
    if (requestId !== chartLoadRequestId) return;

    profile = selectedProfile;
    activeInterval = interval;
    candles = loadedCandles;
    viewStart = Math.min(candles.length, interval === "1d" ? 180 : 110);
    document.getElementById("symbolInput").value = symbolInputValue(selectedProfile);
    document.getElementById("currentPrice").textContent = formatPrice(candles[candles.length - 1].close);
    document.getElementById("symbolCode").textContent = symbolLabel;
    document.getElementById("symbolTitle").textContent = `${selectedProfile.name} · Perp`;
    document.getElementById("openValue").textContent = formatPrice(candles[candles.length - 1].open);
    document.getElementById("highValue").textContent = formatPrice(candles[candles.length - 1].high);
    document.getElementById("lowValue").textContent = formatPrice(candles[candles.length - 1].low);
    draw();
    refreshStrategySignal(candles.at(-1));
    subscribeHyperliquidCandle(selectedProfile, interval);
    loadHyperliquidMarketContext(selectedProfile);
    restorePriceAlert();
    showToast(`${symbolLabel} をHyperliquidから更新しました`);
  } catch (error) {
    if (requestId === chartLoadRequestId) {
      document.getElementById("symbolInput").value = symbolInputValue(profile);
      showToast(error.message);
    }
  }
}

async function setSymbol(code) {
  const requestId = ++chartLoadRequestId;
  const normalized = normalizeSymbol(code);
  if (!normalized) {
    document.getElementById("symbolInput").value = symbolInputValue(profile);
    showToast("銘柄を入力してください");
    return;
  }

  let selected = findSymbolProfile(symbolProfiles, normalized);
  if (!selected && normalized.includes(":")) {
    try {
      const hipProfile = await resolveDexProfile(normalized);
      if (requestId !== chartLoadRequestId) return;
      symbolProfiles[hipProfile.coin] = hipProfile;
      await loadHyperliquidCandles(hipProfile, activeInterval, requestId);
    } catch (error) {
      if (requestId === chartLoadRequestId) {
        document.getElementById("symbolInput").value = symbolInputValue(profile);
        showToast(error.message);
      }
    }
    return;
  }
  if (!selected) {
    const coin = normalized.replace(/(?:USDC|USDT|PERP)$/g, "");
    const alias = normalized.endsWith("USDC") ? normalized : `${coin}USDC`;
    selected = symbolProfiles[alias] || (coin ? {
      name: coin,
      base: 100,
      volatility: 1,
      coin,
      hyperliquid: true
    } : null);
  }
  if (!selected) {
    document.getElementById("symbolInput").value = symbolInputValue(profile);
    showToast("ウォッチリストの銘柄を選択してください");
    return;
  }
  if (selected.hyperliquid) {
    await loadHyperliquidCandles(selected, activeInterval, requestId);
    return;
  }
  profile = selected;
  candles = generateCandles(110, profile);
  viewStart = 110;
  document.getElementById("symbolTitle").textContent = profile.name;
  document.getElementById("symbolCode").textContent = normalized;
  document.getElementById("symbolInput").value = profile.name;
  document.getElementById("currentPrice").textContent = formatPrice(candles[candles.length - 1].close);
  document.getElementById("openValue").textContent = formatPrice(candles[candles.length - 1].open);
  document.getElementById("highValue").textContent = formatPrice(candles[candles.length - 1].high);
  document.getElementById("lowValue").textContent = formatPrice(candles[candles.length - 1].low);
  draw();
  refreshStrategySignal(candles.at(-1));
}

document.getElementById("searchButton").addEventListener("click", () => {
  const value = document.getElementById("symbolInput").value.trim();
  setSymbol(value);
});
document.getElementById("symbolInput").addEventListener("keydown", event => {
  if (event.key === "Enter") document.getElementById("searchButton").click();
});

document.getElementById("aiAnalyze").addEventListener("click", () => {
  const button = document.getElementById("aiAnalyze");
  const originalText = button.textContent;
  button.textContent = "モデルを検証中...";
  button.disabled = true;
  try {
    updateModelView();
    showToast("過去データでモデルを学習・検証しました");
  } catch (error) {
    showToast(`モデル分析に失敗しました: ${error.message}`);
  } finally {
    button.textContent = originalText;
    button.disabled = false;
  }
});

function showToast(message) {
  const toast = document.getElementById("toast");
  toast.textContent = message;
  toast.classList.add("show");
  clearTimeout(showToast.timer);
  showToast.timer = setTimeout(() => toast.classList.remove("show"), 1800);
}

function formatWatchlistPrice(value) {
  const price = Number(value);
  return Number.isFinite(price) ? price.toLocaleString("ja-JP", { maximumFractionDigits: 6 }) : "--";
}

function renderXyzWatchlist(universe, contexts) {
  const list = document.getElementById("xyzWatchlistRows");
  list.textContent = "";
  universe.forEach((asset, index) => {
    if (asset.isDelisted) return;

    const context = contexts[index];
    const mark = Number(context?.markPx);
    const previous = Number(context?.prevDayPx);
    const change = previous > 0 ? (mark - previous) / previous * 100 : NaN;
    const symbol = document.createElement("strong");
    const price = document.createElement("span");
    const changeNode = document.createElement("span");
    symbol.textContent = asset.name;
    price.textContent = formatWatchlistPrice(mark);
    changeNode.textContent = Number.isFinite(change) ? `${change >= 0 ? "+" : ""}${change.toFixed(2)}%` : "--";
    changeNode.className = Number.isFinite(change) ? `watchlist-change ${change >= 0 ? "positive" : "negative"}` : "watchlist-change";
    list.append(symbol, price, changeNode);
  });
}

async function updateWatchlistItem(symbolCode, priceElementId, changeElementId) {
  try {
    const selected = symbolProfiles[symbolCode];
    const liveCandles = await fetchHyperliquidCandles(selected, "15m", 24);
    const latest = liveCandles[liveCandles.length - 1];
    const previous = liveCandles[Math.max(0, liveCandles.length - 96)];
    const change = (latest.close - previous.close) / previous.close * 100;
    document.getElementById(priceElementId).textContent = formatPrice(latest.close);
    const changeElement = document.getElementById(changeElementId);
    changeElement.textContent = `${change >= 0 ? "+" : ""}${change.toFixed(2)}%`;
    changeElement.className = change >= 0 ? "positive" : "negative";
  } catch {
    document.getElementById(priceElementId).textContent = "取得失敗";
  }
}

document.querySelector(".watchlist-grid").addEventListener("click", event => {
  const row = event.target.closest("strong");
  const selected = row && findSymbolProfile(symbolProfiles, normalizeSymbol(row.textContent));
  if (selected?.hyperliquid) {
    setSymbol(row.textContent);
  }
});

async function loadHyperliquidMarketContext(selectedProfile) {
  if (!selectedProfile?.hyperliquid) {
    ["fundingRate", "openInterest", "markPrice", "dayChange"].forEach(id => {
      document.getElementById(id).textContent = "--";
    });
    return;
  }

  try {
    const body = selectedProfile.dex
      ? { type: "metaAndAssetCtxs", dex: selectedProfile.dex }
      : { type: "metaAndAssetCtxs" };
    const response = await fetch("https://api.hyperliquid.xyz/info", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body)
    });
    if (!response.ok) throw new Error("先物市場データを取得できません");
    const [meta, contexts] = await response.json();
    const index = (meta.universe || []).findIndex(asset => asset.name === selectedProfile.coin);
    if (index < 0 || !contexts[index]) throw new Error("銘柄データが見つかりません");

    const context = contexts[index];
    const funding = Number(context.funding) * 100;
    const openInterest = Number(context.openInterest);
    const mark = Number(context.markPx);
    const previous = Number(context.prevDayPx);
    const dayChange = previous ? (mark - previous) / previous * 100 : 0;

    document.getElementById("fundingRate").textContent = `${funding >= 0 ? "+" : ""}${funding.toFixed(4)}%`;
    document.getElementById("fundingRate").className = funding >= 0 ? "positive" : "negative";
    document.getElementById("openInterest").textContent = openInterest >= 1000000
      ? `${(openInterest / 1000000).toFixed(2)}M`
      : openInterest >= 1000 ? `${(openInterest / 1000).toFixed(2)}K` : openInterest.toFixed(2);
    document.getElementById("markPrice").textContent = formatPrice(mark);
    const dayElement = document.getElementById("dayChange");
    dayElement.textContent = `${dayChange >= 0 ? "+" : ""}${dayChange.toFixed(2)}%`;
    dayElement.className = dayChange >= 0 ? "positive" : "negative";
  } catch (error) {
    showToast(error.message);
  }
}

function getPriceAlertKey() {
  return `nova-alert-${profile.coin || profile.name}`;
}

function restorePriceAlert() {
  const saved = localStorage.getItem(getPriceAlertKey());
  const status = document.getElementById("alertStatus");
  if (!saved) {
    status.textContent = "アラート未設定";
    return;
  }
  const alert = JSON.parse(saved);
  document.getElementById("alertCondition").value = alert.condition;
  document.getElementById("alertPrice").value = alert.price;
  status.textContent = `${alert.condition === "above" ? "以上" : "以下"} ${Number(alert.price).toLocaleString("ja-JP")}`;
}

async function requestAlertPermission() {
  if (!("Notification" in window) || Notification.permission === "granted") return;
  if (Notification.permission !== "denied") await Notification.requestPermission();
}

document.getElementById("alertSave").addEventListener("click", async () => {
  const price = Number(document.getElementById("alertPrice").value);
  if (!price || price <= 0) {
    showToast("通知する価格を入力してください");
    return;
  }
  await requestAlertPermission();
  const condition = document.getElementById("alertCondition").value;
  localStorage.setItem(getPriceAlertKey(), JSON.stringify({ condition, price, triggered: false }));
  restorePriceAlert();
  showToast("価格アラートを設定しました");
});

function checkPriceAlert(currentPrice) {
  if (!profile?.coin) return;
  const key = getPriceAlertKey();
  const saved = localStorage.getItem(key);
  if (!saved) return;
  const alert = JSON.parse(saved);
  if (alert.triggered) return;
  const reached = alert.condition === "above" ? currentPrice >= alert.price : currentPrice <= alert.price;
  if (!reached) return;

  alert.triggered = true;
  localStorage.setItem(key, JSON.stringify(alert));
  const message = `${profile.coin}USDC が ${Number(alert.price).toLocaleString("ja-JP")} を${alert.condition === "above" ? "上抜け" : "下抜け"}しました`;
  showToast(message);
  if ("Notification" in window && Notification.permission === "granted") {
    new Notification("NOVA Chart", { body: message });
  }
  document.getElementById("alertStatus").textContent = `発報済み · ${Number(alert.price).toLocaleString("ja-JP")}`;
}

async function loadHyperliquidSymbols() {
  try {
    const response = await fetch("https://api.hyperliquid.xyz/info", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ type: "meta" })
    });
    if (!response.ok) throw new Error("銘柄一覧を取得できません");
    const meta = await response.json();
    const universe = meta.universe || [];
    const datalist = document.getElementById("symbolSuggestions");
    universe.forEach(asset => {
      const coin = asset.name;
      const code = `${coin}USDC`;
      if (!symbolProfiles[code]) {
        symbolProfiles[code] = { name: coin, base: 100, volatility: 1, coin, hyperliquid: true };
      }
      const option = document.createElement("option");
      option.value = code;
      datalist.appendChild(option);
    });

    for (const dex of ["xyz", "para"]) {
      const dexResponse = await fetch("https://api.hyperliquid.xyz/info", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(dex === "xyz"
          ? { type: "metaAndAssetCtxs", dex }
          : { type: "meta", dex })
      });
      if (!dexResponse.ok) {
        if (dex === "xyz") throw new Error(`XYZ銘柄一覧を取得できません (${dexResponse.status})`);
        continue;
      }
      const dexData = await dexResponse.json();
      const [dexMeta, contexts] = dex === "xyz" ? dexData : [dexData, []];
      const dexUniverse = dexMeta.universe || [];
      dexUniverse.forEach(asset => {
        if (asset.isDelisted) return;
        const coin = asset.name;
        if (!symbolProfiles[coin]) {
          symbolProfiles[coin] = {
            name: coin.replace(`${dex}:`, ""),
            base: 100,
            volatility: 1,
            coin,
            dex,
            hyperliquid: true
          };
        }
        const option = document.createElement("option");
        option.value = coin;
        datalist.appendChild(option);
      });
      if (dex === "xyz") renderXyzWatchlist(dexUniverse, contexts || []);
    }
  } catch (error) {
    showToast(error.message);
  }
}

function movingAverageSeries(period) {
  return candles.map((candle, i) => {
    if (i < period - 1) return null;
    let sum = 0;
    for (let j = i - period + 1; j <= i; j++) sum += candles[j].close;
    return sum / period;
  });
}

function runBacktest() {
  const fastPeriod = Math.max(2, Number(document.getElementById("fastMa").value));
  const slowPeriod = Math.max(fastPeriod + 1, Number(document.getElementById("slowMa").value));
  document.getElementById("slowMa").value = slowPeriod;
  const fast = movingAverageSeries(fastPeriod);
  const slow = movingAverageSeries(slowPeriod);
  let position = 0;
  let entry = 0;
  let equity = 100;
  let peak = equity;
  let maxDrawdown = 0;
  let wins = 0;
  let losses = 0;
  let trades = 0;

  for (let i = slowPeriod; i < candles.length; i++) {
    if (fast[i - 1] === null || slow[i - 1] === null || fast[i] === null || slow[i] === null) continue;
    const crossedUp = fast[i - 1] <= slow[i - 1] && fast[i] > slow[i];
    const crossedDown = fast[i - 1] >= slow[i - 1] && fast[i] < slow[i];
    if (crossedUp && position === 0) {
      position = 1;
      entry = candles[i].close;
      trades++;
    } else if (crossedDown && position === 1) {
      const returnPct = (candles[i].close - entry) / entry;
      if (returnPct >= 0) wins++; else losses++;
      equity *= 1 + returnPct;
      position = 0;
    }
    peak = Math.max(peak, equity);
    maxDrawdown = Math.min(maxDrawdown, (equity - peak) / peak);
  }

  if (position === 1) {
    const returnPct = (candles[candles.length - 1].close - entry) / entry;
    if (returnPct >= 0) wins++; else losses++;
    equity *= 1 + returnPct;
  }

  const totalTrades = wins + losses;
  document.getElementById("backtestReturn").textContent = `${((equity - 100)).toFixed(2)}%`;
  document.getElementById("backtestWinRate").textContent = totalTrades ? `${(wins / totalTrades * 100).toFixed(1)}%` : "--";
  document.getElementById("backtestTrades").textContent = String(trades);
  document.getElementById("backtestDrawdown").textContent = `${(maxDrawdown * 100).toFixed(2)}%`;
  showToast("バックテストを実行しました");
}

const backtestPanel = document.getElementById("backtestPanel");
document.querySelectorAll(".bottom-tabs button").forEach((button, index) => {
  button.addEventListener("click", () => {
    document.querySelectorAll(".bottom-tabs button").forEach(item => item.classList.remove("active"));
    button.classList.add("active");
    if (index === 1) {
      backtestPanel.hidden = false;
      runBacktest();
    } else {
      backtestPanel.hidden = true;
      if (index === 2) document.querySelector(".paper-history").scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
  });
});
document.getElementById("backtestClose").addEventListener("click", () => {
  backtestPanel.hidden = true;
  document.querySelectorAll(".bottom-tabs button")[0].click();
});
document.getElementById("runBacktest").addEventListener("click", runBacktest);

document.getElementById("candleType").addEventListener("change", event => {
  candleType = event.target.value;
  draw();
  showToast(candleType === "heikin" ? "平均足を表示しました" : "通常ローソク足を表示しました");
});

document.getElementById("splitMode").addEventListener("change", event => {
  const chartArea = document.getElementById("chartArea");
  const secondaryPane = document.getElementById("secondaryPane");
  chartArea.classList.remove("split-horizontal", "split-vertical");
  if (event.target.value === "2h") {
    chartArea.classList.add("split-horizontal");
  } else if (event.target.value === "2v") {
    chartArea.classList.add("split-vertical");
  }
  secondaryPane.hidden = event.target.value === "1";
  requestAnimationFrame(() => {
    resizeCanvas();
    if (!secondaryPane.hidden) loadSecondarySymbol(document.getElementById("secondarySymbol").value);
  });
});

async function loadSecondarySymbol(code, interval = activeInterval) {
  const requestId = ++secondaryLoadRequestId;
  const input = document.getElementById("secondarySymbol");
  const normalized = normalizeSymbol(code);
  try {
    let selected = findSymbolProfile(symbolProfiles, normalized);
    if (!selected && normalized.includes(":")) {
      selected = await resolveDexProfile(normalized);
    }
    if (!selected?.hyperliquid) {
      throw new Error("分割チャートにはHyperliquid銘柄を指定してください");
    }

    const loadedCandles = await fetchHyperliquidCandles(selected, interval, 48);
    if (requestId !== secondaryLoadRequestId) return;

    symbolProfiles[selected.coin] = selected;
    secondaryProfile = selected;
    secondaryCandles = loadedCandles;
    input.value = symbolInputValue(selected);
    drawSecondaryChart();
    subscribeSecondaryCandle(selected, interval);
  } catch (error) {
    if (requestId === secondaryLoadRequestId) {
      if (secondaryProfile) input.value = symbolInputValue(secondaryProfile);
      showToast(error.message);
    }
  }
}

function subscribeSecondaryCandle(selected, interval) {
  if (secondarySocket) {
    secondarySocket.close();
    secondarySocket = null;
  }
  const socket = new WebSocket("wss://api.hyperliquid.xyz/ws");
  secondarySocket = socket;
  socket.addEventListener("open", () => {
    socket.send(JSON.stringify({
      method: "subscribe",
      subscription: { type: "candle", coin: selected.coin, interval }
    }));
  });
  socket.addEventListener("message", event => {
    let message;
    try { message = JSON.parse(event.data); } catch { return; }
    if (message.channel !== "candle" || !message.data) return;
    const row = Array.isArray(message.data) ? message.data.at(-1) : message.data;
    if (!row || row.s !== selected.coin) return;
    const incoming = {
      time: new Date(row.t),
      open: Number(row.o),
      high: Number(row.h),
      low: Number(row.l),
      close: Number(row.c),
      volume: Number(row.v)
    };
    const seconds = intervalToSeconds(interval) * 1000;
    const bucket = Math.floor(incoming.time.getTime() / seconds) * seconds;
    const last = secondaryCandles.at(-1);
    if (last && Math.floor(last.time.getTime() / seconds) * seconds === bucket) {
      secondaryCandles[secondaryCandles.length - 1] = incoming;
    } else {
      secondaryCandles.push(incoming);
    }
    drawSecondaryChart();
  });
}

secondaryCanvas.addEventListener("mousemove", event => {
  const rect = secondaryCanvas.getBoundingClientRect();
  secondaryCrosshair = { x: event.clientX - rect.left, y: event.clientY - rect.top };
  drawSecondaryChart();
});

secondaryCanvas.addEventListener("mouseleave", () => {
  secondaryCrosshair = null;
  drawSecondaryChart();
});

secondaryCanvas.addEventListener("click", event => {
  if (!activeDraw) return;
  const rect = secondaryCanvas.getBoundingClientRect();
  const point = { x: event.clientX - rect.left, y: event.clientY - rect.top };
  if (!secondaryCanvas.drawStart) {
    secondaryCanvas.drawStart = point;
  } else {
    secondaryDrawings.push({
      x1: secondaryCanvas.drawStart.x,
      y1: secondaryCanvas.drawStart.y,
      x2: point.x,
      y2: point.y
    });
    secondaryCanvas.drawStart = null;
    activeDraw = null;
    document.querySelectorAll(".rail-button").forEach(button => button.classList.remove("active"));
  }
  drawSecondaryChart();
});

document.getElementById("secondaryLoad").addEventListener("click", () => {
  loadSecondarySymbol(document.getElementById("secondarySymbol").value);
});

window.addEventListener("resize", resizeCanvas);
if ("ResizeObserver" in window) {
  new ResizeObserver(() => {
    requestAnimationFrame(() => {
      resizeCanvas();
      if (!document.getElementById("secondaryPane").hidden) drawSecondaryChart();
    });
  }).observe(document.getElementById("chartArea"));
}
resizeCanvas();
refreshStrategySignal(candles.at(-1));
updateWatchlistItem("BTCUSDC", "btcPrice", "btcChange");
updateWatchlistItem("ZECUSDC", "zecPrice", "zecChange");
updateWatchlistItem("PARA:TOTAL2", "paraTotalPrice", "paraTotalChange");
loadHyperliquidSymbols();
