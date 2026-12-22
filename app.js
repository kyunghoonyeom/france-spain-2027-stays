const STORAGE_PICKS_KEY = 'fs2027_portfolio_picks_v2';
const STORAGE_CHECKS_KEY = 'fs2027_checklist_v2';
const VIEWS = ['plan', 'stays', 'move', 'all'];

const AXES = [
  { key: 'senior', label: '수면·편의' },
  { key: 'logistics', label: '동선·주차' },
  { key: 'vibe', label: '감성·미식' },
  { key: 'budget', label: '예산·리스크' },
];

const CITY_SHORT = {
  barcelona: '바르셀로나',
  lyon: '리옹',
  marseille: '마르세유',
  avignon: '아비뇽',
  montpellier: '몽펠리에',
};

const esc = (str = '') =>
  String(str)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');

const avgScore = (s) => (s.senior + s.logistics + s.vibe + s.budget) / 4;

const normUrlKey = (url = '', name = '') => {
  const mAir = url.match(/airbnb\.[a-z.]+\/rooms\/(\d+)/i);
  if (mAir) return `airbnb:${mAir[1]}`;
  const mBook = url.match(/booking\.com\/hotel\/[a-z]{2}\/([^.?/]+)/i);
  if (mBook) return `booking:${mBook[1].toLowerCase()}`;
  return `name:${name.toLowerCase().replace(/[^a-z0-9가-힣]+/g, '')}`;
};

/** "2027.01.17 ~ 01.19 (2박)" → { range: "1/17 – 1/19", nights: "2박" } */
function parseDates(str = '') {
  const m = str.match(/\d{4}\.(\d{2})\.(\d{2})\s*~\s*(\d{2})\.(\d{2})\s*\(([^)]+)\)/);
  if (!m) return { range: str, nights: '' };
  return { range: `${+m[1]}/${+m[2]} – ${+m[3]}/${+m[4]}`, nights: m[5] };
}

const sourceLabel = (src) => (src === 'Airbnb MCP 실시간' ? 'Airbnb 실시간' : src);
const sourceTone = (src) =>
  src === 'Airbnb MCP 실시간' ? 'olive' : src === '신규 발굴' ? 'accent' : 'cobalt';

let debateData = null;
let transportData = null;
let locationsData = null;
let allStays = [];
const finalistLookup = new Map();
let currentPicks = {};
let activeCityId = 'barcelona';
let cityMap = null;
let cityTileLayer = null;
let cityMarkers = new Map();
const darkSchemeMQ = window.matchMedia('(prefers-color-scheme: dark)');

function loadSaved(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function saveState(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // ignore storage errors in private mode
  }
}

/* ---------------- shared bits ---------------- */

function scoreNum(value, { size = 'md', label = '종합', top = false } = {}) {
  const v = value.toFixed(1);
  const cls = ['score', size === 'lg' ? 'score-lg' : '', top ? 'is-top' : ''].filter(Boolean).join(' ');
  return `<span class="${cls}" role="img" aria-label="${label} ${v}점"><b>${v}</b><small>${label} / 100</small></span>`;
}

function axisBars(scores) {
  return `<ul class="axes">${AXES.map(
    (a) => `
      <li class="axis axis-${a.key}">
        <span class="axis-label">${a.label}</span>
        <span class="axis-track"><span class="axis-fill" style="width:${scores[a.key]}%"></span></span>
        <span class="axis-num">${Math.round(scores[a.key])}</span>
      </li>`
  ).join('')}</ul>`;
}

let toastTimer;
function toast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.add('is-on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('is-on'), 2600);
}

const getCity = (id) => debateData.cities.find((c) => c.id === id);
function getPick(cityId) {
  const city = getCity(cityId);
  return city.finalists.find((f) => f.id === currentPicks[cityId]) || city.finalists[0];
}

function setPick(cityId, id, { announce = false } = {}) {
  currentPicks[cityId] = id;
  saveState(STORAGE_PICKS_KEY, currentPicks);
  renderPlan();
  if (document.getElementById('city-panel').dataset.city === cityId) renderCityPanel(cityId);
  if (announce) {
    const f = getPick(cityId);
    toast(`${CITY_SHORT[cityId]} 숙소를 “${f.name}”(으)로 정했어요`);
  }
}

