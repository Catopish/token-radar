/* Classic script: the browser recomputes the board; no imports, network or build. */
(function (root) {
  'use strict';
  const halfUp = (n) => Math.floor(n + 0.5);
  const r4 = (n) => halfUp(n * 1e4) / 1e4;
  const sigmoid = (z) => 1 / (1 + Math.exp(-Math.max(-30, Math.min(30, z))));
  const has = (row, term) => row.terms_applied.includes(term);
  const oddsOn = (row, term) => (row.odds_applied || []).includes(term);
  const median = (a) => { const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
  function quartiles(a) {
    const s = [...a].sort((x, y) => x - y);
    const n = s.length >> 1;
    return { low: median(s.slice(0, n)), high: median(s.slice(s.length - n)) };
  }
  function quantile(a, q) {
    if (a.length === 1) return a[0];
    const s = [...a].sort((x, y) => x - y);
    const at = (s.length - 1) * q, lo = Math.floor(at), hi = Math.ceil(at);
    return s[lo] + (s[hi] - s[lo]) * (at - lo);
  }
  const growthFor = (change, cal, model) =>
    r4(Math.min(model.growth_cap, Math.max(model.growth_floor,
      (change === null ? cal.market_change_7d : change) - cal.market_change_7d)));
  function probability(cal, days, growth, terms, model, profile = {}) {
    const iss = cal.issuance;
    const raw = {
      age: days === null ? iss.age_mean : Math.log1p(Math.max(0, days)),
      growth,
      log_tvl: profile.log_tvl ?? iss.log_tvl_mean,
      category: profile.category === undefined ? iss.category_mean : (iss.category_offsets[profile.category ?? ''] ?? 0),
      chains: profile.chains ?? iss.chains_mean,
      parent: profile.parent ?? iss.parent_mean,
    };
    let z = iss.intercept;
    for (const term of ['age', 'growth', 'log_tvl', 'category', 'chains', 'parent']) {
      if (terms.includes(term)) z += iss[`${term}_coef`] * ((raw[term] - iss[`${term}_mean`]) / (iss[`${term}_sd`] || 1));
    }
    return r4(Math.min(model.odds_cap, Math.max(model.odds_floor, sigmoid(z))));
  }
  function band(row, cal, model) {
    if (!cal.peer_sample || cal.peer_sample.length < 2) return { low: 1, high: 1, p10: 1, p90: 1 };
    const residuals = cal.peer_sample.map((p) => {
      const multiple = has(row, 'size') ? Math.exp(cal.size_curve.intercept + cal.size_curve.slope * Math.log(p.tvl_usd)) / p.tvl_usd : cal.global_multiple;
      const category = cal.categories.find((c) => c.category === p.category);
      const cat = has(row, 'category') && category ? category.factor : 1;
      const growth = has(row, 'growth') ? 1 + growthFor(p.change_7d, cal, model) / 100 * model.growth_weight : 1;
      const days = p.age_days === null ? (cal.typical_age_days === null ? model.seasoning_days : cal.typical_age_days) : p.age_days;
      const seasoning = has(row, 'seasoning')
        ? model.seasoning_floor + (1 - model.seasoning_floor)
          * Math.min(Math.max(days, 0), model.seasoning_days) / model.seasoning_days
        : 1;
      const prior = probability(cal, days, growthFor(p.change_7d, cal, model), row.odds_applied || [], model,
        { log_tvl: Math.log(Math.max(1, p.tvl_usd)), category: p.category, chains: p.chains, parent: p.parent });
      return Math.log(p.mcap_usd / (p.tvl_usd * multiple * cat * growth * seasoning * prior));
    });
    const q = quartiles(residuals);
    return { low: Math.exp(q.low), high: Math.exp(q.high), p10: Math.exp(quantile(residuals, 0.1)), p90: Math.exp(quantile(residuals, 0.9)) };
  }

  function value(row, cal, model) {
    const multiple = has(row, 'size')
      ? r4(Math.exp(cal.size_curve.intercept + cal.size_curve.slope * Math.log(row.tvl_usd)) / row.tvl_usd)
      : cal.global_multiple;
    const growthPct = growthFor(row.change_7d, cal, model);
    const growth = has(row, 'growth') ? r4(1 + growthPct / 100 * model.growth_weight) : 1;
    const days = row.age_days === null ? (cal.typical_age_days === null ? model.seasoning_days : cal.typical_age_days) : row.age_days;
    const seasoning = has(row, 'seasoning')
      ? r4(model.seasoning_floor + (1 - model.seasoning_floor)
        * Math.min(Math.max(days, 0), model.seasoning_days) / model.seasoning_days)
      : 1;
    const category = cal.categories.find((c) => c.category === row.category);
    const categoryFactor = has(row, 'category') && category ? category.factor : 1;
    const valueIfLaunched = halfUp(halfUp(row.tvl_usd * multiple) * growth * seasoning * categoryFactor);
    const issuance = probability(cal, days, growthPct, row.odds_applied || [], model,
      { log_tvl: Math.log(Math.max(1, row.tvl_usd)), category: row.category, chains: row.chains.length, parent: row.model.parent_flag });
    const implied = Math.max(1, halfUp(valueIfLaunched * issuance));
    const b = band(row, cal, model);
    const low = Math.max(1, halfUp(implied * b.low));
    const high = Math.max(low, halfUp(implied * b.high));
    const p10 = Math.max(1, halfUp(implied * b.p10));
    return { multiple, growthPct, growth, seasoning, categoryFactor, issuance, valueIfLaunched, implied, low,
      high, p10: Math.min(p10, low), p90: Math.max(high, halfUp(implied * b.p90)) };
  }

  function recompute(board, cal, model) {
    const before = new Map(board.map((r) => [r.slug, r]));
    const residualBand = board.length ? band(board[0], cal, model) : { low: 1, high: 1, p10: 1, p90: 1 };
    const rows = board.map((original) => {
      const v = value(original, cal, model);
      return { ...original, implied_value_usd: v.implied, value_low_usd: v.low, value_high_usd: v.high,
        value_p10_usd: v.p10, value_p90_usd: v.p90,
        model: { ...original.model, peer_multiple: v.multiple, growth_pct: v.growthPct, growth_multiplier: v.growth,
          seasoning: v.seasoning, category_factor: v.categoryFactor, issuance_odds: v.issuance, value_if_launched_usd: v.valueIfLaunched } };
    }).sort((a, b) => b.implied_value_usd - a.implied_value_usd || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0));
    rows.forEach((r, i) => { r.rank = i + 1; });
    let values = 0, ranks = 0;
    for (const row of rows) {
      const old = before.get(row.slug);
      if (old && row.implied_value_usd === old.implied_value_usd
        && row.value_low_usd === old.value_low_usd && row.value_high_usd === old.value_high_usd
        && row.value_p10_usd === old.value_p10_usd && row.value_p90_usd === old.value_p90_usd) values += 1;
      if (old && row.rank === old.rank) ranks += 1;
    }
    return { rows, values_match: values, ranks_match: ranks, band: residualBand,
      ordered: rows.every((r, i) => r.rank === i + 1 && (i === 0 || rows[i - 1].implied_value_usd >= r.implied_value_usd)) };
  }

  const curve = (tvl, cal) => Math.exp(cal.size_curve.intercept + cal.size_curve.slope * Math.log(tvl));
  root.RadarModel = { recompute, value, curve, roundHalfUp: halfUp };
}(globalThis));
