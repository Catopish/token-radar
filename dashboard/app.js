/* Token Radar — the page reads one data script and nothing else: no framework, no network, no build.
   Four views over the same board: the ranked rows, one protocol's detail with its arithmetic and farm
   plan, the model's own calibration, and the two sets the board keeps apart (tokens that already trade,
   records the rule sets aside). Every view is a hash route, so a screenshot names the state it shows. */

const R = window.RADAR;
const view = document.getElementById('view');

/** SHA-256 over an ASCII string: the page's own board check, with no library and no network. */
function sha256(ascii) {
  const rightRotate = (v, a) => (v >>> a) | (v << (32 - a));
  const hash = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
  const k = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ];
  const bytes = new TextEncoder().encode(ascii);
  const bitLength = bytes.length * 8;
  const padded = new Uint8Array((((bytes.length + 9) >> 6) + 1) << 6);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  new DataView(padded.buffer).setUint32(padded.length - 4, bitLength, false);
  for (let offset = 0; offset < padded.length; offset += 64) {
    const w = new Array(64).fill(0);
    for (let i = 0; i < 16; i += 1) w[i] = new DataView(padded.buffer).getUint32(offset + i * 4, false);
    for (let i = 16; i < 64; i += 1) {
      const s0 = rightRotate(w[i - 15], 7) ^ rightRotate(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rightRotate(w[i - 2], 17) ^ rightRotate(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, hh] = hash;
    for (let i = 0; i < 64; i += 1) {
      const s1 = rightRotate(e, 6) ^ rightRotate(e, 11) ^ rightRotate(e, 25);
      const ch = (e & f) ^ (~e & g);
      const t1 = (hh + s1 + ch + k[i] + w[i]) >>> 0;
      const s0 = rightRotate(a, 2) ^ rightRotate(a, 13) ^ rightRotate(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (s0 + maj) >>> 0;
      hh = g; g = f; f = e; e = (d + t1) >>> 0;
      d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    [a, b, c, d, e, f, g, hh].forEach((v, i) => { hash[i] = (hash[i] + v) >>> 0; });
  }
  return hash.map((v) => v.toString(16).padStart(8, '0')).join('');
}

/** The projection board.json hashes, in rank order: the same five fields on both sides. */
function digestOf(rows) {
  return sha256(JSON.stringify(rows.map((r) => [r.rank, r.slug, r.implied_value_usd, r.value_low_usd, r.value_high_usd])));
}

if (!R) {
  view.textContent = 'data.js is missing: run main.ts to write the board and the page beside it.';
} else {
  const { board, calibration: cal, snapshot: snap, model } = R;
  const maxValue = Math.max(...board.map((r) => r.implied_value_usd));

  // ---- formatting ----------------------------------------------------------------------------------

  const usd = (n) => {
    if (n === null || n === undefined) return '—';
    const a = Math.abs(n);
    if (a >= 1e9) return `$${(n / 1e9).toFixed(2)}B`;
    if (a >= 1e6) return `$${(n / 1e6).toFixed(1)}M`;
    if (a >= 1e3) return `$${(n / 1e3).toFixed(1)}K`;
    return `$${Math.round(n)}`;
  };
  const pct = (n) => (n === null || n === undefined ? '—' : `${n > 0 ? '+' : ''}${n.toFixed(1)}%`);
  const mlt = (n) => `${n < 0.01 ? n.toFixed(4) : n.toFixed(2)}×`;
  const age = (d) => (d === null ? 'unknown' : `${whole(d)}d`);
  const whole = (n) => n.toLocaleString('en-US');
  const dirClass = (n) => (n === null ? 'flat' : n > 0 ? 'up' : n < 0 ? 'down' : 'flat');
  const money2 = (n) => (Math.abs(n) >= 100 ? `$${Math.round(n).toLocaleString('en-US')}` : `$${n.toFixed(2)}`);
  const perHour = (n) => (n < 0 ? `−$${Math.abs(n).toFixed(1)}/h` : `$${n.toFixed(1)}/h`);
  const verdictClass = (v) => (v === 'farm now' ? 'farm' : v === 'marginal' ? 'marginal' : 'skip');

  /** One element, with children: `h('td', {class: 'num'}, usd(x))`. */
  function h(tag, props, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(props ?? {})) {
      if (v === null || v === undefined || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'text') el.textContent = v;
      else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v === true ? '' : String(v));
    }
    for (const kid of kids.flat()) {
      if (kid === null || kid === undefined || kid === false) continue;
      el.append(typeof kid === 'number' ? String(kid) : kid);
    }
    return el;
  }

  // ---- state and routes ----------------------------------------------------------------------------

  const FILTERS = [
    { key: 'all', label: 'All rows', keep: () => true },
    { key: 'watchlist', label: 'Watchlist', keep: (r) => r.on_watchlist },
    { key: 'below-floor', label: 'Below the floor', keep: (r) => r.tvl_usd < snap.floor_usd },
    { key: 'young', label: 'Under a year', keep: (r) => r.age_days !== null && r.age_days < 365 },
    { key: 'twins', label: 'TVL twins', keep: (r) => r.tvl_twins.length > 0 },
    { key: 'farm-now', label: 'Farm now', keep: (r) => r.farm.verdict === 'farm now' },
    { key: 'marginal', label: 'Marginal', keep: (r) => r.farm.verdict === 'marginal' },
    { key: 'skip', label: 'Skip', keep: (r) => r.farm.verdict === 'skip' },
  ];

  const SORTS = [
    { key: 'rank', label: 'Implied value', by: (a, b) => a.rank - b.rank },
    { key: 'tvl', label: 'TVL', by: (a, b) => b.tvl_usd - a.tvl_usd },
    { key: 'change', label: '7-day change', by: (a, b) => (b.change_7d ?? -1e9) - (a.change_7d ?? -1e9) },
    { key: 'age', label: 'Youngest first', by: (a, b) => (a.age_days ?? 1e9) - (b.age_days ?? 1e9) },
    { key: 'name', label: 'Name', by: (a, b) => a.name.localeCompare(b.name) },
    { key: 'net', label: 'Net $/hour', by: (a, b) => b.farm.net_per_hour_usd - a.farm.net_per_hour_usd },
  ];

  const TITLES = {
    all: ['The board', 'Every pre-token protocol the rule keeps, ranked by what its record says a token would be worth.'],
    watchlist: ['The watchlist', 'The protocols the competition names, ranked by implied value like any other row.'],
    'below-floor': ['Below the floor', 'Records under the watchlist floor: the radar found these, the list does not name them.'],
    young: ['Under a year', 'Listed within the last year, where a token, if one comes, comes soonest: seasoning holds their value back.'],
    twins: ['TVL twins', 'Records whose TVL matches another to within a tenth of a per cent: the snapshot may count one position twice.'],
    'farm-now': ['Farm now', 'Rows whose farm arithmetic nets at least $100 an hour of hands-on time, sorted by that rate.'],
    marginal: ['Marginal', 'Rows that pay $10 to $100 an hour of hands-on time: worth it only if you already hold the asset.'],
    skip: ['Skip', 'Rows whose expected drop does not cover gas and the capital tied up, or that net under $10 an hour.'],
  };

  const modes = document.getElementById('modes');
  const parse = () => {
    const raw = location.hash.replace(/^#\/?/, '');
    const [head, ...rest] = raw.split('/');
    if (head === 'detail' && rest[0]) return { name: 'detail', slug: rest[0] };
    if (head === 'filter' && FILTERS.some((f) => f.key === rest[0])) return { name: 'board', filter: rest[0] };
    if (head === 'model' || head === 'live' || head === 'set-aside') return { name: head };
    return { name: 'board', filter: 'all' };
  };

  const NAV = [
    ['board', 'Board', '#/board'],
    ['model', 'The model', '#/model'],
    ['live', 'Already trading', '#/live'],
    ['set-aside', 'Set aside', '#/set-aside'],
  ];

  function renderModes(current) {
    modes.replaceChildren(
      ...NAV.map(([key, label, href]) => h('a', { href, 'aria-current': key === current ? 'page' : null }, label)),
    );
  }

  // ---- the board table -----------------------------------------------------------------------------

  /** The tags a row carries; a view that is all one tag (every row a watchlist row, say) says it once, above. */
  function pills(row, filterKey) {
    const out = [];
    if (row.on_watchlist && filterKey !== 'watchlist') out.push(h('span', { class: 'pill wl' }, 'watchlist'));
    if (row.tvl_twins.length > 0 && filterKey !== 'twins') out.push(h('span', { class: 'pill twin' }, 'twin'));
    if (!row.on_watchlist && row.tvl_usd < snap.floor_usd && filterKey !== 'below-floor') out.push(h('span', { class: 'pill floor' }, 'below floor'));
    return out;
  }

  function rowNode(row, filterKey) {
    const bar = h('div', { class: 'value-bar', title: 'bar length: value against the board\'s top row' }, h('i', { style: `width:${Math.max(1.5, (row.implied_value_usd / maxValue) * 100).toFixed(1)}%` }));
    return h(
      'tr',
      { class: row.rank <= 3 ? 'top' : null, onclick: () => (location.hash = `#/detail/${row.slug}`), tabindex: 0,
        'data-rank': row.rank, 'data-slug': row.slug, 'data-implied': row.implied_value_usd,
        'data-low': row.value_low_usd, 'data-high': row.value_high_usd,
        onkeydown: (e) => { if (e.key === 'Enter') location.hash = `#/detail/${row.slug}`; } },
      h('td', { class: 'rank num' },
        h('span', { class: 'rank-point' }, row.rank),
        h('small', { class: 'rank-range', title: `5th–95th percentile over ${R.rank_bootstrap.refits} fixed-seed peer refits` }, `${row.rank_low}–${row.rank_high}`)),
      h('td', {},
        h('div', { class: 'proto-name' }, row.name, ...pills(row, filterKey)),
        h('div', { class: 'proto-meta' }, row.category ?? 'unfiled', ' · ', h('span', { class: 'chain' }, row.chains.slice(0, 2).join(', ') || 'no chain'))),
      h('td', { class: 'num tvl' }, usd(row.tvl_usd)),
      h('td', { class: `num ${dirClass(row.change_7d)}` }, pct(row.change_7d)),
      h('td', { class: 'num' }, age(row.age_days)),
      h('td', { class: 'farm-cell' },
        h('span', { class: `verdict ${verdictClass(row.farm.verdict)}` }, row.farm.verdict),
        h('span', { class: 'rate' }, perHour(row.farm.net_per_hour_usd))),
      h('td', { class: 'value' }, h('div', { class: 'value-line' }, h('span', { class: 'value-num' }, usd(row.implied_value_usd))), h('div', { class: 'value-odds' }, `${Math.round(row.model.issuance_odds * 100)}% launch odds`), bar),
    );
  }

  function boardView(key) {
    const filter = FILTERS.find((f) => f.key === key) ?? FILTERS[0];
    const [title, sub] = TITLES[filter.key];
    const matching = board.filter(filter.keep);
    const state = { sort: filter.key === 'farm-now' ? 'net' : 'rank', query: '' };

    const tbody = h('tbody', {});
    const count = h('span', { class: 'count' }, `${whole(matching.length)} rows`);

    function update() {
      const q = state.query.trim().toLowerCase();
      const rows = matching
        .filter((r) => q === '' || r.name.toLowerCase().includes(q) || (r.category ?? '').toLowerCase().includes(q) || r.chains.some((c) => c.toLowerCase().includes(q)))
        .sort(SORTS.find((s) => s.key === state.sort).by);
      tbody.replaceChildren(...(rows.length > 0 ? rows.map((r) => rowNode(r, filter.key)) : [h('tr', {}, h('td', { class: 'empty', colspan: 7 }, 'No protocol in this view matches that.'))]));
      count.textContent = `${whole(rows.length)}${rows.length === matching.length ? '' : ` of ${whole(matching.length)}`} rows`;
      checkBoard(table, rows.length);
    }

    const chips = h('div', { class: 'chips' }, ...FILTERS.map((f) => {
      const n = board.filter(f.keep).length;
      return h('button', {
        class: 'chip', type: 'button', 'aria-pressed': f.key === filter.key ? 'true' : 'false',
        onclick: () => (location.hash = f.key === 'all' ? '#/board' : `#/filter/${f.key}`),
      }, f.label, h('b', {}, whole(n)));
    }));

    const search = h('input', { class: 'search', type: 'search', placeholder: 'Name, category or chain', 'aria-label': 'Search the board',
      oninput: (e) => { state.query = e.target.value; update(); } });
    const sort = h('select', { class: 'sort', 'aria-label': 'Sort by', onchange: (e) => { state.sort = e.target.value; update(); } },
      ...SORTS.map((s) => h('option', { value: s.key }, s.label)));

    const table = h('table', { class: 'rows' },
      h('thead', {}, h('tr', {},
        h('th', {}, 'Rank', h('span', { class: 'th-sub' }, `Rank range · ${R.rank_bootstrap.refits} refits`)), h('th', {}, 'Protocol'), h('th', { class: 'num' }, 'TVL'),
        h('th', { class: 'num' }, '7 days'), h('th', { class: 'num' }, 'Listed'),
        h('th', {}, 'Farm'), h('th', { class: 'num' }, 'Implied value'))),
      tbody);

    const accounting = accountingBar();
    update();

    return h('div', { class: 'board-view' },
      h('div', { class: 'view-head' }, h('h1', {}, title), count),
      h('p', { class: 'view-sub' }, sub),
      h('div', { class: 'controls' }, chips, h('div', { class: 'spacer' }), search, sort),
      strip(),
      accounting,
      h('div', { class: 'board', style: 'margin-top:6px' }, table));
  }

  /** The board-file check: both hashes are computed here, over data.js and over the rendered rows. */
  let boardCheckNode = null;
  function checkBoard(table, shown) {
    if (boardCheckNode === null) return;
    const expected = R.board_check.sha256;
    const payload = digestOf(R.board);
    const renderedRows = [...table.tBodies[0].rows]
      .filter((tr) => tr.dataset.rank !== undefined)
      .map((tr) => ({
        rank: Number(tr.dataset.rank), slug: tr.dataset.slug,
        implied_value_usd: Number(tr.dataset.implied),
        value_low_usd: Number(tr.dataset.low), value_high_usd: Number(tr.dataset.high),
      }))
      .sort((a, b) => a.rank - b.rank);
    const wholeTable = renderedRows.length === R.board.length;
    const rendered = digestOf(renderedRows);
    const ok = payload === expected && (!wholeTable || rendered === expected);
    boardCheckNode.className = `board-check ${ok ? 'ok' : 'bad'}`;
    boardCheckNode.textContent = wholeTable
      ? `this table matches board.json · ${whole(R.board.length)} rows · sha256 ${expected.slice(0, 16)}…`
      : `board.json matches · ${whole(R.board.length)} rows · ${whole(shown)} shown · sha256 ${expected.slice(0, 16)}…`;
  }

  /** 758 = ranked + token-bearing + set aside, with the reason each set-aside, and the file check beside it. */
  function accountingBar() {
    const a = R.accounting;
    boardCheckNode = h('div', { class: 'board-check' }, 'checking board.json…');
    return h('div', { class: 'accounting' },
      h('div', { class: 'sum' },
        h('b', {}, whole(a.total)), ' records = ', h('b', {}, whole(a.ranked)), ' ranked + ',
        h('b', {}, whole(a.live_token)), ' token-bearing + ', h('b', {}, whole(a.set_aside)), ' set aside'),
      h('div', { class: 'why' },
        `${whole(a.reasons.exchange)} exchange · ${whole(a.reasons.derived)} derived · ${whole(a.reasons.versioned)} versioned · ${whole(a.reasons.wrapped)} wrapped; ` +
        `${whole(a.exchange_live)} CEX records trade but cannot be peers`),
      boardCheckNode);
  }

  /** The evidence above the board: the model's held-out quality and the rank intervals beside the rows. */
  function strip() {
    const v = R.validation;
    const cards = [
      ['Held-out miss', `×${v.miss_factor.toFixed(1)}`, `${whole(v.peers)} priced peers · leave-one-out`, '#/model'],
      ['Odds AUC', v.odds.auc === null ? '—' : v.odds.auc.toFixed(3), `${whole(v.odds.records)} records · ${v.odds.folds}-fold held out`, '#/model'],
      ['Log loss / Brier', `${v.odds.final_logloss.toFixed(3)} / ${v.odds.brier.toFixed(3)}`, 'the same held-out odds scores', '#/model'],
      ['Rank interval', '5th–95th', `${R.rank_bootstrap.refits} fixed-seed peer refits`, '#/model'],
    ];
    return h('div', { class: 'strip evidence-strip' }, ...cards.map(([k, val, sub, href]) =>
      h('a', { href }, h('div', { class: 'k' }, k), h('div', { class: 'v' }, val), h('div', { class: 's' }, sub))));
  }

  // ---- one protocol ----------------------------------------------------------------------------------

  /** A farm step written "action Cost: x. Time: y." as three parts, or the whole line if it does not fit. */
  function parts(step) {
    const m = /^(.*?)\sCost:\s(.*?)\.\sTime:\s(.*?)\.$/s.exec(step);
    return m === null ? { text: step, cost: '', time: '' } : { text: m[1], cost: m[2], time: m[3] };
  }

  function detailView(slug) {
    const row = board.find((r) => r.slug === slug);
    if (!row) return h('div', {}, h('p', { class: 'view-sub' }, `No row is filed under “${slug}”. `), h('a', { class: 'back', href: '#/board' }, '← the board'));

    const m = row.model;
    const side = m.growth_pct >= 0 ? 'ahead of' : 'behind';
    const hasSize = row.terms_applied.includes('size');
    const hasCategory = row.terms_applied.includes('category');
    const hasGrowth = row.terms_applied.includes('growth');
    const hasSeasoning = row.terms_applied.includes('seasoning');
    const hasAgeOdds = (row.odds_applied ?? []).includes('age');
    const hasGrowthOdds = (row.odds_applied ?? []).includes('growth');
    const formula = ['TVL', hasSize ? 'size curve' : 'flat multiple', hasCategory ? 'category' : null, hasGrowth ? 'growth' : null, hasSeasoning ? 'seasoning' : null, 'launch odds'].filter(Boolean).join(' × ');
    const base = Math.round(row.tvl_usd * m.peer_multiple);
    const curve = cal.size_curve;

    const ledger = h('ol', { class: 'ledger' },
      line('TVL', `${usd(row.tvl_usd)} × ${m.peer_multiple.toFixed(4)}×`, usd(base),
        hasSize
          ? `log–log curve on ${whole(m.peer_count)} priced peers: cap = e^${curve.intercept.toFixed(3)} × TVL^${curve.slope.toFixed(3)}; at this TVL that is ${m.peer_multiple.toFixed(4)}×.`
          : `The size curve was tested and rejected, so the flat market median ${mlt(m.peer_multiple)} is the multiple.`),
      line('Category', hasCategory ? `× ${m.category_factor.toFixed(4)}` : 'tested, rejected × 1.0000', `× ${m.category_factor.toFixed(4)}`,
        hasCategory
          ? `${row.category ?? 'unfiled'} trades above or below the curve by this shrunk factor.`
          : 'A category adjustment did not lower the held-out miss, so the row keeps the curve alone.'),
      line('Growth', hasGrowth ? `${pct(row.change_7d)} against ${pct(m.market_change_7d)}` : 'tested, rejected', `× ${m.growth_multiplier.toFixed(4)}`,
        hasGrowth
          ? `${Math.abs(m.growth_pct).toFixed(1)} points ${side} the market this week, at a ${model.growth_weight} weight.`
          : 'Adding the 7-day term did not lower the leave-one-out miss, so the row keeps its raw size reading.'),
      line('Seasoning', hasSeasoning ? `${age(row.age_days)} listed` : 'tested, rejected', `× ${m.seasoning.toFixed(4)}`,
        hasSeasoning
          ? `A listing earns full weight at ${model.seasoning_days} days; this one holds ${Math.round(m.seasoning * 100)}%, never under ${Math.round(model.seasoning_floor * 100)}%.`
          : 'A separate age multiplier did not lower the miss; age still enters through the launch odds below.'),
      line('Launch odds', `${hasAgeOdds ? age(row.age_days) : 'age off'} · ${hasGrowthOdds ? pct(m.growth_pct) : 'growth off'}`, `× ${m.issuance_odds.toFixed(4)}`,
        `Held-out logistic prior over ${whole(cal.issuance.records)} records: a record with this age and growth carries a token ${Math.round(m.issuance_odds * 100)}% of the time.`),
      line('Implied value', formula, usd(row.implied_value_usd),
        `Value-if-launched ${usd(m.value_if_launched_usd)} × launch odds, rounded half up to the dollar.`, true));

    const band = h('p', { class: 'note' },
      h('b', {}, 'Middle half: '),
      `the model's own residuals put the middle half of peer readings between ${usd(row.value_low_usd)} and ${usd(row.value_high_usd)}; the band covers ${Math.round(R.validation.coverage * 100)}% of actual caps held out.`);

    const caveat = h('p', { class: 'note' },
      h('b', {}, 'A hypothesis, measured: '),
      `no pre-token protocol in this snapshot has launched, so no row is checked against its own outcome. On the ${whole(R.validation.peers)} priced peers, read one at a time, the value chain misses by ×${R.validation.miss_factor.toFixed(1)}; the launch odds score ${R.validation.odds.final_logloss.toFixed(3)} held-out log loss against a ${R.validation.odds.baseline_logloss.toFixed(3)} base rate.`);

    const entry = (k, v, missing) => h('div', {}, h('dt', {}, k), h('dd', { class: missing ? 'none' : null }, v));
    const record = h('dl', { class: 'record' },
      entry('Market cap', row.mcap_usd === null ? 'none recorded' : usd(row.mcap_usd), row.mcap_usd === null),
      entry('Symbol', row.symbol ?? 'none recorded', row.symbol === null),
      entry('CoinGecko id', row.gecko_id ?? 'none recorded', row.gecko_id === null),
      entry('TVL', usd(row.tvl_usd), false),
      entry('7-day change', pct(row.change_7d), false),
      entry('Rank on the board', `#${row.rank} of ${board.length}`, false),
      entry('Bootstrap rank', `#${row.rank_low}–#${row.rank_high}`, false));

    const notes = [];
    if (row.tvl_twins.length > 0) {
      const others = row.tvl_twins.map((s) => board.find((r) => r.slug === s)?.name ?? s).join(', ');
      notes.push(h('p', { class: 'note' }, h('b', {}, 'TVL twin: '), `${others} carries the same TVL to within a tenth of a per cent. One position may be counted twice in this snapshot, so the two values read as one.`));
    }
    if (row.on_watchlist) notes.push(h('p', { class: 'note' }, h('b', {}, 'On the watchlist: '), 'no token, and not a wrapped or staked product of one that trades.'));
    else notes.push(h('p', { class: 'note' }, h('b', {}, 'Found, not named: '), `below the ${usd(snap.floor_usd)} floor the watchlist draws, and ranked like any other row.`));
    notes.push(h('p', { class: 'note' }, h('b', {}, 'Rank range: '), `#${row.rank_low}–#${row.rank_high} is the 5th–95th percentile over ${R.rank_bootstrap.refits} fixed-seed bootstrap refits of the priced-peer size curve.`));

    const plan = h('ol', { class: 'plan' }, ...row.farm_steps.map((step) => {
      const p = parts(step);
      return h('li', {}, h('p', {}, p.text), h('div', { class: 'terms' }, h('span', { class: 'cost', 'data-k': 'cost' }, p.cost), h('span', { 'data-k': 'time' }, p.time)));
    }));

    return h('div', {},
      h('a', { class: 'back', href: '#/board' }, '← the board'),
      h('div', { class: 'detail-head' },
        h('h1', {}, row.name, ...pills(row)),
        h('p', { class: 'detail-meta' }, `#${row.rank} · rank range #${row.rank_low}–#${row.rank_high} · ${row.category ?? 'unfiled'} · `, h('span', { class: 'chain' }, row.chains.join(' · ') || 'no chain'), ` · listed ${row.listed_at ?? 'unknown'} · ${age(row.age_days)} old`)),
      h('div', { class: 'detail-grid' },
        h('div', {},
          h('div', { class: 'panel' }, h('h2', {}, 'The arithmetic ', h('b', {}, formula)), ledger, band, caveat),
          h('div', { class: 'panel', style: 'margin-top:14px' }, h('h2', {}, 'What the record says ', h('b', {}, 'no token in any of three fields')), record, ...notes)),
        h('div', {},
          farmPanel(row),
          h('div', { class: 'panel', style: 'margin-top:14px' }, h('h2', {}, 'How to farm it ', h('b', {}, `${row.farm_steps.length} steps, then hold`)), plan))),
    );
  }

  /** The farm verdict for one row: the stated assumptions, their arithmetic, and the rate they yield. */
  function farmPanel(row) {
    const f = row.farm;
    const cls = verdictClass(f.verdict);
    const cell = (k, v, why) => h('div', {}, h('dt', {}, k), h('dd', {}, v), h('small', {}, why));
    return h('div', { class: `panel farm-panel ${cls}` },
      h('h2', {}, 'Farm arithmetic ', h('b', {}, 'one wallet, stated assumptions')),
      h('div', { class: 'verdict-head' },
        h('span', { class: `verdict ${cls}` }, f.verdict),
        h('span', { class: 'verdict-rate' }, perHour(f.net_per_hour_usd), h('small', {}, 'net of gas and capital')),
        h('span', { class: 'verdict-net' }, money2(f.net_usd), h('small', {}, `over ${f.hold_days} days`))),
      h('dl', { class: 'econ' },
        cell('Expected drop', money2(f.drop_usd), `${usd(f.position_usd)} ÷ ${usd(row.tvl_usd)} TVL × ${usd(f.pool_usd)} pool`),
        cell('Gas', `−${money2(f.gas_usd)}`, `${money2(f.gas_per_tx_usd)} per setup/claim transaction + ${money2(f.gas_weekly_usd)} a week on ${f.chain}`),
        cell('Capital tied up', `−${money2(f.capital_cost_usd)}`, `${money2(f.position_usd)} at ${Math.round(5)}% a year, pro rata`),
        cell('Hands-on time', `${f.hours.toFixed(2)} h`, 'setup, a weekly check, and the claim'),
        cell('Net', money2(f.net_usd), `$${f.net_per_hour_usd.toFixed(1)} an hour`)),
      h('p', { class: 'note farm-formula' },
        `Expected drop = (deposit ÷ protocol TVL) × airdrop pool = (${money2(f.position_usd)} ÷ ${usd(row.tvl_usd)}) × ${usd(f.pool_usd)} = ${money2(f.drop_usd)}. `,
        `The pool is 5% of implied value; one wallet supplies the stated position and receives its deposit share (${(f.deposit_share * 100).toExponential(2)}%). `,
        'Assumes pro-rata allocation with no equal wallet split, multiplier or time weighting. Gas and the 5% annual capital cost are subtracted separately.'),
    );
  }

  /** One line of the arithmetic: what the figures do, the amount they give, and why the multiplier is what it is. */
  const line = (op, figures, amount, why, total = false) =>
    h('li', { class: total ? 'total' : null },
      h('div', { class: 'op' }, op, ' ', h('b', {}, figures), h('small', {}, why)),
      h('div', { class: 'amt' }, amount));

  // ---- the model ---------------------------------------------------------------------------------------

  function modelView() {
    const v = R.validation;
    const keptValue = v.accepted_value.length === 0 ? 'none' : v.accepted_value.join(', ');
    const keptOdds = v.odds.accepted.length === 0 ? 'none' : v.odds.accepted.join(', ');
    const kept = [keptValue === 'none' ? null : keptValue, keptOdds === 'none' ? null : `odds: ${keptOdds}`].filter(Boolean).join('; ') || 'none';
    const descriptions = {
      size: 'fit log(cap) on log(TVL) instead of one flat multiple',
      category: 'shift the curve by a shrunk category factor',
      growth: 'weigh this week\'s TVL change against the market',
      seasoning: 'hold a young listing back until it is a year old',
      age: 'age as a prior that the record carries a token',
      'age + growth': 'growth added on top of age in that prior',
    };
    const metrics = [
      ['Held-out miss', `×${v.miss_factor.toFixed(1)}`, 'median absolute log error'],
      ['Band coverage', `${Math.round(v.coverage * 100)}%`, 'actual caps inside the band'],
      ['Priced peers', whole(v.peers), 'each read with itself removed'],
      ['Flat multiple', `×${v.value_tests[0]?.baseline.toFixed(1) ?? '—'}`, 'the baseline every term had to beat'],
    ];
    const valueRows = v.value_tests.map((t) => h('tr', {},
      h('td', {}, h('b', {}, t.term), h('div', { class: 'proto-meta' }, descriptions[t.term] ?? '')),
      h('td', { class: 'num' }, `×${t.candidate.toFixed(2)}`),
      h('td', { class: 'num' }, `×${t.baseline.toFixed(2)}`),
      h('td', { class: t.status === 'kept' ? 'up' : 'down' }, t.status)));
    const oddsRows = v.odds.tests.map((t) => h('tr', {},
      h('td', {}, h('b', {}, t.term), h('div', { class: 'proto-meta' }, descriptions[t.term] ?? '')),
      h('td', { class: 'num' }, t.candidate.toFixed(4)),
      h('td', { class: 'num' }, t.baseline.toFixed(4)),
      h('td', { class: t.status === 'kept' ? 'up' : 'down' }, t.status)));
    const miss = h('div', { class: `miss-callout ${v.miss_factor >= 2 ? 'bad' : 'ok'}` },
      h('b', {}, `It misses by ×${v.miss_factor.toFixed(1)}. `),
      v.miss_factor >= 2
        ? 'That is worse than ×2: treat every figure as a rough prior, not a price. The band is the honest part, and it holds fewer than half the outcomes.'
        : 'That is within ×2 on the held-out peers, and the printed band holds the stated share of outcomes.');
    const heldout = h('div', { class: 'panel' },
      h('h2', {}, 'Held out ', h('b', {}, `${whole(v.peers)} priced peers, read one at a time`)),
      h('div', { class: 'vmetrics' }, ...metrics.map(([k, val, why]) => h('div', {},
        h('div', { class: 'k' }, k), h('div', { class: 'v' }, val), h('div', { class: 's' }, why)))),
      h('table', { class: 'terms' },
        h('thead', {}, h('tr', {}, h('th', {}, 'Value term'), h('th', { class: 'num' }, 'With'), h('th', { class: 'num' }, 'Without'), h('th', {}, 'Verdict'))),
        h('tbody', {}, ...valueRows)),
      h('p', { class: 'note' }, 'Each priced peer is read with itself removed; a term stays only if its median miss is strictly lower. The flat multiple is the baseline.'));
    const oddsPanel = h('div', { class: 'panel', style: 'margin-top:14px' },
      h('h2', {}, 'The launch odds ', h('b', {}, `${whole(v.odds.records)} records, ${v.odds.folds}-fold held out`)),
      h('div', { class: 'vmetrics' }, h('div', {}, h('div', { class: 'k' }, 'Log loss'), h('div', { class: 'v' }, v.odds.final_logloss.toFixed(3)), h('div', { class: 's' }, `base rate ${v.odds.baseline_logloss.toFixed(3)}`)),
        h('div', {}, h('div', { class: 'k' }, 'Brier'), h('div', { class: 'v' }, v.odds.brier.toFixed(3)), h('div', { class: 's' }, 'probability calibration')),
        h('div', {}, h('div', { class: 'k' }, 'Held-out AUC'), h('div', { class: 'v' }, v.odds.auc === null ? '—' : v.odds.auc.toFixed(3)), h('div', { class: 's' }, 'five-fold ranking quality')),
        h('div', {}, h('div', { class: 'k' }, 'Records'), h('div', { class: 'v' }, whole(v.odds.records)), h('div', { class: 's' }, `${Math.round(v.odds.rate * 100)}% carry a token`))),
      h('table', { class: 'terms' },
        h('thead', {}, h('tr', {}, h('th', {}, 'Odds term'), h('th', { class: 'num' }, 'With'), h('th', { class: 'num' }, 'Without'), h('th', {}, 'Verdict'))),
        h('tbody', {}, ...oddsRows)),
      h('p', { class: 'note' }, 'A separate probability model: which records carry a token, scored by held-out log loss, not by the dollar miss. Age and growth both beat their baseline, so both are applied to every row.'));

    const cats = h('table', { class: 'cats' },
      h('thead', {}, h('tr', {}, h('th', {}, 'Category'), h('th', { class: 'num' }, 'Peers'), h('th', { class: 'num' }, 'Raw median'), h('th', { class: 'num' }, 'Middle half'), h('th', { class: 'num' }, 'Curve shift'))),
      h('tbody', {},
        ...cal.categories.map((c) => h('tr', {}, h('td', {}, c.category ?? 'unfiled'), h('td', { class: 'num' }, c.peers), h('td', { class: 'num' }, mlt(c.median)), h('td', { class: 'num' }, `${mlt(c.low)} – ${mlt(c.high)}`), h('td', { class: 'num' }, `×${c.factor.toFixed(3)}`))),
        h('tr', { class: 'self' }, h('td', {}, 'all peers, the flat baseline'), h('td', { class: 'num' }, cal.peer_count), h('td', { class: 'num' }, mlt(cal.global_multiple)), h('td', { class: 'num' }, `${mlt(cal.global_low)} – ${mlt(cal.global_high)}`), h('td', { class: 'num' }, '×1.000'))));

    const cohorts = h('div', {}, ...cal.cohorts.map((c) => h('div', { class: 'cohort' },
      h('span', { class: 'band' }, `${c.from_age_days}–${c.to_age_days === null ? 'up' : c.to_age_days}d`),
      h('span', { class: 'track' }, h('i', { style: `width:${Math.round((c.share ?? 0) * 100)}%` })),
      h('span', { class: 'share' }, `${c.pre_token}/${c.total}`))));

    const curve = cal.size_curve;
    const iss = cal.issuance;
    const formula = h('div', { class: 'formula' },
      h('div', {}, h('b', {}, 'value if launched'), ` = e^${curve.intercept.toFixed(3)} × TVL^${curve.slope.toFixed(3)} × growth${v.accepted_value.includes('seasoning') ? ' × seasoning' : ''};`),
      h('div', {}, h('b', {}, 'launch odds'), ` = logistic(${iss.intercept.toFixed(3)} + ${iss.age_coef.toFixed(3)} × z(log age) ${iss.growth_coef >= 0 ? '+' : '−'} ${Math.abs(iss.growth_coef).toFixed(3)} × z(growth)), fitted on ${whole(iss.records)} records;`),
      h('div', {}, h('b', {}, 'implied'), ' = value if launched × launch odds, rounded half up to the dollar;'),
      h('div', {}, h('b', {}, 'terms'), ` = ${keptValue === 'none' ? 'no value term' : keptValue} kept; ${keptOdds === 'none' ? 'no odds term' : `odds ${keptOdds}`} kept. Rejected terms stay at ×1.`));

    return h('div', {},
      h('div', { class: 'view-head' }, h('h1', {}, 'The model'), h('span', { class: 'count' }, `${cal.model_version} · held out`)),
      h('p', { class: 'view-sub' }, 'One snapshot, one formula, no protocol named by hand. A size curve had to beat the flat multiple, each adjustment had to lower the held-out miss, and the launch odds were scored on their own log loss. Rejected terms are printed beside the kept ones.'),
      h('div', { class: 'validation-grid' },
        heldout,
        h('div', {},
          h('div', { class: 'panel' }, h('h2', {}, 'The formula ', h('b', {}, 'what every row runs')), formula),
          oddsPanel)),
      miss,
      h('div', { class: 'model-grid' },
        h('div', { class: 'panel' }, h('h2', {}, 'The curve, by category ', h('b', {}, 'shown for reference; category was rejected')), cats),
        h('div', { class: 'panel' }, h('h2', {}, 'Who has no token, by age ', h('b', {}, 'the signal the odds read')), cohorts)),
    );
  }

  // ---- the two sets kept apart --------------------------------------------------------------------------

  function liveView() {
    const head = h('thead', {}, h('tr', {},
      h('th', {}, 'Protocol'), h('th', { class: 'num' }, 'Market cap'), h('th', { class: 'num' }, 'TVL'),
      h('th', { class: 'num' }, 'Cap / TVL'), h('th', { class: 'num' }, '7 days')));
    const body = h('tbody', {}, ...R.live.map((r) => h('tr', {},
      h('td', {},
        h('div', { class: 'proto-name' }, r.name, r.symbol ? h('span', { class: 'pill floor' }, r.symbol) : null),
        h('div', { class: 'proto-meta' }, r.category ?? 'unfiled')),
      h('td', { class: 'num' }, usd(r.mcap_usd)),
      h('td', { class: 'num' }, usd(r.tvl_usd)),
      h('td', { class: 'num' }, r.mcap_to_tvl === null ? '—' : mlt(r.mcap_to_tvl)),
      h('td', { class: `num ${dirClass(r.change_7d)}` }, pct(r.change_7d)))));
    return h('div', {},
      h('div', { class: 'view-head' }, h('h1', {}, 'Already trading'), h('span', { class: 'count' }, `${whole(R.live.length)} protocols`)),
      h('p', { class: 'view-sub' }, `Token-bearing records, by market cap: the pool the ${whole(R.calibration.peer_count)} peers are drawn from — those reporting a market cap, less the exchanges and wrappers the model leaves out. None of them is on the board.`),
      h('div', { class: 'board' }, h('table', { class: 'rows' }, head, body)));
  }

  function setAsideView() {
    const why = {
      exchange: "an exchange, whose token is the exchange's",
      derived: 'its token already trades',
      versioned: 'a versioned or bridged copy',
      wrapped: 'a wrapped or staked product of a token that trades',
    };
    const by = {};
    for (const r of R.set_aside) by[r.reason] = (by[r.reason] ?? 0) + 1;
    const head = h('thead', {}, h('tr', {}, h('th', {}, 'Record'), h('th', {}, 'Why not'), h('th', { class: 'num' }, 'TVL')));
    const body = h('tbody', {}, ...R.set_aside.map((r) => h('tr', {},
      h('td', {},
        h('div', { class: 'proto-name' }, r.name),
        h('div', { class: 'proto-meta' }, r.category ?? 'unfiled', ' · ', r.chains.slice(0, 2).join(', ') || 'no chain')),
      h('td', { class: 'proto-meta' }, why[r.reason] ?? r.reason),
      h('td', { class: 'num' }, usd(r.tvl_usd)))));
    return h('div', {},
      h('div', { class: 'view-head' }, h('h1', {}, 'Set aside'), h('span', { class: 'count' }, `${whole(R.set_aside.length)} records`)),
      h('p', { class: 'view-sub' }, 'Pre-token records the rule refuses, and why: ' +
        Object.entries(by).map(([k, n]) => `${n} ${why[k] ?? k}`).join(', ') + '. The board holds every watchlist slug anyway, so a misread record can cost a place but never coverage.'),
      h('div', { class: 'board' }, h('table', { class: 'rows' }, head, body)));
  }

  // ---- paint ---------------------------------------------------------------------------------------------

  function paint() {
    const r = parse();
    document.body.dataset.view = r.name;
    renderModes(r.name === 'board' ? 'board' : r.name);
    if (r.name === 'detail') view.replaceChildren(detailView(r.slug));
    else if (r.name === 'model') view.replaceChildren(modelView());
    else if (r.name === 'live') view.replaceChildren(liveView());
    else if (r.name === 'set-aside') view.replaceChildren(setAsideView());
    else view.replaceChildren(boardView(r.filter));

    const facts = (pairs) => h('div', {}, ...pairs.flatMap(([k, v], i) => (i === 0 ? [] : [' · ']).concat([h('span', {}, `${k} `), h('b', {}, v)])));
    document.getElementById('snapshot').replaceChildren(
      facts([['snapshot', snap.as_of], ['source', snap.source.split(' ')[0]]]),
      facts([['protocols', whole(snap.protocol_count)], ['watchlist', whole(snap.watchlist_count)], ['floor', usd(snap.floor_usd)], ['model', R.model_version]]),
    );
    document.getElementById('colophon').textContent = `${whole(snap.protocol_count)} protocols in, ${whole(board.length)} rows out · ${whole(R.live.length)} trading · ${whole(R.set_aside.length)} set aside · ${R.model_version}`;
  }

  addEventListener('hashchange', paint);
  paint();
}