/* ---------------- VIEW: plan ---------------- */

function renderPlan() {
  // Preset radios reflect current picks
  let matched = null;
  for (const [key, preset] of Object.entries(debateData.meta.presets)) {
    if (debateData.cities.every((c) => currentPicks[c.id] === preset.picks[c.id])) matched = key;
  }
  document.querySelectorAll('input[name="preset"]').forEach((r) => {
    r.checked = r.value === matched;
  });

  // Itinerary
  const itin = document.getElementById('itinerary');
  itin.innerHTML = debateData.cities
    .map((city) => {
      const f = getPick(city.id);
      const { range, nights } = parseDates(city.dates);
      const others = city.finalists.length - 1;
      return `
      <li class="stop">
        <div class="stop-rail" aria-hidden="true"><span class="stop-num">${city.num}</span></div>
        <div class="stop-body">
          <div class="stop-head">
            <h3>${esc(city.name)}</h3>
            <span class="stop-date">${esc(range)}, ${esc(nights)}</span>
          </div>
          <article class="pick">
            <div class="pick-main">
              <p class="pick-meta">
                <span class="rank-pill r${f.rank}">${f.rank}위</span>
                <span>${esc(f.platform)}</span><span>${esc(f.type)}</span>
              </p>
              <h4>${esc(f.name)}</h4>
              <p class="pick-loc">${esc(f.location)}</p>
              ${f.livePrice ? `<p class="pick-price">${esc(f.livePrice)}</p>` : ''}
            </div>
            <div class="pick-score">${scoreNum(avgScore(f.scores))}</div>
            <div class="pick-actions">
              <a class="btn btn-primary" href="${esc(f.url)}" target="_blank" rel="noopener noreferrer">예약 페이지 <span class="ico ico-ext" aria-hidden="true"></span></a>
              <a class="btn btn-ghost" href="#stays/${esc(city.id)}">다른 후보 ${others}곳 비교</a>
            </div>
          </article>
          <p class="stop-alert" data-type="${esc(city.alertType)}"><span class="ico ico-${city.alertType === 'info' ? 'info' : 'alert'}" aria-hidden="true"></span><span>${esc(city.alert)}</span></p>
        </div>
      </li>`;
    })
    .join('');

  // Aggregate score
  const items = debateData.cities.map((c) => getPick(c.id));
  const mean = (fn) => items.reduce((acc, it) => acc + fn(it.scores), 0) / items.length;
  const overall = mean(avgScore);
  const axes = Object.fromEntries(AXES.map((a) => [a.key, mean((s) => s[a.key])]));
  const presetName = matched
    ? { balanced: 'A안 · 종합 1위 밸런스', value: 'C안 · 가성비 실측', safe: 'B안 · 안심·이색' }[matched]
    : '직접 구성한 조합';

  document.getElementById('plan-score').innerHTML = `
    <div class="score-top">
      ${scoreNum(overall, { size: 'lg', label: '평균' })}
      <div>
        <p class="score-kicker">13박 조합 평균</p>
        <p class="score-name">${presetName}</p>
      </div>
    </div>
    ${axisBars(axes)}`;
}

function renderChecklist() {
  const saved = loadSaved(STORAGE_CHECKS_KEY, {});
  const listEl = document.getElementById('prebooking-checklist');
  const items = debateData.meta.checklist;

  listEl.innerHTML = items
    .map(
      (c) => `
      <li>
        <label class="check">
          <input type="checkbox" data-chk-id="${esc(c.id)}" ${saved[c.id] ? 'checked' : ''} />
          <span>
            <em>${esc(c.city)}</em>
            ${esc(c.text)}
          </span>
        </label>
      </li>`
    )
    .join('');

  const update = () => {
    const done = items.filter((c) => saved[c.id]).length;
    const bar = document.getElementById('check-progress');
    bar.max = items.length;
    bar.value = done;
    document.getElementById('check-progress-label').textContent = `${done}/${items.length} 완료`;
  };
  update();

  listEl.addEventListener('change', (e) => {
    const input = e.target.closest('input[type="checkbox"]');
    if (!input) return;
    saved[input.dataset.chkId] = input.checked;
    saveState(STORAGE_CHECKS_KEY, saved);
    update();
  });
}

