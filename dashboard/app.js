/* Token Radar: one script, no framework, no network. */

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
  const { board: sourceBoard, calibration: cal, snapshot: snap, model } = R;
  const audit = RadarModel.recompute(sourceBoard, cal, model);
  const board = audit.rows;
  const maxValue = Math.max(...board.map((r) => r.implied_value_usd));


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
    all: ['The board', 'Every pre-token protocol the rule keeps, ranked by what its record says a token is worth.'],
    watchlist: ['The watchlist', 'The protocols the competition names, ranked by implied value like any row.'],
    'below-floor': ['Below the floor', 'Under the watchlist floor: the radar found these, the list does not name them.'],
    young: ['Under a year', 'Listed within the last year, where a token comes soonest: seasoning holds value back.'],
    twins: ['TVL twins', 'TVL matches another record within a tenth of a per cent: the snapshot may count it twice.'],
    'farm-now': ['Farm now', 'Rows whose net after carry reaches $100 an hour of hands-on time.'],
    marginal: ['Marginal', 'Cash covers gas, but after carry the plan is under $100 an hour.'],
    skip: ['Skip', 'Rows whose expected drop does not cover gas.'],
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


  /** The tags a row carries. */
  function pills(row, filterKey) {
    const out = [];
    if (row.on_watchlist && filterKey !== 'watchlist') out.push(h('span', { class: 'pill wl' }, 'watchlist'));
    if (row.tvl_twins.length > 0 && filterKey !== 'twins') out.push(h('span', { class: 'pill twin' }, 'twin'));
    if (!row.on_watchlist && row.tvl_usd < snap.floor_usd && filterKey !== 'below-floor') out.push(h('span', { class: 'pill floor' }, 'below floor'));
    return out;
  }

  function rowNode(row, filterKey) {
    const pctOf = (v) => `${Math.max(0, Math.min(100, (v / maxValue) * 100)).toFixed(1)}%`;
    const t = `mid ${usd(row.value_low_usd)}–${usd(row.value_high_usd)} · P10–90 ${usd(row.value_p10_usd)}–${usd(row.value_p90_usd)}`;
    const bar = h('div', { class: 'value-bar', title: t },
      h('b', { class: 'r10', style: `left:${pctOf(row.value_p10_usd)};width:${pctOf(row.value_p90_usd - row.value_p10_usd)}` }),
      h('b', { class: 'r50', style: `left:${pctOf(row.value_low_usd)};width:${pctOf(row.value_high_usd - row.value_low_usd)}` }),
      h('i', { style: `width:${Math.max(1.5, (row.implied_value_usd / maxValue) * 100).toFixed(1)}%` }));
    return h(
      'tr',
      { class: row.rank <= 3 ? 'top' : null, onclick: () => (location.hash = `#/detail/${row.slug}`), tabindex: 0,
        'data-rank': row.rank, 'data-slug': row.slug, 'data-implied': row.implied_value_usd,
        'data-low': row.value_low_usd, 'data-high': row.value_high_usd,
        onkeydown: (e) => { if (e.key === 'Enter') location.hash = `#/detail/${row.slug}`; } },
      h('td', { class: 'rank num' },
        h('span', { class: 'rank-point' }, row.rank),
        h('small', { class: 'rank-range', title: `5th–95th percentile over ${R.rank_bootstrap.refits} fixed-seed peer refits` },
          `${row.rank_low}–${row.rank_high}`)),
      h('td', {},
        h('div', { class: 'proto-name' }, row.name, ...pills(row, filterKey)),
        h('div', { class: 'proto-meta' }, row.category ?? 'unfiled', ' · ', h('span', { class: 'chain' }, row.chains.slice(0, 2).join(', ') || 'no chain'))),
      h('td', { class: 'num tvl' }, usd(row.tvl_usd)),
      h('td', { class: `num ${dirClass(row.change_7d)}` }, pct(row.change_7d)),
      h('td', { class: 'num' }, age(row.age_days)),
      h('td', { class: 'farm-cell' },
        h('span', { class: `verdict ${verdictClass(row.farm.verdict)}` }, row.farm.verdict),
        h('span', { class: 'rate' }, `${money2(row.farm.net_fees_usd)} net of fees`),
        h('span', { class: 'be' }, row.farm.break_even_drop_share === null ? 'BE —' : `BE ${(row.farm.break_even_drop_share * 100).toFixed(0)}% drop`)),
      h('td', { class: 'value' }, h('div', { class: 'value-line' }, h('span', { class: 'value-num' }, usd(row.implied_value_usd))), h('div',
        { class: 'value-odds' }, `${Math.round(row.model.issuance_odds * 100)}% launch odds`), bar),
    );
  }

  function boardView(key) {
    const filter = FILTERS.find((f) => f.key === key) ?? FILTERS[0];
    const [title, sub] = TITLES[filter.key];
    const matching = board.filter(filter.keep);
    const state = { sort: filter.key === 'farm-now' ? 'net' : 'rank', query: '', category: 'all', chain: 'all' };

    const tbody = h('tbody', {});
    const count = h('span', { class: 'count' }, `${whole(matching.length)} rows`);

    function update() {
      const q = state.query.trim().toLowerCase();
      const rows = matching
        .filter((r) => (state.category === 'all' || (r.category ?? 'unfiled') === state.category) && (state.chain === 'all' || r.chains.includes(state.chain)))
        .filter((r) => q === '' || r.name.toLowerCase().includes(q)
          || (r.category ?? '').toLowerCase().includes(q)
          || r.chains.some((c) => c.toLowerCase().includes(q)))
        .sort(SORTS.find((s) => s.key === state.sort).by);
      tbody.replaceChildren(...(rows.length > 0 ? rows.map((r) => rowNode(r, filter.key)) : [h('tr', {}, h('td', { class: 'empty', colspan: 7 },
        'No protocol in this view matches that.'))]));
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
    sort.value = state.sort;
    const facet = (kind, values) => h('select', { class: 'sort facet', 'aria-label': `${kind} filter`,
      onchange: (e) => { state[kind] = e.target.value; update(); } },
      h('option', { value: 'all' }, `${kind === 'category' ? 'Category' : 'Chain'}: all`),
      ...values.map((v) => h('option', { value: v }, v)));
    const categories = [...new Set(board.map((r) => r.category ?? 'unfiled'))].sort();
    const chains = [...new Set(board.flatMap((r) => r.chains))].sort();
    const header = (label, key, cls = '', sub = null) => h('th', { class: cls },
      h('button', { class: 'th-sort', type: 'button', onclick: () => { state.sort = key; update(); } }, label), sub);

    const table = h('table', { class: 'rows' },
      h('thead', {}, h('tr', {},
        header('Rank', 'rank', '', h('span', { class: 'th-sub' }, `Rank range · ${R.rank_bootstrap.refits} refits`)), header('Protocol', 'name'), header('TVL',
          'tvl', 'num'),
        header('7 days', 'change', 'num'), header('Listed', 'age', 'num'),
        header('Farm', 'net'), header('Implied value', 'rank', 'num'))),
      tbody);

    const accounting = accountingBar();
    update();

    return h('div', { class: 'board-view' },
      h('div', { class: 'view-head' }, h('h1', {}, title), count),
      h('p', { class: 'view-sub' }, sub),
      h('div', { class: 'controls' }, chips, h('div', { class: 'spacer' }), facet('category', categories), facet('chain', chains), search, sort),
      strip(),
      accounting,
      h('div', { class: 'board', style: 'margin-top:6px' }, table));
  }

  /** The board-file check: both hashes are computed here. */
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
    const wholeTable = renderedRows.length === board.length;
    const rendered = digestOf(renderedRows);
    const watchlist = snap.watchlist.filter((slug) => board.some((r) => r.slug === slug)).length;
    const accounted = R.accounting.ranked + R.accounting.live_token + R.accounting.set_aside;
    const recomputed = audit.values_match === board.length && audit.ranks_match === board.length && audit.ordered;
    const ok = recomputed && payload === expected && watchlist === snap.watchlist_count
      && accounted === R.accounting.total && (!wholeTable || rendered === expected);
    boardCheckNode.className = `board-check ${ok ? 'ok' : 'bad'}`;
    boardCheckNode.textContent = ok
      ? `${audit.values_match}/${board.length} recomputed in this page · ranks ` +
        `${audit.ranks_match}/${board.length}, never rising · checksum = board.json · ` +
        `watchlist ${watchlist}/${snap.watchlist_count} · ` +
        `${accounted}/${R.accounting.total} accounted${wholeTable ? '' : ` · ${shown} shown`}`
      : `recompute check failed · ${audit.values_match}/${board.length} values · ` +
        `${audit.ranks_match}/${board.length} ranks · checksum ${payload === expected ? 'matches' : 'DIFFERS'}`;
  }

  /** 758 = ranked + token-bearing + set aside, with the reason each was set aside. */
  function accountingBar() {
    const a = R.accounting;
    boardCheckNode = h('div', { class: 'board-check' }, 'checking board.json…');
    return h('div', { class: 'accounting' },
      h('div', { class: 'sum' },
        h('b', {}, whole(a.total)), ' records = ', h('b', {}, whole(a.ranked)), ' ranked + ',
        h('b', {}, whole(a.live_token)), ' token-bearing + ', h('b', {}, whole(a.set_aside)), ' set aside'),
      h('div', { class: 'why' },
        `${whole(a.reasons.exchange)} exchange · ${whole(a.reasons.derived)} derived · ` +
        `${whole(a.reasons.versioned)} versioned · ${whole(a.reasons.wrapped)} wrapped; ` +
        `${whole(a.exchange_live)} CEX records trade but cannot be peers`),
      boardCheckNode);
  }

  /** The evidence above the board: held-out quality and rank intervals. */
  function strip() {
    const v = R.validation;
    const counts = board.reduce((a, r) => { a[r.farm.verdict] += 1; return a; }, { 'farm now': 0, marginal: 0, skip: 0 });
    const n = (x) => Math.round(x * 100);
    const cards = [
      ['Held-out miss', `×${v.miss_factor.toFixed(1)}`,
        `2-fold ×${v.cross_validation.miss_factor.toFixed(1)} · WF ×${v.walk_forward.miss_factor.toFixed(1)}`, '#/model'],
      ['Middle half', `${n(v.coverage)}%`, `stated 50% · 2F ${n(v.cross_validation.coverage)}% · WF ${n(v.walk_forward.coverage)}%`, '#/model'],
      ['P10–P90', `${n(v.coverage_80)}%`, `stated 80% · 2F ${n(v.cross_validation.coverage_80)}% · WF ${n(v.walk_forward.coverage_80)}%`, '#/model'],
      ['Odds AUC/Brier', `${v.odds.auc === null ? '—' : v.odds.auc.toFixed(3)} / ${v.odds.brier.toFixed(3)}`,
        `${whole(v.odds.records)} rec · ${n(v.odds.token_share)}% token`, '#/model'],
      ['Farm verdicts', `${counts['farm now']} · ${counts.marginal} · ${counts.skip}`, 'farm now · marginal · skip', '#/board/farm-now'],
    ];
    return h('div', { class: 'strip evidence-strip' }, ...cards.map(([k, val, sub, href]) =>
      h('a', { href }, h('div', { class: 'k' }, k), h('div', { class: 'v' }, val), h('div', { class: 's' }, sub))));
  }


  function detailView(slug) {
    const row = board.find((r) => r.slug === slug);
    if (!row) return h('div', {}, h('p', { class: 'view-sub' }, `No row is filed under “${slug}”. `), h('a', { class: 'back', href: '#/board' },
      '← the board'));

    const m = row.model;
    const side = m.growth_pct >= 0 ? 'ahead of' : 'behind';
    const hasSize = row.terms_applied.includes('size');
    const hasCategory = row.terms_applied.includes('category');
    const hasGrowth = row.terms_applied.includes('growth');
    const hasSeasoning = row.terms_applied.includes('seasoning');
    const hasAgeOdds = (row.odds_applied ?? []).includes('age');
    const hasGrowthOdds = (row.odds_applied ?? []).includes('growth');
    const formula = ['TVL', hasSize ? 'size curve' : 'flat multiple', hasCategory ? 'category' : null, hasGrowth ? 'growth' : null,
      hasSeasoning ? 'seasoning' : null, 'launch odds'].filter(Boolean).join(' × ');
    const base = Math.round(row.tvl_usd * m.peer_multiple);
    const curve = cal.size_curve;

    const ledger = h('ol', { class: 'ledger' },
      line('TVL', `${usd(row.tvl_usd)} × ${m.peer_multiple.toFixed(4)}×`, usd(base),
        hasSize
          ? `log–log curve on ${whole(m.peer_count)} priced peers: cap = ` +
            `e^${curve.intercept.toFixed(3)} × TVL^${curve.slope.toFixed(3)}; here ${m.peer_multiple.toFixed(4)}×.`
          : `The curve was rejected, so the flat market median ${mlt(m.peer_multiple)} is the multiple.`),
      line('Category', hasCategory ? `× ${m.category_factor.toFixed(4)}` : 'tested, rejected × 1.0000', `× ${m.category_factor.toFixed(4)}`,
        hasCategory
          ? `${row.category ?? 'unfiled'} trades above or below the curve by this shrunk factor.`
          : 'Category did not lower the held-out miss, so the row keeps the curve alone.'),
      line('Growth', hasGrowth ? `${pct(row.change_7d)} against ${pct(m.market_change_7d)}` : 'tested, rejected', `× ${m.growth_multiplier.toFixed(4)}`,
        hasGrowth
          ? `${Math.abs(m.growth_pct).toFixed(1)} points ${side} the market this week, at a ${model.growth_weight} weight.`
          : `Growth did not lower the leave-one-out miss, so the row keeps its raw size reading.`),
      line('Seasoning', hasSeasoning ? `${age(row.age_days)} listed` : 'tested, rejected', `× ${m.seasoning.toFixed(4)}`,
        hasSeasoning
          ? `A listing earns full weight at ${model.seasoning_days} days; ` +
            `this one holds ${Math.round(m.seasoning * 100)}%, never under ` +
            `${Math.round(model.seasoning_floor * 100)}%.`
          : `Age did not lower the miss; age enters launch odds at ${(m.issuance_odds * 100).toFixed(1)}% for this row.`),
      line('Launch odds', `${hasAgeOdds ? age(row.age_days) : 'age off'} · ${hasGrowthOdds ? pct(m.growth_pct) : 'growth off'}`,
        `× ${m.issuance_odds.toFixed(4)}`,
        `Held-out logistic prior over ${whole(cal.issuance.records)} records: ` +
        `a record with this age and growth carries a token ` +
        `${Math.round(m.issuance_odds * 100)}% of the time.`),
      line('Implied value', formula, usd(row.implied_value_usd),
        `Value-if-launched ${usd(m.value_if_launched_usd)} × launch odds, rounded half up to the dollar.`, true));

    const band = h('p', { class: 'note' },
      h('b', {}, 'Middle half: '),
      `${usd(row.value_low_usd)}–${usd(row.value_high_usd)}; the wider P10–P90 band is ` +
      `${usd(row.value_p10_usd)}–${usd(row.value_p90_usd)}. Held out, the middle half covers ` +
      `${Math.round(R.validation.coverage * 100)}% (stated 50%), and P10–P90 covers ` +
      `${Math.round(R.validation.coverage_80 * 100)}% (stated 80%). ` +
      `Rank range #${row.rank_low}–#${row.rank_high} comes from ` +
      `${R.rank_bootstrap.refits} fixed-seed bootstrap refits.`);

    const payload = h('div', { class: 'panel' },
      h('h2', {}, 'The arithmetic ', h('b', {}, formula)), ledger, band);

    const plan = h('table', { class: 'plan-table' },
      h('thead', {}, h('tr', {}, h('th', {}, 'When'), h('th', {}, 'Action'), h('th', {}, 'Cost'), h('th', { class: 'num' }, 'Hands-on'), h('th',
        { class: 'num' }, 'Transactions'))),
      h('tbody', {}, ...(row.farm_plan ?? []).map((p) => h('tr', {},
        h('td', {}, p.when), h('td', { title: p.action }, p.action), h('td', { title: p.cost }, p.cost),
        h('td', { class: 'num' }, `${p.hands_on_minutes} min`), h('td', { class: 'num' }, String(p.transaction_count))))));

    return h('div', {},
      h('a', { class: 'back', href: '#/board' }, '← the board'),
      h('div', { class: 'detail-head' },
        h('h1', {}, row.name, ...pills(row)),
        h('p', { class: 'detail-meta' }, `#${row.rank} · rank range #${row.rank_low}–#${row.rank_high} · ${row.category ?? 'unfiled'} · `, h('span',
          { class: 'chain' }, row.chains.join(' · ') || 'no chain'), ` · listed ${row.listed_at ?? 'unknown'} · ${age(row.age_days)} old`)),
      h('div', { class: 'panel plan-panel' },
        h('h2', {}, 'The farm plan ', h('b', {}, `${row.farm_steps.length} scheduled steps · ${row.farm.chain}`)),
        plan),
      h('div', { class: 'detail-grid' },
        h('div', {}, payload, peerPanel(row), sensitivityPanel(row)),
        h('div', {}, farmPanel(row))),
    );
  }

  /** Nearest priced peers and this row on the fitted size curve. */
  function peerPanel(row) {
    const peers = [...R.validation.peer_predictions].sort((a, b) =>
      Math.abs(Math.log(a.tvl_usd / row.tvl_usd)) - Math.abs(Math.log(b.tvl_usd / row.tvl_usd)) || a.slug.localeCompare(b.slug));
    const nearest = peers.slice(0, 5);
    const table = h('table', { class: 'peer-table' },
      h('thead', {}, h('tr', {}, h('th', {}, 'Protocol'), h('th', { class: 'num' }, 'TVL'), h('th', { class: 'num' }, 'Cap'), h('th', { class: 'num' },
        'Cap/TVL'), h('th', { class: 'num' }, 'Held-out prediction'), h('th', { class: 'num' }, 'Miss'))),
      h('tbody', {}, ...nearest.map((p) => h('tr', {},
        h('td', {}, R.live.find((x) => x.slug === p.slug)?.name ?? p.slug), h('td', { class: 'num' }, usd(p.tvl_usd)),
        h('td', { class: 'num' }, usd(p.mcap_usd)), h('td', { class: 'num' }, mlt(p.mcap_usd / p.tvl_usd)),
        h('td', { class: 'num' }, usd(p.predicted_usd)), h('td', { class: 'num' }, `×${p.miss.toFixed(2)}`)))));

    return h('div', { class: 'panel peers-panel' },
      h('h2', {}, 'Nearest priced peers ', h('b', {}, 'five nearest by log TVL · predictions leave that peer out')),
      h('div', { class: 'peer-grid' }, table));
  }

  /** Drop share × deposit, holding gas and carry aside. */
  function sensitivityPanel(row) {
    const f = row.farm;
    const grid = h('table', { class: 'sensitivity' },
      h('thead', {}, h('tr', {}, h('th', {}, 'Drop share \\ deposit'), ...f.drop_sensitivity.slice(0, 3).map((s) => h('th', { class: 'num' },
        usd(s.deposit_usd))))),
      h('tbody', {}, ...[0, 3, 6].map((i) => {
        const rows = f.drop_sensitivity.slice(i, i + 3);
        return h('tr', {}, h('th', {}, `${(rows[0].drop_share * 100).toFixed(1)}%`), ...rows.map((s) => h('td', { class: 'num' }, money2(s.drop_usd))));
      })));
    return h('div', { class: 'panel', style: 'margin-top:12px' },
      h('h2', {}, 'Drop × deposit sensitivity ', h('b', {}, 'expected drop before gas and carry')), grid);
  }

  /** The farm verdict: assumptions, arithmetic and rate. */
  function farmPanel(row) {
    const f = row.farm;
    const cls = verdictClass(f.verdict);
    const cell = (k, v, why) => h('div', {}, h('dt', {}, k), h('dd', {}, v), h('small', {}, why));
    const level = (v) => v === null ? 'n/a' : `${(v * 100).toFixed(2)}%`;
    return h('div', { class: `panel farm-panel ${cls}` },
      h('h2', {}, 'Farm verdict ', h('b', {}, 'pro-rata EV · gas · risk-free carry · hands-on hurdle')),
      h('div', { class: 'verdict-head' },
        h('span', { class: `verdict ${cls}` }, f.verdict),
        h('span', { class: 'verdict-rate' }, perHour(f.net_per_hour_usd), h('small', {}, 'net after carry per hands-on hour')),
        h('span', { class: 'verdict-net' }, money2(f.net_after_carry_usd), h('small', {}, `${money2(f.net_fees_usd)} net of fees · ${f.hold_days} days`))),
      h('dl', { class: 'econ' },
        cell('Deposit / expected drop', `${usd(f.position_usd)} → ${money2(f.drop_usd)}`,
          `${usd(f.position_usd)} ÷ ${usd(row.tvl_usd)} TVL × ${usd(f.pool_usd)} pool`),
        cell('Gas', `−${money2(f.gas_usd)}`, `cheapest chain: ${f.chain}; four transactions + weekly activity`),
        cell('Net of fees (cash)', money2(f.net_fees_usd), 'expected drop − gas: the cash the plan costs'),
        cell('Risk-free carry', `−${money2(f.capital_cost_usd)}`, `${(f.risk_free_apy * 100).toFixed(0)}% APY on the deposit, pro rata`),
        cell('Net after carry', money2(f.net_after_carry_usd), `net of fees − carry; ${money2(f.net_per_hour_usd)}/h`),
        cell('Hands-on hurdle', `${f.hours.toFixed(2)} h`, `$${f.min_hourly_usd}/h minimum; farm now needs $100/h`)),
      h('div', { class: 'farm-thresholds' }, h('span', {}, 'Break-even drop ', h('b', {}, level(f.break_even_drop_share))), h('span', {},
        `$${f.min_hourly_usd}/h hurdle drop `, h('b', {}, level(f.hurdle_drop_share)))),
      h('p', { class: 'note farm-formula' },
        `Deposit = one plan ${money2(f.position_usd)} for every row. ` +
        `Expected drop = (deposit ÷ protocol TVL) × airdrop pool = ` +
        `(${money2(f.position_usd)} ÷ ${usd(row.tvl_usd)}) × ${usd(f.pool_usd)} = ${money2(f.drop_usd)}. ` +
        `Pool = ${(f.drop_share * 100).toFixed(0)}% of implied value. One wallet receives its ` +
        `deposit share (${(f.deposit_share * 100).toExponential(2)}%).`),
      h('p', { class: 'note' },
        `Verdict: skip if net of fees is $0 or less; farm now if net after carry reaches $100 a hands-on hour; ` +
        `marginal otherwise. Carry is a hurdle beside cash, not a cost that decides alone: ` +
        `a vault deposit keeps earning yield.`),
      h('p', { class: 'note exit-trigger' }, h('b', {}, 'Exit trigger: '), f.exit_trigger),
    );
  }

  /** One ledger line: operation, amount and why. */
  const line = (op, figures, amount, why, total = false) =>
    h('li', { class: total ? 'total' : null },
      h('div', { class: 'op' }, op, ' ', h('b', {}, figures), h('small', {}, why)),
      h('div', { class: 'amt' }, amount));


  function modelView() {
    const v = R.validation;
    const keptValue = v.accepted_value.length === 0 ? 'none' : v.accepted_value.join(', ');
    const keptOdds = v.odds.accepted.length === 0 ? 'none' : v.odds.accepted.join(', ');
    const kept = [keptValue === 'none' ? null : keptValue, keptOdds === 'none' ? null : `odds: ${keptOdds}`].filter(Boolean).join('; ') || 'none';
    const descriptions = {
      size: 'fit log(cap) on log(TVL), not one flat multiple',
      robust: 'Huber refit down-weights wild peers; compared with OLS',
      category: 'shift the curve by a shrunk category factor',
      growth: 'weigh this week\'s TVL change against the market',
      seasoning: 'hold a young listing back to a year old',
      age: 'age as a prior that the record carries a token',
      log_tvl: 'log TVL as a launch-odds input',
      chains: 'chain count as a launch-odds input',
      parent: 'a record whose name prefixes a child protocol',
      watchlist: 'off the watchlist: the label\'s rule, so a gain is leakage',
      'growth placebo': 'the opposite of another protocol’s growth; should be rejected',
      'age + growth': 'growth on top of age in that prior',
    };
    const metrics = [
      ['LOO miss', `×${v.miss_factor.toFixed(2)}`, `${v.peers} priced peers · leaves one out`],
      ['2-fold miss', `×${v.cross_validation.miss_factor.toFixed(2)}`, `${v.cross_validation.folds} deterministic folds`],
      ['Walk-forward miss', `×${v.walk_forward.miss_factor.toFixed(2)}`, `${v.walk_forward.records} peers · trained on earlier listings`],
      ['LOO coverage', `${(v.coverage * 100).toFixed(1)}%`, `middle half states 50% · P10–P90 states 80%`],
    ];
    const coverage = h('p', { class: 'note' },
      h('b', {}, `Middle-half coverage, stated 50%: `),
      `leave-one-out ${(v.coverage * 100).toFixed(1)}% · 2-fold ${(v.cross_validation.coverage * 100).toFixed(1)}% · ` +
      `walk-forward ${(v.walk_forward.coverage * 100).toFixed(1)}%. `,
      h('b', {}, `P10–P90, stated 80%: `),
      `leave-one-out ${(v.coverage_80 * 100).toFixed(1)}% · 2-fold ${(v.cross_validation.coverage_80 * 100).toFixed(1)}% · ` +
      `walk-forward ${(v.walk_forward.coverage_80 * 100).toFixed(1)}%.`);
    const valueRows = [...v.value_tests, v.placebo].map((t) => h('tr', {},
      h('td', {}, h('b', {}, t.term), h('div', { class: 'proto-meta' }, descriptions[t.term] ?? ''),
        t.walk_forward_candidate === undefined ? '' : h('div', { class: 'proto-meta' },
          `WF ×${t.walk_forward_candidate.toFixed(2)} with · ×${t.walk_forward_baseline.toFixed(2)} without`)),
      h('td', { class: 'num' }, `×${t.candidate.toFixed(2)}`),
      h('td', { class: 'num' }, `×${t.baseline.toFixed(2)}`),
      h('td', { class: t.status === 'kept' ? 'up' : 'down' }, t.status)));
    const oddsRows = v.odds.tests.map((t) => h('tr', {},
      h('td', {}, h('b', {}, t.term), h('div', { class: 'proto-meta' }, descriptions[t.term] ?? '')),
      h('td', { class: 'num' }, `${t.brier_candidate.toFixed(4)} / ${t.brier_baseline.toFixed(4)}`),
      h('td', { class: 'num' },
        `${t.auc_candidate === null ? '—' : t.auc_candidate.toFixed(3)} / ${t.auc_baseline === null ? '—' : t.auc_baseline.toFixed(3)}`),
      h('td', { class: t.status === 'kept' ? 'up' : 'down' }, t.status)));
    const miss = h('div', { class: `miss-callout ${v.miss_factor >= 2 ? 'bad' : 'ok'}` },
      h('b', {}, `It misses by ×${v.miss_factor.toFixed(1)}. `),
      v.miss_factor >= 2
        ? `That is worse than ×2: every figure is a rough prior, not a price. The middle half states ` +
          `50%, P10–P90 states 80%; held out they cover ${(v.coverage * 100).toFixed(0)}% and ` +
          `${(v.coverage_80 * 100).toFixed(0)}% (LOO), ${(v.cross_validation.coverage * 100).toFixed(0)}% and ` +
          `${(v.cross_validation.coverage_80 * 100).toFixed(0)}% (2-fold), ${(v.walk_forward.coverage * 100).toFixed(0)}% and ` +
          `${(v.walk_forward.coverage_80 * 100).toFixed(0)}% (walk-forward).`
        : `That is within ×2 on held-out peers. The band states ` +
          `${(v.stated_coverage * 100).toFixed(0)}%; measured coverage is ` +
          `${(v.coverage * 100).toFixed(1)}%.`);
    const heldout = h('div', { class: 'panel' },
      h('h2', {}, 'Held out ', h('b', {}, `${whole(v.peers)} priced peers, read one at a time`)),
      h('div', { class: 'vmetrics' }, ...metrics.map(([k, val, why]) => h('div', {},
        h('div', { class: 'k' }, k), h('div', { class: 'v' }, val), h('div', { class: 's' }, why)))),
      h('table', { class: 'terms' },
        h('thead', {}, h('tr', {}, h('th', {}, 'Value term'), h('th', { class: 'num' }, 'LOO w'),
          h('th', { class: 'num' }, 'LOO w/o'), h('th', {}, 'Verdict'))),
        h('tbody', {}, ...valueRows)),
      h('p', { class: 'note' },
        `Each peer is read with itself removed; a term stays only if its median miss falls leave-one-out. ` +
        `Walk-forward is shown, not used to select: too few earlier peers for a stable curve; ` +
        `the placebo substitutes the opposite of another peer’s growth. ` +
        `${v.accepted_value.includes('seasoning') ? 'Seasoning kept, so age moves both seasoning and launch odds.' :
          `Seasoning rejected; age still enters the launch odds at ` +
          `${(board[0].model.issuance_odds * 100).toFixed(1)}% for this row (the top-ranked row).`}`),
      coverage);
    const oddsPanel = h('div', { class: 'panel', style: 'margin-top:14px' },
      h('h2', {}, 'The launch odds ', h('b', {}, `${whole(v.odds.records)} records, ${v.odds.folds}-fold held out`)),
      h('div', { class: 'vmetrics' }, h('div', {}, h('div', { class: 'k' }, 'Held-out Brier'), h('div', { class: 'v' }, v.odds.brier.toFixed(3)), h('div',
        { class: 's' }, `log loss ${v.odds.final_logloss.toFixed(3)} · base ${v.odds.baseline_logloss.toFixed(3)}`)),
        h('div', {}, h('div', { class: 'k' }, 'Held-out AUC'), h('div', { class: 'v' }, v.odds.auc === null ? '—' : v.odds.auc.toFixed(3)), h('div',
          { class: 's' }, `${v.odds.folds}-fold ranking quality`)),
        h('div', {}, h('div', { class: 'k' }, 'Walk-forward'), h('div', { class: 'v' },
          `${v.odds.walk_forward.brier.toFixed(3)} / ${v.odds.walk_forward.auc === null ? '—' : v.odds.walk_forward.auc.toFixed(3)}`), h('div',
          { class: 's' }, `Brier / AUC · ${whole(v.odds.walk_forward.records)} later records`)),
        h('div', {}, h('div', { class: 'k' }, 'Records'), h('div', { class: 'v' }, whole(v.odds.records)), h('div', { class: 's' },
          `${Math.round(v.odds.token_share * 100)}% carry a token · shrink ${v.odds.category_shrink}`))),
      h('p', { class: 'note' },
        `Trained only on the ${whole(v.odds.records)} comparable listed records the board ranks from ` +
        `(no bridges, CEX, liquid staking, wrapped or versioned), ${Math.round(v.odds.token_share * 100)}% ` +
        `with a token. The chance a protocol like this records one, given it has waited this long.`),
      h('table', { class: 'terms' },
        h('thead', {}, h('tr', {}, h('th', {}, 'Odds term'), h('th', { class: 'num' }, 'Brier w / w/o'),
          h('th', { class: 'num' }, 'AUC w / w/o'), h('th', {}, 'Verdict'))),
        h('tbody', {}, ...oddsRows)),
      h('p', { class: 'note' },
        `A separate probability model, scored by held-out Brier and AUC, not dollar miss. ` +
        `Kept: ${keptOdds}; rejected: ${v.odds.tests.filter((t) => t.status === 'rejected').map((t) => t.term).join(', ') || 'none'}. ` +
        `The watchlist is the label's own rule, so its gain is leakage, not a protocol signal.`));

    const curve = cal.size_curve;
    const iss = cal.issuance;
    const oddsLabel = { age: 'log age', growth: 'growth', log_tvl: 'log TVL', category: 'category offset', chains: 'chain count', parent: 'parent record',
      watchlist: 'off watchlist' };
    const oddsArithmetic = v.odds.accepted
      .map((t) => `${iss[`${t}_coef`] >= 0 ? '+' : '−'} ${Math.abs(iss[`${t}_coef`]).toFixed(3)} × z(${oddsLabel[t]})`)
      .join(' ');
    const formula = h('div', { class: 'formula' },
      h('div', {}, h('b', {}, 'value if launched'),
        ` = e^${curve.intercept.toFixed(3)} × TVL^${curve.slope.toFixed(3)} ` +
        `(${curve.method}) × growth${v.accepted_value.includes('seasoning') ? ' × seasoning' : ''};`),
      h('div', {}, h('b', {}, 'launch odds'), ` = logistic(${iss.intercept.toFixed(3)} ${oddsArithmetic}), fitted on ${whole(iss.records)} records;`),
      h('div', {}, h('b', {}, 'implied'), ' = value if launched × launch odds, rounded half up to the dollar;'),
      h('div', {}, h('b', {}, 'terms'),
        ` = ${keptValue === 'none' ? 'no value term' : keptValue} kept; ` +
        `${keptOdds === 'none' ? 'no odds term' : `odds ${keptOdds}`} kept. Rejected terms stay at ×1.`));

    return h('div', {},
      h('div', { class: 'view-head' }, h('h1', {}, 'The model'), h('span', { class: 'count' }, `${cal.model_version} · held out`)),
      h('p', { class: 'view-sub' },
        'One snapshot, one formula, no protocol named by hand. Each value term had to lower the held-out ' +
        'miss and each odds term had to lift Brier and AUC. Rejected terms are printed beside the kept ones.'),
      h('div', { class: 'validation-grid' },
        heldout,
        h('div', {},
          h('div', { class: 'panel' }, h('h2', {}, 'The formula ', h('b', {}, 'what every row runs')), formula),
          oddsPanel)),
      miss,
    );
  }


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
      h('p', { class: 'view-sub' },
        `Token-bearing records, by market cap: the pool the ` +
        `${whole(R.calibration.peer_count)} peers are drawn from — those reporting a market cap, ` +
        `less the exchanges and wrappers the model leaves out. None of them is on the board.`),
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
        Object.entries(by).map(([k,
          n]) => `${n} ${why[k] ?? k}`).join(', ') + '. The board holds every watchlist slug anyway, so a misread record can cost a place but never coverage.'),
      h('div', { class: 'board' }, h('table', { class: 'rows' }, head, body)));
  }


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
      facts([['protocols', whole(snap.protocol_count)], ['watchlist', whole(snap.watchlist_count)], ['floor', usd(snap.floor_usd)], ['model',
        R.model_version]]),
    );
    document.getElementById('colophon').textContent = `${whole(snap.protocol_count)} protocols in, ` +
      `${whole(board.length)} rows out · ${whole(R.live.length)} trading · ` +
      `${whole(R.set_aside.length)} set aside · ${R.model_version}`;
  }

  addEventListener('hashchange', paint);
  paint();
}
