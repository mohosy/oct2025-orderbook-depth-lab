const depthCanvas = document.getElementById("depthCanvas");
const priceCanvas = document.getElementById("priceCanvas");
const dctx = depthCanvas.getContext("2d");
const pctx = priceCanvas.getContext("2d");

const ui = {
  volatility: document.getElementById("volatility"),
  liquidity: document.getElementById("liquidity"),
  aggression: document.getElementById("aggression"),
  volatilityVal: document.getElementById("volatilityVal"),
  liquidityVal: document.getElementById("liquidityVal"),
  aggressionVal: document.getElementById("aggressionVal"),
  toggleBtn: document.getElementById("toggleBtn"),
  burstBtn: document.getElementById("burstBtn"),
  resetBtn: document.getElementById("resetBtn"),
  metrics: document.getElementById("metrics"),
  tape: document.getElementById("tape")
};

const levels = 60;
const tick = 0.5;

const state = {
  running: true,
  mid: 100,
  bids: new Map(),
  asks: new Map(),
  trades: [],
  priceSeries: [],
  tradeCountWindow: [],
  burstFrames: 0,
  frame: 0
};

function rand(min, max) {
  return min + Math.random() * (max - min);
}

function syncLabels() {
  ui.volatilityVal.textContent = `${ui.volatility.value}%`;
  ui.liquidityVal.textContent = `${ui.liquidity.value}%`;
  ui.aggressionVal.textContent = `${ui.aggression.value}%`;
}

function levelPrice(mid, i, side) {
  return side === "bid"
    ? +(mid - i * tick).toFixed(2)
    : +(mid + i * tick).toFixed(2);
}

function seedBook() {
  state.bids.clear();
  state.asks.clear();

  const liq = Number(ui.liquidity.value) / 100;
  for (let i = 1; i <= levels; i += 1) {
    const base = Math.max(2, (levels - i) * 0.8 * liq + rand(2, 10));
    state.bids.set(levelPrice(state.mid, i, "bid"), +(base + rand(0, 8)).toFixed(2));
    state.asks.set(levelPrice(state.mid, i, "ask"), +(base + rand(0, 8)).toFixed(2));
  }

  state.trades = [];
  state.priceSeries = Array.from({ length: 220 }, () => state.mid);
  state.tradeCountWindow = [];
}

function bestBid() {
  const keys = [...state.bids.keys()];
  return keys.length ? Math.max(...keys) : state.mid - tick;
}

function bestAsk() {
  const keys = [...state.asks.keys()];
  return keys.length ? Math.min(...keys) : state.mid + tick;
}

function addDepth(side, price, qty) {
  const book = side === "bid" ? state.bids : state.asks;
  const curr = book.get(price) || 0;
  book.set(price, +(curr + qty).toFixed(2));
}

function reduceDepth(side, price, qty) {
  const book = side === "bid" ? state.bids : state.asks;
  const curr = book.get(price) || 0;
  const next = curr - qty;
  if (next <= 0.01) book.delete(price);
  else book.set(price, +next.toFixed(2));
}

function randomLimitOrder() {
  const liq = Number(ui.liquidity.value) / 100;
  const side = Math.random() > 0.5 ? "bid" : "ask";
  const offset = 1 + Math.floor(rand(0, levels * (0.6 + (1 - liq) * 0.8)));
  const price = levelPrice(state.mid, offset, side);
  const qty = +(rand(0.5, 5.5) * (0.6 + liq)).toFixed(2);
  addDepth(side, price, qty);
}

function randomCancel() {
  const side = Math.random() > 0.5 ? "bid" : "ask";
  const book = side === "bid" ? state.bids : state.asks;
  const prices = [...book.keys()];
  if (!prices.length) return;
  const price = prices[Math.floor(Math.random() * prices.length)];
  reduceDepth(side, price, rand(0.2, 3));
}

function marketOrder(side, qty) {
  const consumeSide = side === "buy" ? "ask" : "bid";
  const book = consumeSide === "ask" ? state.asks : state.bids;
  const sortFn = consumeSide === "ask"
    ? (a, b) => a - b
    : (a, b) => b - a;
  const prices = [...book.keys()].sort(sortFn);

  let remain = qty;
  for (const price of prices) {
    if (remain <= 0) break;
    const levelQty = book.get(price) || 0;
    const take = Math.min(levelQty, remain);
    reduceDepth(consumeSide, price, take);
    remain -= take;

    state.trades.unshift({
      side,
      price,
      qty: +take.toFixed(2),
      ts: Date.now()
    });
    state.tradeCountWindow.push(Date.now());
  }

  if (state.trades.length > 120) state.trades.length = 120;
}

