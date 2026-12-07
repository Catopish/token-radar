/* Token Radar — the page reads one data script and nothing else: no framework, no network, no build.
   Four views over the same board: the ranked rows, one protocol's detail with its arithmetic and farm
   plan, the model's own calibration, and the two sets the board keeps apart (tokens that already trade,
   records the rule sets aside). Every view is a hash route, so a screenshot names the state it shows. */

const R = window.RADAR;
const view = document.getElementById('view');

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
  ];

  const SORTS = [
    { key: 'rank', label: 'Implied value', by: (a, b) => a.rank - b.rank },
    { key: 'tvl', label: 'TVL', by: (a, b) => b.tvl_usd - a.tvl_usd },
    { key: 'change', label: '7-day change', by: (a, b) => (b.change_7d ?? -1e9) - (a.change_7d ?? -1e9) },
    { key: 'age', label: 'Youngest first', by: (a, b) => (a.age_days ?? 1e9) - (b.age_days ?? 1e9) },
    { key: 'name', label: 'Name', by: (a, b) => a.name.localeCompare(b.name) },
  ];

  const TITLES = {
    all: ['The board', 'Every pre-token protocol the rule keeps, ranked by what its record says a token would be worth.'],
    watchlist: ['The watchlist', 'The protocols the competition names, ranked by implied value like any other row.'],
    'below-floor': ['Below the floor', 'Records under the watchlist floor: the radar found these, the list does not name them.'],
    young: ['Under a year', 'Listed within the last year, where a token, if one comes, comes soonest: seasoning holds their value back.'],
    twins: ['TVL twins', 'Records whose TVL matches another to within a tenth of a per cent: the snapshot may count one position twice.'],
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
        onkeydown: (e) => { if (e.key === 'Enter') location.hash = `#/detail/${row.slug}`; } },
      h('td', { class: 'rank num' }, row.rank),
      h('td', {},
        h('div', { class: 'proto-name' }, row.name, ...pills(row, filterKey)),
        h('div', { class: 'proto-meta' }, row.category ?? 'unfiled', ' · ', h('span', { class: 'chain' }, row.chains.slice(0, 2).join(', ') || 'no chain'))),
      h('td', { class: 'num tvl' }, usd(row.tvl_usd)),
      h('td', { class: `num ${dirClass(row.change_7d)}` }, pct(row.change_7d)),
      h('td', { class: 'num' }, age(row.age_days)),
      h('td', { class: 'value' }, h('div', { class: 'value-line' }, h('span', { class: 'value-num' }, usd(row.implied_value_usd))), bar),
    );
  }

  function boardView(key) {
    const filter = FILTERS.find((f) => f.key === key) ?? FILTERS[0];
    const [title, sub] = TITLES[filter.key];
    const matching = board.filter(filter.keep);
    const state = { sort: 'rank', query: '' };

    const tbody = h('tbody', {});
    const count = h('span', { class: 'count' }, `${whole(matching.length)} rows`);

    function update() {
      const q = state.query.trim().toLowerCase();
      const rows = matching
        .filter((r) => q === '' || r.name.toLowerCase().includes(q) || (r.category ?? '').toLowerCase().includes(q) || r.chains.some((c) => c.toLowerCase().includes(q)))
        .sort(SORTS.find((s) => s.key === state.sort).by);
      tbody.replaceChildren(...(rows.length > 0 ? rows.map((r) => rowNode(r, filter.key)) : [h('tr', {}, h('td', { class: 'empty', colspan: 6 }, 'No protocol in this view matches that.'))]));
      count.textContent = `${whole(rows.length)}${rows.length === matching.length ? '' : ` of ${whole(matching.length)}`} rows`;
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
        h('th', {}, 'Rank'), h('th', {}, 'Protocol'), h('th', { class: 'num' }, 'TVL'),
        h('th', { class: 'num' }, '7 days'), h('th', { class: 'num' }, 'Listed'),
        h('th', { class: 'num' }, 'Implied value'))),
      tbody);

    update();

    return h('div', {},
      h('div', { class: 'view-head' }, h('h1', {}, title), count),
      h('p', { class: 'view-sub' }, sub),
      h('div', { class: 'controls' }, chips, h('div', { class: 'spacer' }), search, sort),
      strip(),
      h('div', { class: 'board', style: 'margin-top:14px' }, table));
  }

  /** The four numbers under the board: what the model read, before it read a row. */
  function strip() {
    const twins = board.filter((r) => r.tvl_twins.length > 0).length;
    const below = board.filter((r) => r.tvl_usd < snap.floor_usd).length;
    const cards = [
      ['Peers', whole(cal.peer_count), `trade at ${mlt(cal.global_multiple)} of TVL`, '#/model'],
      ['Market, 7 days', pct(cal.market_change_7d), `the median of ${whole(cal.market_count)} records`, '#/model'],
      ['Below the floor', whole(below), `found under ${usd(snap.floor_usd)}`, '#/filter/below-floor'],
      ['TVL twins', whole(twins), 'rows whose TVL matches another', '#/filter/twins'],
    ];
    return h('div', { class: 'strip' }, ...cards.map(([k, v, sub, href]) =>
      h('a', { href }, h('div', { class: 'k' }, k), h('div', { class: 'v' }, v), h('div', { class: 's' }, sub))));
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
    const cat = cal.categories.find((c) => c.category === row.category) ?? null;
    const base = Math.round(row.tvl_usd * m.peer_multiple);
    const side = m.growth_pct >= 0 ? 'ahead of' : 'behind';

    const ledger = h('ol', { class: 'ledger' },
      line('TVL', `${usd(row.tvl_usd)} × ${mlt(m.peer_multiple)}`, usd(base),
        cat === null
          ? `${row.category ?? 'its category'} has too few token-bearing peers to read alone, so the whole market's ${m.peer_count} peers stand in, at ${mlt(m.peer_multiple)}.`
          : `${m.peer_count} peers filed as ${row.category ?? 'unfiled'} trade at ${mlt(cat.median)} of TVL; read at ${mlt(m.peer_multiple)}.`),
      line('Growth', `${pct(row.change_7d)} against ${pct(m.market_change_7d)}`, usd(m.token_value_usd),
        `${Math.abs(m.growth_pct).toFixed(1)} points ${side} the market this week, at a ${model.growth_weight} weight: × ${m.growth_multiplier.toFixed(4)}.`),
      line('Seasoning', `${age(row.age_days)} listed, × ${m.seasoning.toFixed(4)}`, usd(row.implied_value_usd),
        `A listing earns full weight at ${model.seasoning_days} days: it holds ${Math.round(m.seasoning * 100)}% of it, never under ${Math.round(model.seasoning_floor * 100)}%.`, true));

    // The band the reading sits in: the middle half of the peers, and the median it is read from.
    const band = h('p', { class: 'note' },
      h('b', {}, 'Middle half: '),
      m.peer_low === m.peer_high
        ? 'its peers all trade at the same multiple, so there is no spread to show.'
        : m.peer_median === m.peer_multiple
          ? `the ${whole(m.peer_count)} peers it is read with trade between ${mlt(m.peer_low)} and ${mlt(m.peer_high)} of TVL, and their median ${mlt(m.peer_median)} is the multiple this row is read at.`
          : `the ${whole(m.peer_count)} peers it is read with trade between ${mlt(m.peer_low)} and ${mlt(m.peer_high)} of TVL; their median ${mlt(m.peer_median)} is the ${mlt(m.peer_multiple)} this row is read at once it is weighed against the market.`);

    const caveat = h('p', { class: 'note' },
      h('b', {}, 'A hypothesis: '),
      'the market\'s price for its kind, applied to its record. No pre-token protocol in this snapshot has launched, so nothing on this page is measured against an outcome.');

    const entry = (k, v, missing) => h('div', {}, h('dt', {}, k), h('dd', { class: missing ? 'none' : null }, v));
    const record = h('dl', { class: 'record' },
      entry('Market cap', row.mcap_usd === null ? 'none recorded' : usd(row.mcap_usd), row.mcap_usd === null),
      entry('Symbol', row.symbol ?? 'none recorded', row.symbol === null),
      entry('CoinGecko id', row.gecko_id ?? 'none recorded', row.gecko_id === null),
      entry('TVL', usd(row.tvl_usd), false),
      entry('7-day change', pct(row.change_7d), false),
      entry('Rank on the board', `#${row.rank} of ${board.length}`, false));

    const notes = [];
    if (row.tvl_twins.length > 0) {
      const others = row.tvl_twins.map((s) => board.find((r) => r.slug === s)?.name ?? s).join(', ');
      notes.push(h('p', { class: 'note' }, h('b', {}, 'TVL twin: '), `${others} carries the same TVL to within a tenth of a per cent. One position may be counted twice in this snapshot, so the two values read as one.`));
    }
    if (row.on_watchlist) notes.push(h('p', { class: 'note' }, h('b', {}, 'On the watchlist: '), 'no token, and not a wrapped or staked product of one that trades.'));
    else notes.push(h('p', { class: 'note' }, h('b', {}, 'Found, not named: '), `below the ${usd(snap.floor_usd)} floor the watchlist draws, and ranked like any other row.`));

    const plan = h('ol', { class: 'plan' }, ...row.farm_steps.map((step) => {
      const p = parts(step);
      return h('li', {}, h('p', {}, p.text), h('div', { class: 'terms' }, h('span', { class: 'cost', 'data-k': 'cost' }, p.cost), h('span', { 'data-k': 'time' }, p.time)));
    }));

    return h('div', {},
      h('a', { class: 'back', href: '#/board' }, '← the board'),
      h('div', { class: 'detail-head' },
        h('h1', {}, row.name, ...pills(row)),
        h('p', { class: 'detail-meta' }, `#${row.rank} · ${row.category ?? 'unfiled'} · `, h('span', { class: 'chain' }, row.chains.join(' · ') || 'no chain'), ` · listed ${row.listed_at ?? 'unknown'} · ${age(row.age_days)} old`)),
      h('div', { class: 'detail-grid' },
        h('div', {},
          h('div', { class: 'panel' }, h('h2', {}, 'The arithmetic ', h('b', {}, 'TVL × multiple × growth × seasoning')), ledger, band, caveat),
          h('div', { class: 'panel', style: 'margin-top:14px' }, h('h2', {}, 'What the record says ', h('b', {}, 'no token in any of three fields')), record, ...notes)),
        h('div', { class: 'panel' }, h('h2', {}, 'How to farm it ', h('b', {}, `${row.farm_steps.length} steps, then hold`)), plan)),
    );
  }

  /** One line of the arithmetic: what the figures do, the amount they give, and why the multiplier is what it is. */
  const line = (op, figures, amount, why, total = false) =>
    h('li', { class: total ? 'total' : null },
      h('div', { class: 'op' }, op, ' ', h('b', {}, figures), h('small', {}, why)),
      h('div', { class: 'amt' }, amount));

  // ---- the model ---------------------------------------------------------------------------------------

  function modelView() {
    const cats = h('table', { class: 'cats' },
      h('thead', {}, h('tr', {}, h('th', {}, 'Category'), h('th', { class: 'num' }, 'Peers'), h('th', { class: 'num' }, 'Median'), h('th', { class: 'num' }, 'Middle half'), h('th', { class: 'num' }, 'Read at'))),
      h('tbody', {},
        ...cal.categories.map((c) => h('tr', {}, h('td', {}, c.category ?? 'unfiled'), h('td', { class: 'num' }, c.peers), h('td', { class: 'num' }, mlt(c.median)), h('td', { class: 'num' }, `${mlt(c.low)} – ${mlt(c.high)}`), h('td', { class: 'num' }, mlt(c.multiple)))),
        h('tr', {}, h('td', { class: 'self' }, 'every category, at once'), h('td', { class: 'num' }, cal.peer_count), h('td', { class: 'num' }, mlt(cal.global_multiple)), h('td', { class: 'num' }, `${mlt(cal.global_low)} – ${mlt(cal.global_high)}`), h('td', { class: 'num' }, mlt(cal.global_multiple)))));

    const cohorts = h('div', {}, ...cal.cohorts.map((c) => h('div', { class: 'cohort' },
      h('span', { class: 'band' }, `${c.from_age_days}–${c.to_age_days === null ? 'up' : c.to_age_days}d`),
      h('span', { class: 'track' }, h('i', { style: `width:${Math.round((c.share ?? 0) * 100)}%` })),
      h('span', { class: 'share' }, `${c.pre_token}/${c.total}`))));

    const formula = h('div', { class: 'formula' },
      h('div', {}, h('b', {}, 'multiple'), ' = the median market cap / TVL of the category\'s peers, three at least;'),
      h('div', {}, 'fewer peers, and it is weighed against ', h('b', {}, `${model.min_peers} global ones`), ', held within ', h('b', {}, `${model.peer_bound}×`), ' of that median;'),
      h('div', {}, h('b', {}, 'growth'), ` = 1 + (7d − market's 7d) × ${model.growth_weight}, clamped to ${model.growth_floor}..${model.growth_cap};`),
      h('div', {}, h('b', {}, 'seasoning'), ` = ${model.seasoning_floor} + ${(1 - model.seasoning_floor).toFixed(1)} × min(age, ${model.seasoning_days}) / ${model.seasoning_days};`),
      h('div', {}, h('b', {}, 'middle half'), ' = its peers\' lower and upper quartile, run through the same chain: the band beside every value. Three peers put the quartiles at the two outer ones;'),
      h('div', {}, h('em', {}, 'implied'), ' = TVL × multiple × growth × seasoning, rounded half up to the dollar.'));

    const constants = h('dl', { class: 'constants' },
      h('dt', {}, 'model'), h('dd', {}, cal.model_version),
      h('dt', {}, 'peers read'), h('dd', {}, whole(cal.peer_count)),
      h('dt', {}, 'the market, 7 days'), h('dd', {}, `${pct(cal.market_change_7d)} (${whole(cal.market_count)} rows)`),
      h('dt', {}, 'a typical pre-token listing'), h('dd', {}, cal.typical_age_days === null ? 'unknown' : `${cal.typical_age_days} days`),
      h('dt', {}, 'fallback multiple'), h('dd', {}, mlt(cal.fallback_multiple)),
      h('dt', {}, 'growth weight'), h('dd', {}, String(model.growth_weight)),
      h('dt', {}, 'seasoning floor'), h('dd', {}, String(model.seasoning_floor)),
      h('dt', {}, 'seasoning, full weight at'), h('dd', {}, `${model.seasoning_days} days`));

    return h('div', {},
      h('div', { class: 'view-head' }, h('h1', {}, 'The model'), h('span', { class: 'count' }, cal.model_version)),
      h('p', { class: 'view-sub' }, 'One snapshot, one formula, no protocol named by hand. The multiple is the only figure a protocol inherits from others: everything after it is the record\'s own growth and age.'),
      h('div', { class: 'model-grid' },
        h('div', {},
          h('div', { class: 'panel' }, h('h2', {}, 'The multiple, by category ', h('b', {}, 'market cap per dollar of TVL')), cats),
          h('div', { class: 'panel', style: 'margin-top:16px' }, h('h2', {}, 'The formula ', h('b', {}, 'what every row runs')), formula)),
        h('div', {},
          h('div', { class: 'panel' }, h('h2', {}, 'Who has no token, by age ', h('b', {}, 'pre-token share of each cohort')), cohorts),
          h('div', { class: 'panel', style: 'margin-top:16px' }, h('h2', {}, 'The figures it read ', h('b', {}, 'from the snapshot alone')), constants))),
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
