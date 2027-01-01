const assert = require("node:assert/strict");
const test = require("node:test");
const { analyze, featuresAt } = require("../ml-paper-model.js");

function makeCandles(count) {
  const candles = [];
  let close = 100;
  for (let i = 0; i < count; i++) {
    const step = i % 12 < 7 ? 0.8 : -0.45;
    const open = close;
    close += step + Math.sin(i * 1.7) * 0.12;
    candles.push({
      open,
      high: Math.max(open, close) + 0.25,
      low: Math.min(open, close) - 0.25,
      close,
      volume: 1000 + (i % 9) * 40
    });
  }
  return candles;
}

test("returns a neutral result until enough labeled candles are available", () => {
  const result = analyze(makeCandles(55));
  assert.equal(result.side, "flat");
  assert.equal(result.holdoutAccuracy, null);
});

test("trains on historical candles and reports a chronological holdout separately", () => {
  const candles = makeCandles(160);
  const result = analyze(candles);

  assert.equal(result.sampleCount, candles.length - 21);
  assert.equal(result.trainingSamples + result.holdoutSamples, result.sampleCount);
  assert.equal(result.holdoutSamples, Math.ceil(result.sampleCount * 0.25));
  assert.ok(result.holdoutAccuracy >= 0 && result.holdoutAccuracy <= 1);
  assert.ok(result.probability >= 0 && result.probability <= 1);
  assert.ok(["long", "short", "flat"].includes(result.side));
});

test("caps the rolling training window for large candle histories", () => {
  const result = analyze(makeCandles(900));
  assert.equal(result.sampleCount, 512);
  assert.equal(result.trainingSamples, 384);
  assert.equal(result.holdoutSamples, 128);
});

test("does not use future candles to calculate a candle's input features", () => {
  const candles = makeCandles(80);
  const before = featuresAt(candles, 60);
  candles[61].close *= 1.4;
  const after = featuresAt(candles, 60);
  assert.deepEqual(after, before);
});