function recenterBook() {
  const b = bestBid();
  const a = bestAsk();
  state.mid = +(0.5 * (a + b)).toFixed(2);

  const drift = Math.sin(state.frame * 0.016) * 0.05;
  state.mid = +(state.mid + drift).toFixed(2);

  state.priceSeries.push(state.mid);
  if (state.priceSeries.length > 220) state.priceSeries.shift();
}

function stepSimulation() {
  const vol = Number(ui.volatility.value) / 100;
  const aggr = Number(ui.aggression.value) / 100;

  const events = 4 + Math.floor(vol * 8);
  for (let i = 0; i < events; i += 1) {
    const r = Math.random();

    if (r < 0.52) {
      randomLimitOrder();
    } else if (r < 0.75) {
      randomCancel();
    } else {
      const side = Math.random() > 0.5 ? "buy" : "sell";
      const qty = rand(0.5, 4.2) * (0.7 + aggr * 1.2 + (state.burstFrames > 0 ? 0.9 : 0));
      marketOrder(side, qty);
    }
  }

  if (state.burstFrames > 0) {
    for (let i = 0; i < 10; i += 1) {
      randomLimitOrder();
    }
    state.burstFrames -= 1;
  }

  recenterBook();
  state.frame += 1;
}

function cumulativeDepth(side) {
  const book = side === "bid" ? state.bids : state.asks;
  const prices = [...book.keys()].sort(side === "bid" ? (a, b) => b - a : (a, b) => a - b);
  const out = [];
  let total = 0;
  for (const p of prices.slice(0, levels)) {
    total += book.get(p) || 0;
    out.push({ price: p, cum: total });
  }
  return out;
}

function drawDepth() {
  dctx.clearRect(0, 0, depthCanvas.width, depthCanvas.height);

  dctx.fillStyle = "rgba(8, 19, 30, 0.92)";
  dctx.fillRect(0, 0, depthCanvas.width, depthCanvas.height);

  dctx.strokeStyle = "rgba(130, 160, 192, 0.15)";
  dctx.lineWidth = 1;
  for (let x = 0; x <= depthCanvas.width; x += 80) {
    dctx.beginPath();
    dctx.moveTo(x, 0);
    dctx.lineTo(x, depthCanvas.height);
    dctx.stroke();
  }
  for (let y = 0; y <= depthCanvas.height; y += 60) {
    dctx.beginPath();
    dctx.moveTo(0, y);
    dctx.lineTo(depthCanvas.width, y);
    dctx.stroke();
  }

  const bids = cumulativeDepth("bid").reverse();
  const asks = cumulativeDepth("ask");
  const maxDepth = Math.max(
    bids.length ? bids[bids.length - 1].cum : 1,
    asks.length ? asks[asks.length - 1].cum : 1,
    1
  );

  const left = 80;
  const right = depthCanvas.width - 40;
  const bottom = depthCanvas.height - 40;
  const top = 30;
  const mid = state.mid;
  const range = levels * tick;

  function px(price) {
    return left + ((price - (mid - range)) / (2 * range)) * (right - left);
  }

  function py(depth) {
    return bottom - (depth / maxDepth) * (bottom - top);
  }

  dctx.fillStyle = "rgba(94, 229, 140, 0.16)";
  dctx.strokeStyle = "rgba(94, 229, 140, 0.9)";
  dctx.lineWidth = 2;
  dctx.beginPath();
  dctx.moveTo(px(mid), bottom);
  for (const lvl of bids) dctx.lineTo(px(lvl.price), py(lvl.cum));
  dctx.lineTo(px(bids.length ? bids[0].price : mid), bottom);
  dctx.closePath();
  dctx.fill();
  dctx.stroke();

  dctx.fillStyle = "rgba(255, 111, 143, 0.16)";
  dctx.strokeStyle = "rgba(255, 111, 143, 0.9)";
  dctx.beginPath();
  dctx.moveTo(px(mid), bottom);
  for (const lvl of asks) dctx.lineTo(px(lvl.price), py(lvl.cum));
  dctx.lineTo(px(asks.length ? asks[asks.length - 1].price : mid), bottom);
  dctx.closePath();
  dctx.fill();
  dctx.stroke();

  dctx.strokeStyle = "rgba(210, 224, 238, 0.9)";
  dctx.setLineDash([5, 5]);
  dctx.beginPath();
  dctx.moveTo(px(mid), top);
  dctx.lineTo(px(mid), bottom);
  dctx.stroke();
  dctx.setLineDash([]);

  dctx.fillStyle = "#d6e6f5";
  dctx.font = "13px IBM Plex Mono";
  dctx.fillText(`Mid ${mid.toFixed(2)}`, px(mid) + 8, top + 6);
  dctx.fillStyle = "rgba(94, 229, 140, 0.95)";
  dctx.fillText("Bid Depth", left + 8, top + 6);
  dctx.fillStyle = "rgba(255, 111, 143, 0.95)";
  dctx.fillText("Ask Depth", right - 84, top + 6);
}

