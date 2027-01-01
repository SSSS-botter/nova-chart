(function (root) {
  const FEATURE_LOOKBACK = 20;
  const MIN_SAMPLES = 40;
  const MAX_SAMPLES = 512;
  const FEATURE_COUNT = 7;

  function featuresAt(candles, index) {
    if (!Array.isArray(candles) || index < FEATURE_LOOKBACK || index >= candles.length) return null;
    const current = candles[index];
    const close = Number(current.close);
    if (!(close > 0)) return null;

    const returns = [];
    let volumeSum = 0;
    for (let i = index - 19; i <= index; i++) {
      const previousClose = Number(candles[i - 1]?.close);
      const nextClose = Number(candles[i]?.close);
      const volume = Number(candles[i]?.volume);
      if (!(previousClose > 0) || !(nextClose > 0) || !Number.isFinite(volume)) return null;
      returns.push(nextClose / previousClose - 1);
      volumeSum += volume;
    }

    const meanReturn = returns.reduce((sum, value) => sum + value, 0) / returns.length;
    const volatility = Math.sqrt(returns.reduce((sum, value) =>
      sum + (value - meanReturn) ** 2, 0) / returns.length);
    const averageVolume = volumeSum / returns.length;
    const previousClose = Number(candles[index - 1].close);
    const closeFiveBarsAgo = Number(candles[index - 5].close);
    const closeTwentyBarsAgo = Number(candles[index - 20].close);
    const open = Number(current.open);
    const high = Number(current.high);
    const low = Number(current.low);
    const values = [
      close / previousClose - 1,
      close / closeFiveBarsAgo - 1,
      close / closeTwentyBarsAgo - 1,
      volatility,
      averageVolume > 0 ? Number(current.volume) / averageVolume - 1 : 0,
      open > 0 ? (close - open) / open : 0,
      (high - low) / close
    ];
    return values.every(Number.isFinite) ? values.map(value => Math.max(-5, Math.min(5, value))) : null;
  }

  function makeSamples(candles) {
    const samples = [];
    for (let i = FEATURE_LOOKBACK; i < candles.length - 1; i++) {
      const values = featuresAt(candles, i);
      const currentClose = Number(candles[i].close);
      const nextClose = Number(candles[i + 1].close);
      if (!values || !(currentClose > 0) || !(nextClose > 0)) continue;
      samples.push({ values, label: nextClose > currentClose ? 1 : 0 });
    }
    return samples;
  }

  function fit(samples) {
    const means = new Array(FEATURE_COUNT).fill(0);
    const scales = new Array(FEATURE_COUNT).fill(0);
    samples.forEach(sample => sample.values.forEach((value, i) => { means[i] += value; }));
    means.forEach((value, i) => { means[i] = value / samples.length; });
    samples.forEach(sample => sample.values.forEach((value, i) => {
      scales[i] += (value - means[i]) ** 2;
    }));
    scales.forEach((value, i) => { scales[i] = Math.sqrt(value / samples.length) || 1; });

    const weights = new Array(FEATURE_COUNT).fill(0);
    let bias = 0;
    const learningRate = 0.12;
    const regularization = 0.015;
    for (let epoch = 0; epoch < 220; epoch++) {
      const gradients = new Array(FEATURE_COUNT).fill(0);
      let biasGradient = 0;
      samples.forEach(sample => {
        let score = bias;
        sample.values.forEach((value, i) => {
          score += weights[i] * ((value - means[i]) / scales[i]);
        });
        const boundedScore = Math.max(-30, Math.min(30, score));
        const error = 1 / (1 + Math.exp(-boundedScore)) - sample.label;
        biasGradient += error;
        sample.values.forEach((value, i) => {
          gradients[i] += error * ((value - means[i]) / scales[i]);
        });
      });
      bias -= learningRate * biasGradient / samples.length;
      weights.forEach((weight, i) => {
        weights[i] -= learningRate * (gradients[i] / samples.length + regularization * weight);
      });
    }
    return { means, scales, weights, bias };
  }

  function probability(model, values) {
    const score = values.reduce((sum, value, i) =>
      sum + model.weights[i] * ((value - model.means[i]) / model.scales[i]), model.bias);
    const boundedScore = Math.max(-30, Math.min(30, score));
    return 1 / (1 + Math.exp(-boundedScore));
  }

  function analyze(candles) {
    const samples = makeSamples(candles).slice(-MAX_SAMPLES);
    if (samples.length < MIN_SAMPLES) {
      return {
        side: "flat",
        reason: "学習データ不足",
        probability: null,
        holdoutAccuracy: null,
        sampleCount: samples.length,
        trainingSamples: 0,
        holdoutSamples: 0
      };
    }

    const splitIndex = Math.floor(samples.length * 0.75);
    const training = samples.slice(0, splitIndex);
    const holdout = samples.slice(splitIndex);
    const evaluationModel = fit(training);
    const correct = holdout.reduce((count, sample) =>
      count + ((probability(evaluationModel, sample.values) >= 0.5 ? 1 : 0) === sample.label ? 1 : 0), 0);
    const evaluationAccuracy = correct / holdout.length;
    const productionModel = fit(samples);
    const latestFeatures = featuresAt(candles, candles.length - 1);
    const latestProbability = latestFeatures ? probability(productionModel, latestFeatures) : null;
    const side = latestProbability === null ? "flat" :
      latestProbability >= 0.55 ? "long" : latestProbability <= 0.45 ? "short" : "flat";
    return {
      side,
      reason: side === "flat" ? "予測が中立域" : "実験用MLモデル",
      probability: latestProbability,
      holdoutAccuracy: evaluationAccuracy,
      sampleCount: samples.length,
      trainingSamples: training.length,
      holdoutSamples: holdout.length
    };
  }

  const api = { analyze, featuresAt };
  root.NovaPaperModel = api;
  if (typeof module === "object" && module.exports) module.exports = api;
})(globalThis);