function renderDecisions() {
  document.getElementById('decisions').innerHTML = debateData.meta.decisions
    .map(
      (d) => `
      <article class="decision">
        <p class="decision-q">${esc(d.title)}</p>
        <h3>${esc(d.verdict)}</h3>
        <p>${esc(d.detail)}</p>
        <span class="decision-vote">${esc(d.vote)}</span>
      </article>`
    )
    .join('');
}

/* ---------------- VIEW: stays ---------------- */

function renderCritics() {
  document.getElementById('critics').innerHTML = debateData.meta.critics
    .map(
      (c) => `
      <div class="legend-item axis-${esc(c.id)}">
        <strong><span class="dot" aria-hidden="true"></span>${esc(c.name)}</strong>
        <p>${esc(c.role)}</p>
      </div>`
    )
    .join('');
}

function renderCitySwitch() {
  const el = document.getElementById('city-switch');
  el.innerHTML = debateData.cities
    .map((city) => {
      const { range } = parseDates(city.dates);
      return `
      <button type="button" role="tab" id="tab-${esc(city.id)}" data-city="${esc(city.id)}"
        aria-controls="city-panel" aria-selected="false" tabindex="-1">
        <span class="cs-num">${city.num}</span>
        <span class="cs-text"><strong>${esc(CITY_SHORT[city.id] || city.name)}</strong><small>${esc(range)}</small></span>
      </button>`;
    })
    .join('');

  const buttons = [...el.querySelectorAll('[role="tab"]')];
  el.addEventListener('click', (e) => {
    const btn = e.target.closest('[role="tab"]');
    if (btn) location.hash = `#stays/${btn.dataset.city}`;
  });
  el.addEventListener('keydown', (e) => {
    const idx = buttons.findIndex((b) => b.dataset.city === activeCityId);
    let next = null;
    if (e.key === 'ArrowRight') next = (idx + 1) % buttons.length;
    else if (e.key === 'ArrowLeft') next = (idx - 1 + buttons.length) % buttons.length;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = buttons.length - 1;
    if (next !== null) {
      e.preventDefault();
      history.replaceState(null, '', `#stays/${buttons[next].dataset.city}`);
      selectCity(buttons[next].dataset.city);
      buttons[next].focus();
    }
  });
}

function selectCity(cityId) {
  if (!getCity(cityId)) cityId = debateData.cities[0].id;
  activeCityId = cityId;
  document.querySelectorAll('#city-switch [role="tab"]').forEach((b) => {
    const on = b.dataset.city === cityId;
    b.setAttribute('aria-selected', String(on));
    b.tabIndex = on ? 0 : -1;
    if (on) b.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  });
  renderCityPanel(cityId);
}