function drawPrice() {
  pctx.clearRect(0, 0, priceCanvas.width, priceCanvas.height);
  pctx.fillStyle = "rgba(8, 18, 28, 0.95)";
  pctx.fillRect(0, 0, priceCanvas.width, priceCanvas.height);

  const series = state.priceSeries;
  const min = Math.min(...series) - 0.4;
  const max = Math.max(...series) + 0.4;

  const left = 54;
  const right = priceCanvas.width - 24;
  const top = 20;
  const bottom = priceCanvas.height - 26;

  pctx.strokeStyle = "rgba(125, 155, 188, 0.16)";
  for (let y = top; y <= bottom; y += 38) {
    pctx.beginPath();
    pctx.moveTo(left, y);
    pctx.lineTo(right, y);
    pctx.stroke();
  }

  pctx.strokeStyle = "rgba(126, 223, 255, 0.95)";
  pctx.lineWidth = 2;
  pctx.beginPath();
  series.forEach((price, i) => {
    const x = left + (i / (series.length - 1)) * (right - left);
    const y = bottom - ((price - min) / (max - min || 1)) * (bottom - top);
    if (i === 0) pctx.moveTo(x, y);
    else pctx.lineTo(x, y);
  });
  pctx.stroke();

  pctx.fillStyle = "#d8e8f8";
  pctx.font = "12px IBM Plex Mono";
  pctx.fillText(`Range ${min.toFixed(2)} - ${max.toFixed(2)}`, left + 4, top + 2);
}

function renderTape() {
  const rows = state.trades.slice(0, 20).map((t) => {
    const cls = t.side === "buy" ? "buy" : "sell";
    return `<div class="${cls}">${t.side.toUpperCase()} ${t.qty.toFixed(2)} @ ${t.price.toFixed(2)}</div>`;
  });
  ui.tape.innerHTML = rows.join("") || "<div>No trades yet</div>";
}

function updateMetrics() {
  const b = bestBid();
  const a = bestAsk();
  const spread = Math.max(0, a - b);

  const bidDepth = cumulativeDepth("bid");
  const askDepth = cumulativeDepth("ask");
  const topBidDepth = bidDepth.length ? bidDepth[0].cum : 0;
  const topAskDepth = askDepth.length ? askDepth[0].cum : 0;
  const imbalance = (topBidDepth + topAskDepth)
    ? ((topBidDepth - topAskDepth) / (topBidDepth + topAskDepth)) * 100
    : 0;

  const now = Date.now();
  state.tradeCountWindow = state.tradeCountWindow.filter((t) => now - t < 1000);
  const tps = state.tradeCountWindow.length;

  ui.metrics.innerHTML = [
    `Best Bid: <strong>${b.toFixed(2)}</strong>`,
    `Best Ask: <strong>${a.toFixed(2)}</strong>`,
    `Spread: <strong>${spread.toFixed(2)}</strong>`,
    `Order Imbalance: <strong>${imbalance.toFixed(1)}%</strong>`,
    `Trades/sec: <strong>${tps}</strong>`
  ].join("<br />");
}

function loop() {
  if (state.running) stepSimulation();
  drawDepth();
  drawPrice();
  renderTape();
  updateMetrics();
  requestAnimationFrame(loop);
}

for (const key of ["volatility", "liquidity", "aggression"]) {
  ui[key].addEventListener("input", syncLabels);
}

ui.toggleBtn.addEventListener("click", () => {
  state.running = !state.running;
  ui.toggleBtn.textContent = state.running ? "Pause" : "Resume";
});

ui.burstBtn.addEventListener("click", () => {
  state.burstFrames = 140;
});

ui.resetBtn.addEventListener("click", () => {
  state.mid = 100;
  seedBook();
});

syncLabels();
seedBook();
loop();
