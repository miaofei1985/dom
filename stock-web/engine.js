(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.MarketEngine = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  // 纪元对齐北京时间零点（UTC+8），保证全球玩家共用同一交易日与涨跌停刷新点
  var EPOCH = Date.UTC(2026, 0, 1, 0, 0, 0) - 8 * 3600000;
  var SEASON_MS = 14 * 86400000;
  var DAY_MS = 86400000;

  var STOCKS = [
    { code: '600519', name: '黔岭醇酒', sector: '白酒', arch: '白马', V0: 1680, drift: 0.00040, amp: 0.04, per: 336, vol: 0.15 },
    { code: '601318', name: '平准保险', sector: '保险', arch: '白马', V0: 48, drift: 0.00020, amp: 0.05, per: 300, vol: 0.18 },
    { code: '300760', name: '迈康医疗', sector: '医疗器械', arch: '白马', V0: 310, drift: 0.00060, amp: 0.06, per: 260, vol: 0.22 },
    { code: '300750', name: '宁远新能', sector: '动力电池', arch: '成长', V0: 210, drift: 0.00080, amp: 0.10, per: 240, vol: 0.34 },
    { code: '002594', name: '远驰汽车', sector: '新能源车', arch: '成长', V0: 245, drift: 0.00070, amp: 0.11, per: 220, vol: 0.36 },
    { code: '688981', name: '中垣半导', sector: '半导体', arch: '周期', V0: 88, drift: 0.00010, amp: 0.22, per: 168, vol: 0.30 },
    { code: '600111', name: '北陆稀土', sector: '稀土资源', arch: '周期', V0: 26, drift: 0.00000, amp: 0.26, per: 150, vol: 0.34 },
    { code: '002456', name: '星舰物流', sector: '太空运输', arch: '题材', V0: 42, drift: 0.00040, amp: 0.30, per: 120, vol: 0.52 },
    { code: '301234', name: '脑机未来', sector: '脑机接口', arch: '妖股', V0: 32, drift: 0.00000, amp: 0.40, per: 72, vol: 0.58 },
    { code: '688111', name: '量子天元', sector: '量子计算', arch: '泡沫', V0: 56, drift: -0.00220, amp: 0.20, per: 168, vol: 0.55 },
    { code: '300123', name: '永生数字', sector: '数字永生', arch: '泡沫', V0: 15, drift: -0.00260, amp: 0.22, per: 150, vol: 0.56 },
    { code: '688567', name: '聚变动力', sector: '可控核聚变', arch: '烧钱', V0: 18, drift: -0.00120, amp: 0.18, per: 192, vol: 0.50 }
  ];

  function hashStr(s) {
    var h = 2166136261;
    for (var i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  function h32(a, b) {
    var n = (Math.imul(a, 374761393) + Math.imul(b, 668265263)) | 0;
    n = (n ^ (n >>> 13)) | 0;
    n = Math.imul(n, 1274126177) | 0;
    n = (n ^ (n >>> 16)) >>> 0;
    return n / 4294967296;
  }

  function noise1(seed, t) {
    var i = Math.floor(t);
    var f = t - i;
    var a = h32(seed, i) * 2 - 1;
    var b = h32(seed, i + 1) * 2 - 1;
    var u = f * f * (3 - 2 * f);
    return a + (b - a) * u;
  }

  function fbm(seed, t, oct) {
    var v = 0, amp = 1, fr = 1, norm = 0;
    for (var k = 0; k < oct; k++) {
      v += noise1(seed + k * 7919, t * fr) * amp;
      norm += amp;
      amp *= 0.5;
      fr *= 2.07;
    }
    return v / norm;
  }

  function getSeason(now) {
    now = now || Date.now();
    var index = Math.floor((now - EPOCH) / SEASON_MS);
    var start = EPOCH + index * SEASON_MS;
    var end = start + SEASON_MS;
    return {
      index: index,
      start: start,
      end: end,
      day: Math.floor((now - start) / DAY_MS) + 1,
      daysLeft: Math.ceil((end - now) / DAY_MS),
      seed: Math.imul(index + 1, 2654435761) | 0
    };
  }

  function computePrice(def, seed, ts, seasonStart) {
    var h = (ts - seasonStart) / 3600000;
    var codeSeed = (Math.imul(seed, 1000) + hashStr(def.code)) | 0;
    var phase = h32(codeSeed, 7) * Math.PI * 2;
    var cyc = 1 + def.amp * Math.sin(2 * Math.PI * h / def.per + phase);
    var nz = 1 + def.vol * (
      0.22 * fbm(codeSeed, h * 0.9, 4) +
      0.045 * fbm(codeSeed + 131, h * 9, 3) +
      0.012 * fbm(codeSeed + 577, h * 60, 2)
    );
    if (nz < 0.15) nz = 0.15;
    var V = def.V0 * Math.exp(def.drift * h) * cyc * nz;
    var S = 0.050 * fbm(codeSeed + 911, h * 0.9, 3) +
            0.008 * fbm(codeSeed + 313, h * 8, 2) +
            0.025 * Math.sin(2 * Math.PI * h / 11 + phase * 1.7);
    return { V: V, S: S, P: V * (1 + S) };
  }

  function limitOf(code) {
    if (code.indexOf('30') === 0 || code.indexOf('688') === 0) return 0.20;
    return 0.10;
  }

  function tanh(x) {
    if (x > 18) return 1;
    if (x < -18) return -1;
    var e = Math.exp(2 * x);
    return (e - 1) / (e + 1);
  }

  function priceAt(def, seed, ts, seasonStart) {
    var cur = computePrice(def, seed, ts, seasonStart);
    var dayStart = seasonStart + Math.floor((ts - seasonStart) / DAY_MS) * DAY_MS;
    var prev = computePrice(def, seed, dayStart, seasonStart);
    var lim = limitOf(def.code);
    // 软钳制：接近涨跌停时平滑减速而非钉死，K 线不会出现整段死线
    var dev = cur.P / prev.P - 1;
    var p = prev.P * (1 + lim * tanh(dev / lim));
    return { V: cur.V, S: cur.S, P: p, prevClose: prev.P, limit: lim };
  }

  function round2(n) {
    return Math.round(n * 100) / 100;
  }

  function quote(def, season, now) {
    var cur = priceAt(def, season.seed, now, season.start);
    var change = (cur.P / cur.prevClose - 1) * 100;
    var p = round2(cur.P);
    return {
      code: def.code,
      name: def.name,
      sector: def.sector,
      arch: def.arch,
      price: p,
      V: round2(cur.V),
      S: cur.S,
      prevClose: round2(cur.prevClose),
      limitPct: Math.round(cur.limit * 100),
      change: change,
      priceText: p.toFixed(2),
      chgText: (change >= 0 ? '+' : '') + change.toFixed(2) + '%',
      up: change >= 0,
      atLimit: Math.abs(change) >= Math.round(cur.limit * 100) * 0.95
    };
  }

  function quoteAll(season, now) {
    var out = [];
    for (var i = 0; i < STOCKS.length; i++) out.push(quote(STOCKS[i], season, now));
    return out;
  }

  function findStock(code) {
    for (var i = 0; i < STOCKS.length; i++) if (STOCKS[i].code === code) return STOCKS[i];
    return null;
  }

  function series(code, season, now, points, spanMs) {
    var def = findStock(code);
    var fn = priceAt;
    if (!def) { def = findIndex(code); fn = indexPriceAt; }
    if (!def) return [];
    var out = [];
    for (var i = 0; i < points; i++) {
      var ts = now - spanMs + (spanMs * i) / (points - 1);
      var q = fn(def, season.seed, ts, season.start);
      out.push({ p: q.P, v: q.V });
    }
    return out;
  }

  function volumeOf(codeSeed, t0, tfMs, o, c) {
    var r = h32(codeSeed + 31, Math.floor(t0 / tfMs));
    var move = Math.abs(c - o) / o;
    var scale = Math.sqrt(tfMs / 60000);
    return (0.4 + r * 1.2) * (1 + move * 9) * scale * 8;
  }

  function candles(code, season, now, tfMs, count) {
    var def = findStock(code);
    var fn = priceAt;
    if (!def) { def = findIndex(code); fn = indexPriceAt; }
    if (!def) return [];
    var codeSeed = (Math.imul(season.seed, 1000) + hashStr(code)) | 0;
    var lastStart = Math.floor(now / tfMs) * tfMs;
    var out = [];
    var SAMP = 14;
    for (var i = count - 1; i >= 0; i--) {
      var t0 = lastStart - i * tfMs;
      // 进行中的那根只采到当前时刻，已完成的那根采到周期末（留 1ms 避免越界到下一天）
      var t1 = Math.min(t0 + tfMs, now);
      var o = 0, hi = 0, lo = 0, c = 0;
      for (var s = 0; s <= SAMP; s++) {
        var ts = (s === SAMP) ? t1 - 1 : t0 + ((t1 - t0) * s) / SAMP;
        var p = fn(def, season.seed, ts, season.start).P;
        if (s === 0) { o = p; hi = p; lo = p; }
        else {
          if (p > hi) hi = p;
          if (p < lo) lo = p;
        }
        c = p;
      }
      out.push({ t: t0, o: o, h: hi, l: lo, c: c, v: volumeOf(codeSeed, t0, tfMs, o, c) });
    }
    return out;
  }

  function ma(arr, n) {
    var out = [];
    for (var i = 0; i < arr.length; i++) {
      if (i < n - 1) { out.push(null); continue; }
      var sum = 0;
      for (var k = 0; k < n; k++) sum += arr[i - k].c;
      out.push(sum / n);
    }
    return out;
  }

  function calcEquity(cash, positions, quoteMap) {
    var eq = cash;
    for (var i = 0; i < positions.length; i++) {
      var p = positions[i];
      var q = quoteMap[p.code];
      if (!q) continue;
      if (p.dir === 'long') eq += p.qty * q.price;
      else eq += p.margin + (p.avg - q.price) * p.qty;
    }
    return eq;
  }

  // ==================== 美股指数 ====================
  // 指数无涨跌停，价格由 computePrice 直接给出（不做钳制）
  var INDEXES = [
    { code: 'NDX', name: '纳斯达克100', short: '纳指', V0: 21800, drift: 0.00050, amp: 0.05, per: 300, vol: 0.15, sigma: 0.55, step: 200 },
    { code: 'DJI', name: '道琼斯工业', short: '道指', V0: 46200, drift: 0.00022, amp: 0.04, per: 320, vol: 0.11, sigma: 0.40, step: 400 }
  ];
  var YEAR_MS = 365 * 86400000;

  function findIndex(code) {
    for (var i = 0; i < INDEXES.length; i++) if (INDEXES[i].code === code) return INDEXES[i];
    return null;
  }

  function indexPriceAt(def, seed, ts, seasonStart) {
    var cur = computePrice(def, seed, ts, seasonStart);
    var dayStart = seasonStart + Math.floor((ts - seasonStart) / DAY_MS) * DAY_MS;
    var prev = computePrice(def, seed, dayStart, seasonStart);
    return { V: cur.V, S: cur.S, P: cur.P, prevClose: prev.P, limit: 0 };
  }

  function indexQuote(def, season, now) {
    var cur = indexPriceAt(def, season.seed, now, season.start);
    var change = (cur.P / cur.prevClose - 1) * 100;
    var p = round2(cur.P);
    return {
      code: def.code,
      name: def.name,
      short: def.short,
      price: p,
      priceText: p.toFixed(2),
      prevClose: round2(cur.prevClose),
      change: change,
      chgText: (change >= 0 ? '+' : '') + change.toFixed(2) + '%',
      up: change >= 0,
      V: round2(cur.V),
      S: cur.S,
      sigma: def.sigma,
      step: def.step
    };
  }

  function indexQuoteAll(season, now) {
    var out = [];
    for (var i = 0; i < INDEXES.length; i++) out.push(indexQuote(INDEXES[i], season, now));
    return out;
  }

  // ==================== Black-Scholes ====================
  function normCdf(x) {
    var t = 1 / (1 + 0.2316419 * Math.abs(x));
    var d = 0.3989422804014327 * Math.exp(-x * x / 2);
    var p = d * t * (0.319381530 + t * (-0.356563782 + t * (1.781477937 +
      t * (-1.821255978 + t * 1.330274429))));
    return x >= 0 ? 1 - p : p;
  }

  // r = 0（虚拟市场不计无风险利率），T 单位为年
  function bsPrice(S, K, T, sigma, isCall) {
    var intr = isCall ? Math.max(0, S - K) : Math.max(0, K - S);
    if (T <= 0 || sigma <= 0 || S <= 0 || K <= 0) return intr;
    var v = sigma * Math.sqrt(T);
    if (v <= 0) return intr;
    var d1 = (Math.log(S / K) + 0.5 * sigma * sigma * T) / v;
    var d2 = d1 - v;
    if (isCall) return S * normCdf(d1) - K * normCdf(d2);
    return K * normCdf(-d2) - S * normCdf(-d1);
  }

  function optionPrice(code, type, strike, expiry, season, now) {
    var def = findIndex(code);
    if (!def) return 0;
    var spot = indexPriceAt(def, season.seed, now, season.start).P;
    var T = Math.max(0, (expiry - now) / YEAR_MS);
    return round2(bsPrice(spot, strike, T, def.sigma, type === 'C'));
  }

  function settleSpot(code, season, expiry) {
    var def = findIndex(code);
    if (!def) return 0;
    return indexPriceAt(def, season.seed, expiry, season.start).P;
  }

  function intrinsicAt(type, spot, strike) {
    return type === 'C' ? Math.max(0, spot - strike) : Math.max(0, strike - spot);
  }

  // 期权链：以平值为中心，上下各 wings 档
  function optionChain(code, season, now, expiryMs, wings) {
    var def = findIndex(code);
    if (!def) return null;
    var spot = indexPriceAt(def, season.seed, now, season.start).P;
    var expiry = now + expiryMs;
    var T = Math.max(0, (expiry - now) / YEAR_MS);
    var step = def.step;
    var atm = Math.round(spot / step) * step;
    var w = wings || 3;
    var rows = [];
    for (var i = -w; i <= w; i++) {
      var K = atm + i * step;
      if (K <= 0) continue;
      var c = bsPrice(spot, K, T, def.sigma, true);
      var p = bsPrice(spot, K, T, def.sigma, false);
      rows.push({
        strike: K,
        call: round2(c),
        put: round2(p),
        callITM: spot > K,
        putITM: spot < K,
        atm: i === 0
      });
    }
    return {
      code: code,
      name: def.name,
      short: def.short,
      spot: round2(spot),
      expiry: expiry,
      T: T,
      sigma: def.sigma,
      step: step,
      rows: rows
    };
  }

  // 期权持仓市值（买方为权利金市值，卖方为保证金 + 浮盈）
  function calcOptionsValue(options, season, now) {
    var v = 0;
    if (!options) return 0;
    for (var i = 0; i < options.length; i++) {
      var o = options[i];
      var def = findIndex(o.code);
      if (!def) continue;
      var spot = indexPriceAt(def, season.seed, now, season.start).P;
      var T = Math.max(0, (o.expiry - now) / YEAR_MS);
      var cur = bsPrice(spot, o.strike, T, def.sigma, o.type === 'C');
      if (o.dir === 'long') v += cur * o.qty;
      else v += o.margin - cur * o.qty;
    }
    return v;
  }

  function fmtMoney(n) {
    var neg = n < 0;
    var s = Math.abs(Math.round(n)).toString();
    var out = '';
    while (s.length > 3) {
      out = ',' + s.slice(-3) + out;
      s = s.slice(0, -3);
    }
    return (neg ? '-¥' : '¥') + s + out;
  }

  return {
    STOCKS: STOCKS,
    INDEXES: INDEXES,
    YEAR_MS: YEAR_MS,
    getSeason: getSeason,
    quote: quote,
    quoteAll: quoteAll,
    findStock: findStock,
    findIndex: findIndex,
    indexQuote: indexQuote,
    indexQuoteAll: indexQuoteAll,
    indexPriceAt: indexPriceAt,
    bsPrice: bsPrice,
    normCdf: normCdf,
    optionPrice: optionPrice,
    optionChain: optionChain,
    settleSpot: settleSpot,
    intrinsicAt: intrinsicAt,
    calcOptionsValue: calcOptionsValue,
    series: series,
    candles: candles,
    ma: ma,
    volumeOf: volumeOf,
    calcEquity: calcEquity,
    fmtMoney: fmtMoney,
    hashStr: hashStr,
    round2: round2,
    limitOf: limitOf
  };
});