function haversineKm(aLat, aLng, bLat, bLng) {
  const R = 6371;
  const rad = Math.PI / 180;
  const dLat = (bLat - aLat) * rad;
  const dLng = (bLng - aLng) * rad;
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(aLat * rad) * Math.cos(bLat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

function getTileUrl() {
  return 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
}

function fitCityBounds(cityId, includeOutliers = false) {
  if (!cityMap || !locationsData) return;
  const city = getCity(cityId);
  const lms = locationsData.landmarks?.[cityId] || [];
  const station = lms[0];
  const pts = [];

  for (const f of city.finalists) {
    const loc = locationsData.stays?.[f.name];
    if (!loc) continue;
    if (!includeOutliers && station && haversineKm(station.lat, station.lng, loc.lat, loc.lng) > 18) continue;
    pts.push([loc.lat, loc.lng]);
  }
  for (const lm of lms) {
    if (!includeOutliers && station && haversineKm(station.lat, station.lng, lm.lat, lm.lng) > 18) continue;
    pts.push([lm.lat, lm.lng]);
  }
  if (pts.length === 1) cityMap.setView(pts[0], 14);
  else if (pts.length > 1) cityMap.fitBounds(pts, { padding: [36, 36], maxZoom: 15 });
}

function makeStayPopup(city, f, loc) {
  const picked = currentPicks[city.id] === f.id;
  const gmapsUrl = `https://www.google.com/maps/search/?api=1&query=${loc.lat},${loc.lng}`;
  return `
    <div class="mpop">
      <p class="mpop-meta">
        <span class="rank-pill r${f.rank}">${f.rank}위</span>
        <span>${esc(f.platform)}</span>
        <span>${loc.precision === 'exact' ? '정확 위치' : '대략 위치'}</span>
      </p>
      <p class="mpop-title">${esc(f.name)}</p>
      <p class="mpop-loc">${esc(f.location)}</p>
      <p class="mpop-addr">${esc(loc.address)}</p>
      <div class="mpop-actions">
        <button type="button" class="btn btn-pick" data-map-pick="${esc(f.id)}" aria-pressed="${picked}">
          ${picked ? '내 일정에 담김' : '내 일정에 담기'}
        </button>
        <a class="btn btn-ghost" href="${esc(f.url)}" target="_blank" rel="noopener noreferrer">요금 보기</a>
        <a class="btn btn-ghost" href="${esc(gmapsUrl)}" target="_blank" rel="noopener noreferrer">Google 지도</a>
      </div>
    </div>`;
}

function renderCityMap(cityId) {
  const wrap = document.getElementById('city-map-el');
  if (!wrap || !locationsData || typeof L === 'undefined') return;

  if (cityMap) {
    cityMap.remove();
    cityMap = null;
    cityTileLayer = null;
  }
  cityMarkers = new Map();

  const city = getCity(cityId);
  cityMap = L.map(wrap, { scrollWheelZoom: false, zoomControl: true });
  cityTileLayer = L.tileLayer(getTileUrl(), {
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a>',
    maxZoom: 19,
  }).addTo(cityMap);

  const lms = locationsData.landmarks?.[cityId] || [];
  for (const lm of lms) {
    const icon = L.divIcon({
      className: '',
      html: `<div class="lm-pin${lm.kind === 'station' ? ' is-station' : ''}" title="${esc(lm.name)}"></div>`,
      iconSize: [12, 12],
      iconAnchor: [6, 6],
    });
    L.marker([lm.lat, lm.lng], { icon, zIndexOffset: -50 })
      .addTo(cityMap)
      .bindPopup(`<strong>${esc(lm.name)}</strong><br><span class="muted">${lm.kind === 'station' ? '주요 기차역' : '주요 명소'}</span>`);
  }

  for (const f of city.finalists) {
    const loc = locationsData.stays?.[f.name];
    if (!loc) continue;
    const picked = currentPicks[cityId] === f.id;
    const size = picked ? 32 : 28;
    const icon = L.divIcon({
      className: '',
      html: `<div class="stay-pin${picked ? ' is-picked' : ''}${loc.precision === 'approx' ? ' is-approx' : ''}">${f.rank}</div>`,
      iconSize: [size, size],
      iconAnchor: [size / 2, size / 2],
      popupAnchor: [0, -size / 2],
    });
    const marker = L.marker([loc.lat, loc.lng], { icon, zIndexOffset: picked ? 500 : 100 - f.rank })
      .addTo(cityMap)
      .bindPopup(() => makeStayPopup(city, f, loc));
    cityMarkers.set(f.id, marker);
  }

  fitCityBounds(cityId, false);
  setTimeout(() => cityMap && cityMap.invalidateSize(), 120);
}

function focusStayOnMap(stayId) {
  const marker = cityMarkers.get(stayId);
  if (!marker || !cityMap) return;
  document.querySelector('.map-card')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  cityMap.setView(marker.getLatLng(), Math.max(cityMap.getZoom(), 15), { animate: true });
  setTimeout(() => marker.openPopup(), 260);
}

function renderFinalistCard(city, f) {
  const picked = currentPicks[city.id] === f.id;
  const avg = avgScore(f.scores);
  const loc = locationsData?.stays?.[f.name];
  return `
    <article class="fcard${picked ? ' is-picked' : ''}" id="fcard-${esc(f.id)}">
      <div class="fcard-rank r${f.rank}" aria-label="${f.rank}위">${f.rank}</div>
      <div class="fcard-body">
        <p class="tags">
          <span class="tag tag-${sourceTone(f.source)}">${esc(sourceLabel(f.source))}</span>
          <span class="tag">${esc(f.platform)}</span><span class="tag">${esc(f.type)}</span>
          ${f.livePrice ? `<span class="tag tag-amber">${esc(f.livePrice)}</span>` : ''}
        </p>
        <h3>${esc(f.name)}</h3>
        <p class="fcard-loc">${esc(f.location)}</p>
        <p class="fcard-specs">${esc(f.specs)}</p>
        <p class="fcard-note"><strong>확인할 점</strong>${esc(f.checkNote)}</p>
      </div>
      <div class="fcard-score">
        <div class="fcard-score-top">${scoreNum(avg, { top: f.rank === 1 })}<span class="muted-num">${Math.round(avg * 4)}/400</span></div>
        ${axisBars(f.scores)}
      </div>
      <div class="fcard-actions">
        <button type="button" class="btn btn-pick" data-pick="${esc(f.id)}" aria-pressed="${picked}">
          ${picked ? '<span class="ico ico-check" aria-hidden="true"></span> 내 일정에 담김' : '내 일정에 담기'}
        </button>
        ${loc ? `<button type="button" class="btn btn-ghost" data-focus-map="${esc(f.id)}"><span class="ico ico-pin" aria-hidden="true"></span> 지도에서 보기</button>` : ''}
        <a class="btn btn-ghost" href="${esc(f.url)}" target="_blank" rel="noopener noreferrer">5인 요금 보기 <span class="ico ico-ext" aria-hidden="true"></span></a>
      </div>
    </article>`;
}

function renderCityPanel(cityId) {
  const city = getCity(cityId);
  const panel = document.getElementById('city-panel');
  panel.dataset.city = cityId;
  panel.setAttribute('aria-labelledby', `tab-${cityId}`);
  const { range, nights } = parseDates(city.dates);

  const lms = locationsData?.landmarks?.[cityId] || [];
  const station = lms[0];
  const hasOutlier =
    station &&
    city.finalists.some((f) => {
      const loc = locationsData?.stays?.[f.name];
      return loc && haversineKm(station.lat, station.lng, loc.lat, loc.lng) > 18;
    });

  panel.innerHTML = `
    <div class="city-intro">
      <div>
        <h2>${esc(city.name)}</h2>
        <p class="muted">${esc(range)}, ${esc(nights)}. 결선 ${city.finalists.length}곳</p>
      </div>
    </div>
    <p class="callout" data-type="${esc(city.alertType)}"><span class="ico ico-${city.alertType === 'info' ? 'info' : 'alert'}" aria-hidden="true"></span><span>${esc(city.alert)}</span></p>
    ${
      locationsData
        ? `<div class="map-card">
            <div class="map-bar">
              <div class="map-legend">
                <span><i class="mleg-dot is-picked"></i>내 일정</span>
                <span><i class="mleg-dot"></i>정확 위치</span>
                <span><i class="mleg-dot is-approx"></i>Airbnb 대략</span>
                <span><i class="mleg-dot is-lm"></i>역·명소</span>
              </div>
              <div class="map-actions">
                <button type="button" class="btn btn-ghost btn-sm" data-map-fit="main">중심 맞춤</button>
                ${hasOutlier ? '<button type="button" class="btn btn-ghost btn-sm" data-map-fit="all">전체 보기</button>' : ''}
              </div>
            </div>
            <div id="city-map-el" class="city-map" role="region" aria-label="${esc(city.name)} 결선 숙소 지도"></div>
          </div>`
        : ''
    }
    <div class="fcard-list">${city.finalists.map((f) => renderFinalistCard(city, f)).join('')}</div>
    <div class="more">
      <details>
        <summary>심사 토론 요약 <span class="count">${city.debate.length}</span></summary>
        <div class="more-body">
          ${city.debate
            .map((d) => `<div class="debate"><strong>${esc(d.title)}</strong><p>${esc(d.text)}</p></div>`)
            .join('')}
        </div>
      </details>
      <details>
        <summary>탈락·매진된 후보 <span class="count">${city.vetoes.length}</span></summary>
        <ul class="more-body veto-list">
          ${city.vetoes
            .map(
              (v) =>
                `<li><strong>${esc(v.name)}</strong> <span class="tag">${esc(sourceLabel(v.source))}</span><p>${esc(v.reason)}</p></li>`
            )
            .join('')}
        </ul>
      </details>
    </div>`;

  if (locationsData) renderCityMap(cityId);
}

/* ---------------- VIEW: move ---------------- */

function renderTransport() {
  const root = document.getElementById('transport-root');
  const data = transportData;
  if (!data) {
    root.innerHTML = '<p class="muted">교통 정보를 불러오지 못했습니다.</p>';
    return;
  }
  const v = data.vanVerdict;

  root.innerHTML = `
    <div class="stat-grid">
      ${data.summaryCards
        .map(
          (c) => `
        <div class="stat">
          <span class="stat-label">${esc(c.label)}</span>
          <strong>${esc(c.value)}</strong>
          <small>${esc(c.note)}</small>
        </div>`
        )
        .join('')}
    </div>

    <h2 class="sub-head">기차 <span>5인 총액 기준</span></h2>
    <div class="train-grid">
      ${data.trains
        .map(
          (t) => `
        <article class="train">
          <p class="tags"><span class="tag tag-${esc(t.badgeType || 'neutral')}">${esc(t.priority)}</span></p>
          <h3>${esc(t.route)}</h3>
          <p class="train-meta"><strong>${esc(t.times)}</strong> · ${esc(t.train)}</p>
          <p class="muted small">${esc(t.status)}</p>
          <ul class="fares">
            ${t.fares
              .map(
                (f) => `
              <li class="${f.name.includes('★') ? 'is-rec' : ''}">
                <div>
                  <strong>${esc(f.name.replace(/★.*/, '').trim())}</strong>
                  ${f.name.includes('★') ? `<span class="tag tag-olive">${esc(f.name.match(/★(.*)/)[1].trim())}</span>` : ''}
                  <small>${esc(f.rules)}</small>
                </div>
                <div class="fare-price"><strong>${esc(f.totalEur)}</strong><small>${esc(f.perPax)}</small></div>
              </li>`
              )
              .join('')}
          </ul>
          <p class="tip">${esc(t.tip)}</p>
          <a class="btn btn-ghost" href="${esc(t.url)}" target="_blank" rel="noopener noreferrer">공식 예매 페이지 <span class="ico ico-ext" aria-hidden="true"></span></a>
        </article>`
        )
        .join('')}
    </div>

    <h2 class="sub-head">9인승 자동 밴 <span>1/25 픽업 → 1/29 반납 · 편도</span></h2>
    <div class="verdict">
      <p class="verdict-kicker">추천</p>
      <h3>${esc(v.winner)}</h3>
      <div class="verdict-prices">
        <div><span>기본</span><strong>${esc(v.baseTotal)}</strong></div>
        <div><span>완전자차 포함</span><strong>${esc(v.fullCoverTotal)}</strong></div>
      </div>
      <p>${esc(v.reason)}</p>
    </div>
    <ul class="van-list">
      ${data.vans
        .map(
          (r) => `
        <li class="van${r.recommended ? ' is-rec' : ''}">
          <div class="van-main">
            <p class="van-route">${esc(r.route)}</p>
            <h3>${esc(r.supplier)}</h3>
            <p class="muted small">${esc(r.vehicle)}</p>
          </div>
          <dl class="van-facts">
            <div><dt>기본</dt><dd>${esc(r.baseEur)}</dd></div>
            <div><dt>완전자차</dt><dd>${esc(r.fullCoverEur)}</dd></div>
            <div><dt>편도 수수료</dt><dd>${esc(r.oneWay)}</dd></div>
          </dl>
          <p class="van-cover">${esc(r.coverage)}</p>
        </li>`
        )
        .join('')}
    </ul>
    <div class="row-between">
      <a class="btn btn-primary" href="${esc(data.discoverCarsUrl)}" target="_blank" rel="noopener noreferrer">DiscoverCars에서 조회 <span class="ico ico-ext" aria-hidden="true"></span></a>
      <small class="muted">2026-12-22 조회 기준 · 운전자 35세 · EUR</small>
    </div>
    <details class="more single">
      <summary>밴 예약 체크리스트 <span class="count">${data.vanChecklist.length}</span></summary>
      <ul class="more-body bullet">${data.vanChecklist.map((i) => `<li>${esc(i)}</li>`).join('')}</ul>
    </details>

    <h2 class="sub-head">상위 숙소 실측 <span>침대 · 1월 난방 · 규정</span></h2>
    <div class="deep-grid">
      ${data.stayDeepCheck
        .map(
          (s) => `
        <article class="deep">
          <p class="tags"><span class="tag tag-cobalt">${esc(s.city)}</span></p>
          <h3>${esc(s.name)}</h3>
          <p>${esc(s.details)}</p>
        </article>`
        )
        .join('')}
    </div>`;
}

/* ---------------- VIEW: all ---------------- */

function setupExplorer() {
  const $ = (id) => document.getElementById(id);
  const searchEl = $('filter-search');
  const cityEl = $('filter-city');
  const sourceEl = $('filter-source');
  const platformEl = $('filter-platform');
  const hideSoldoutEl = $('filter-hide-soldout');
  const noSofaEl = $('filter-no-sofa');
  const finalistsOnlyEl = $('filter-finalists-only');
  const countEl = $('result-count');
  const listEl = $('stays-list');

  const isSoldOut = (item) => {
    const p = item.price || '';
    return p.includes('예약 불가/매진') || p.includes('숙소 삭제됨');
  };

  function render() {
    const q = searchEl.value.trim().toLowerCase();
    const city = cityEl.value;
    const source = sourceEl.value;
    const platform = platformEl.value.toLowerCase();

    const filtered = allStays.filter((item) => {
      if (hideSoldoutEl.checked && isSoldOut(item)) return false;
      if (city !== 'all' && item.city !== city) return false;
      if (source !== 'all' && item.source !== source) return false;
      if (platform !== 'all' && !item.platform.toLowerCase().includes(platform)) return false;
      if (noSofaEl.checked && !item.sofa.includes('불필요')) return false;
      if (finalistsOnlyEl.checked && !finalistLookup.get(normUrlKey(item.url, item.name))) return false;
      if (q) {
        const hay = `${item.name} ${item.location} ${item.rooms} ${item.beds} ${item.notes} ${item.subtag} ${item.type} ${item.price}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    countEl.textContent = `${allStays.length}곳 중 ${filtered.length}곳`;

    if (!filtered.length) {
      listEl.innerHTML = `<li class="empty">조건에 맞는 숙소가 없어요. 필터를 줄여보세요.</li>`;
      return;
    }

    listEl.innerHTML = filtered
      .map((item) => {
        const fin = finalistLookup.get(normUrlKey(item.url, item.name));
        const soldOut = isSoldOut(item);
        const sofaTone = item.sofa.includes('불필요') ? 'olive' : item.sofa.includes('필수') ? 'danger' : 'neutral';
        const ratingPrice = [item.rating, item.price].filter((x) => x && !x.startsWith('미조회'));
        return `
        <li class="srow${soldOut ? ' is-soldout' : ''}">
          <div class="srow-main">
            <p class="tags">
              <span class="tag tag-city">${esc(CITY_SHORT[item.city] || item.city)}</span>
              ${fin ? `<span class="tag tag-olive">결선 ${fin.rank}위 · ${avgScore(fin.scores).toFixed(1)}</span>` : ''}
              ${soldOut ? '<span class="tag tag-danger">2027-01 매진·삭제</span>' : ''}
              ${item.subtag ? `<span class="tag tag-amber">${esc(item.subtag.replace('MCP ', ''))}</span>` : ''}
            </p>
            <h3>${esc(item.name)}</h3>
            <p class="srow-loc">${esc(item.location || '-')}</p>
          </div>
          <dl class="srow-facts">
            <div><dt>객실</dt><dd>${esc(item.rooms || '-')}</dd></div>
            <div><dt>침대</dt><dd>${esc(item.beds || '-')}</dd></div>
            <div><dt>소파베드</dt><dd><span class="tag tag-${sofaTone}">${esc(item.sofa || '확인 필요')}</span></dd></div>
            <div><dt>평점·요금</dt><dd>${ratingPrice.length ? ratingPrice.map(esc).join('<br>') : '링크에서 확인'}</dd></div>
          </dl>
          <p class="srow-notes">${esc(item.notes || '')}</p>
          <div class="srow-actions">
            <span class="srow-src">${esc(item.platform)} · ${esc(sourceLabel(item.source))}</span>
            ${item.url ? `<a class="btn btn-ghost btn-sm" href="${esc(item.url)}" target="_blank" rel="noopener noreferrer">열기 <span class="ico ico-ext" aria-hidden="true"></span><span class="sr-only"> ${esc(item.name)}</span></a>` : ''}
          </div>
        </li>`;
      })
      .join('');
  }

  for (const el of [searchEl, cityEl, sourceEl, platformEl, hideSoldoutEl, noSofaEl, finalistsOnlyEl]) {
    el.addEventListener(el.type === 'search' ? 'input' : 'change', render);
  }
  render();
}

/* ---------------- routing ---------------- */

function route() {
  const [rawView, arg] = location.hash.replace(/^#/, '').split('/');
  const view = VIEWS.includes(rawView) ? rawView : 'plan';

  const prev = document.querySelector('.view:not([hidden])');
  document.querySelectorAll('.view').forEach((v) => {
    v.hidden = v.dataset.view !== view;
  });
  document.querySelectorAll('[data-view-link]').forEach((a) => {
    if (a.dataset.viewLink === view) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });
  if (view === 'stays') selectCity(arg || activeCityId);
  if (prev?.dataset.view !== view) window.scrollTo({ top: 0, behavior: 'instant' });

  const titles = { plan: '내 일정', stays: '숙소 비교', move: '이동', all: '전체 숙소' };
  document.title = `${titles[view]} · 남프랑스·바르셀로나 13박 5인 숙소 플래너`;
}

/* ---------------- init ---------------- */

async function init() {
  const [debateRes, staysRes, transportRes, locRes] = await Promise.all([
    fetch('./data/debate.json'),
    fetch('./data/all_stays.json'),
    fetch('./data/transport.json'),
    fetch('./data/locations.json'),
  ]);
  debateData = await debateRes.json();
  allStays = await staysRes.json();
  transportData = transportRes.ok ? await transportRes.json() : null;
  locationsData = locRes.ok ? await locRes.json() : null;

  for (const city of debateData.cities) {
    for (const f of city.finalists) finalistLookup.set(normUrlKey(f.url, f.name), f);
  }

  const defaults = debateData.meta.presets.balanced.picks;
  currentPicks = loadSaved(STORAGE_PICKS_KEY, { ...defaults });
  for (const city of debateData.cities) {
    if (!city.finalists.some((f) => f.id === currentPicks[city.id])) currentPicks[city.id] = defaults[city.id];
  }

  renderPlan();
  renderChecklist();
  renderDecisions();
  renderCritics();
  renderCitySwitch();
  renderTransport();
  setupExplorer();

  document.getElementById('preset-group').addEventListener('change', (e) => {
    const preset = debateData.meta.presets[e.target.value];
    if (!preset) return;
    currentPicks = { ...preset.picks };
    saveState(STORAGE_PICKS_KEY, currentPicks);
    renderPlan();
  });

  document.getElementById('city-panel').addEventListener('click', (e) => {
    const pickBtn = e.target.closest('[data-pick], [data-map-pick]');
    if (pickBtn) {
      setPick(activeCityId, pickBtn.dataset.pick || pickBtn.dataset.mapPick, { announce: true });
      return;
    }
    const focusBtn = e.target.closest('[data-focus-map]');
    if (focusBtn) {
      focusStayOnMap(focusBtn.dataset.focusMap);
      return;
    }
    const fitBtn = e.target.closest('[data-map-fit]');
    if (fitBtn) {
      fitCityBounds(activeCityId, fitBtn.dataset.mapFit === 'all');
    }
  });

  darkSchemeMQ.addEventListener?.('change', () => {
    if (cityTileLayer) cityTileLayer.setUrl(getTileUrl());
  });

  window.addEventListener('hashchange', route);
  route();
}

init().catch((err) => {
  console.error(err);
  document.getElementById('main').innerHTML =
    '<div class="wrap view-head"><p>데이터를 불러오는 중 오류가 발생했습니다. 새로고침해 주세요.</p></div>';
});
