/* =====================================================================
   우리 가족 남프랑스·바르셀로나 2027 · Offline-first PWA
   ===================================================================== */

const KEYS = {
  picks: 'fs2027_portfolio_picks_v2',
  checks: 'fs2027_checklist_v2',
  itinerary: 'fs2027_itinerary_v1',
  expenses: 'fs2027_expenses_v1',
  members: 'fs2027_members_v1',
  fx: 'fs2027_fx_v1',
  vouchers: 'fs2027_vouchers_v1',
  packing: 'fs2027_packing_v1',
  packingCustom: 'fs2027_packing_custom_v1',
};

const VIEWS = ['today', 'plan', 'stays', 'money', 'kit', 'all'];
const KIT_TABS = ['vouchers', 'phrases', 'packing', 'transport'];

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

const CITY_FIRST_DAY = { barcelona: 1, lyon: 3, marseille: 6, avignon: 9, montpellier: 12 };

const CAT_LABELS = {
  spot: '명소',
  food: '식사',
  move: '이동',
  stay: '숙소',
  check: '체크',
  shop: '쇼핑',
  etc: '기타',
};

const EXP_CAT_LABELS = {
  stay: '숙소',
  food: '식비',
  move: '교통·주유',
  spot: '입장·투어',
  shop: '쇼핑',
  etc: '기타',
};

const VOUCHER_KIND_LABELS = {
  stay: '숙소',
  train: '기차·항공',
  car: '렌터카',
  ticket: '입장권·보험',
};

const DEFAULT_MEMBERS = ['아빠', '엄마', '나', '가족4', '가족5'];
const DEFAULT_FX = 1500;

const esc = (str = '') =>
  String(str)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');

const uid = (prefix = 'id') => `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
const avgScore = (s) => (s.senior + s.logistics + s.vibe + s.budget) / 4;

const normUrlKey = (url = '', name = '') => {
  const mAir = url.match(/airbnb\.[a-z.]+\/rooms\/(\d+)/i);
  if (mAir) return `airbnb:${mAir[1]}`;
  const mBook = url.match(/booking\.com\/hotel\/[a-z]{2}\/([^.?/]+)/i);
  if (mBook) return `booking:${mBook[1].toLowerCase()}`;
  return `name:${name.toLowerCase().replace(/[^a-z0-9가-힣]+/g, '')}`;
};

function parseDates(str = '') {
  const m = str.match(/\d{4}\.(\d{2})\.(\d{2})\s*~\s*(\d{2})\.(\d{2})\s*\(([^)]+)\)/);
  if (!m) return { range: str, nights: '' };
  return { range: `${+m[1]}/${+m[2]} – ${+m[3]}/${+m[4]}`, nights: m[5] };
}

function haversineKm(aLat, aLng, bLat, bLng) {
  const R = 6371;
  const rad = Math.PI / 180;
  const dLat = (bLat - aLat) * rad;
  const dLng = (bLng - aLng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(aLat * rad) * Math.cos(bLat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

const sourceLabel = (src) => (src === 'Airbnb MCP 실시간' ? 'Airbnb 실시간' : src);
const sourceTone = (src) => (src === 'Airbnb MCP 실시간' ? 'olive' : src === '신규 발굴' ? 'accent' : 'cobalt');

const fmtEUR = (n) => `€${Number(n || 0).toLocaleString('ko-KR', { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 })}`;
const fmtKRW = (n) => `${Math.round(Number(n || 0)).toLocaleString('ko-KR')}원`;

/* ---------------- Global state ---------------- */

let debateData = null;
let transportData = null;
let locationsData = null;
let itineraryDefault = null;
let phrasesData = null;
let packingDefault = null;
let allStays = [];
const finalistLookup = new Map();

let currentPicks = {};
let itineraryState = {}; // { [dayNum]: item[] }
let expenses = [];
let members = [...DEFAULT_MEMBERS];
let fxRate = DEFAULT_FX;
let customVouchers = [];
let packingChecks = {};
let packingCustom = [];

let activeCityId = 'barcelona';
let activeDay = 1;
let activeKitTab = 'vouchers';
let activePhrase = null;

let cityMap = null;
let dayMap = null;

/* ---------------- Storage ---------------- */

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
    // ignore storage quota errors
  }
}

/* ---------------- Shared helpers ---------------- */

let toastTimer;
function toast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.add('is-on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('is-on'), 2600);
}

async function copyText(text, msg = '복사했어요') {
  try {
    await navigator.clipboard.writeText(text);
    toast(msg);
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    ta.remove();
    toast(msg);
  }
}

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

const getCity = (id) => debateData.cities.find((c) => c.id === id);
function getPick(cityId) {
  const city = getCity(cityId);
  return city.finalists.find((f) => f.id === currentPicks[cityId]) || city.finalists[0];
}

function getDayMeta(dayNum) {
  return itineraryDefault.days.find((d) => d.day === Number(dayNum)) || itineraryDefault.days[0];
}

function getDayItems(dayNum) {
  const saved = itineraryState[dayNum];
  if (Array.isArray(saved)) return saved;
  return getDayMeta(dayNum).items.map((x) => ({ ...x }));
}

function saveDayItems(dayNum, items) {
  itineraryState[dayNum] = items;
  saveState(KEYS.itinerary, itineraryState);
}

function resolveItemCoords(item, cityId) {
  if (item.isCityStay) {
    const f = getPick(cityId);
    const loc = locationsData?.stays?.[f.name];
    if (loc) return { lat: loc.lat, lng: loc.lng, label: f.name, address: loc.address, precision: loc.precision };
  }
  if (Number.isFinite(Number(item.lat)) && Number.isFinite(Number(item.lng)) && item.lat !== '' && item.lng !== '') {
    return { lat: Number(item.lat), lng: Number(item.lng), label: item.title, address: item.loc || '', precision: 'exact' };
  }
  return null;
}

function detectTripDay() {
  const today = new Date();
  const iso = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  const start = new Date('2027-01-17T00:00:00');
  const diffDays = Math.floor((new Date(`${iso}T00:00:00`) - start) / 86400000);
  if (diffDays < 0) return { mode: 'before', dDay: -diffDays, day: 1 };
  if (diffDays >= 14) return { mode: 'after', dDay: 0, day: 14 };
  return { mode: 'during', dDay: 0, day: diffDays + 1 };
}

function setPick(cityId, id, { announce = false } = {}) {
  currentPicks[cityId] = id;
  saveState(KEYS.picks, currentPicks);
  renderToday();
  renderPlanScore();
  if (document.getElementById('city-panel')?.dataset.city === cityId) renderCityPanel(cityId);
  if (!document.getElementById('view-plan').hidden) renderDayPanel(activeDay);
  if (activeKitTab === 'vouchers') renderVouchers();
  if (announce) {
    const f = getPick(cityId);
    toast(`${CITY_SHORT[cityId]} 숙소를 “${f.name}”(으)로 정했어요`);
  }
}

/* ---------------- VIEW: 오늘 ---------------- */

function renderToday() {
  const info = detectTripDay();
  const cdEl = document.getElementById('today-countdown');
  if (info.mode === 'before') {
    cdEl.innerHTML = `<strong>D-${info.dDay}</strong><span>출발 2027.01.17</span>`;
  } else if (info.mode === 'during') {
    cdEl.innerHTML = `<strong>Day ${info.day}</strong><span>여행 ${info.day}일차</span>`;
  } else {
    cdEl.innerHTML = `<strong>완료</strong><span>13박 14일 여행</span>`;
  }

  const dayMeta = getDayMeta(info.day);
  const city = getCity(dayMeta.cityId);
  const stay = getPick(dayMeta.cityId);
  const stayLoc = locationsData?.stays?.[stay.name];
  const gmaps = stayLoc ? `https://www.google.com/maps/search/?api=1&query=${stayLoc.lat},${stayLoc.lng}` : stay.url;
  const items = getDayItems(info.day);
  const nextMove = items.find((i) => i.cat === 'move');

  document.getElementById('today-root').innerHTML = `
    <article class="now-card">
      <div class="now-head">
        <span class="now-day-tag">${info.mode === 'before' ? '출발일 미리보기 · Day 1' : `Day ${info.day} · ${dayMeta.date.slice(5).replace('-', '/')}(${dayMeta.dow})`}</span>
        <span class="now-weather">${esc(dayMeta.weather)} · 일몰 ${esc(dayMeta.sunset)}</span>
      </div>
      <div>
        <h2 class="now-title">${esc(dayMeta.cityLabel)}</h2>
        ${nextMove ? `<p class="now-sub">주요 이동: <strong>${esc(nextMove.time)}</strong> ${esc(nextMove.title)}</p>` : ''}
      </div>
      <div class="now-stay-box">
        <span class="tag tag-olive" style="width:fit-content">선택 숙소 · ${esc(stay.platform)}</span>
        <strong>${esc(stay.name)}</strong>
        <p class="now-stay-addr">${esc(stayLoc?.address || stay.location)}</p>
        <div class="now-actions">
          <button type="button" class="btn btn-primary btn-sm" data-copy-addr="${esc(stayLoc?.address || stay.name)}"><span class="ico ico-copy" aria-hidden="true"></span> 주소 복사</button>
          <a class="btn btn-ghost btn-sm" href="${esc(gmaps)}" target="_blank" rel="noopener noreferrer"><span class="ico ico-pin" aria-hidden="true"></span> 길찾기</a>
          <a class="btn btn-ghost btn-sm" href="${esc(stay.url)}" target="_blank" rel="noopener noreferrer">예약 페이지 <span class="ico ico-ext" aria-hidden="true"></span></a>
        </div>
      </div>
    </article>

    <div class="quick-grid" aria-label="빠른 실행">
      <a class="quick-tile" href="#plan">
        <span class="ico ico-pin" aria-hidden="true"></span>
        <strong>일정 · 동선 지도</strong>
        <small>Day 1~14 편집 및 자동 정렬</small>
      </a>
      <a class="quick-tile" href="#kit/phrases">
        <span class="ico ico-info" aria-hidden="true"></span>
        <strong>현지어 큰 글씨</strong>
        <small>택시 · 주차 · 식당 · 응급</small>
      </a>
      <a class="quick-tile" href="#kit/vouchers">
        <span class="ico ico-lock" aria-hidden="true"></span>
        <strong>바우처 금고</strong>
        <small>예약번호 · 출입코드 오프라인</small>
      </a>
      <button type="button" class="quick-tile" id="quick-add-exp">
        <span class="ico ico-plus" aria-hidden="true"></span>
        <strong>지출 바로 기록</strong>
        <small>EUR/KRW 자동 환산 · 정산</small>
      </button>
    </div>`;

  const routeEl = document.getElementById('today-route');
  routeEl.innerHTML = debateData.cities
    .map((c) => {
      const f = getPick(c.id);
      const { range, nights } = parseDates(c.dates);
      return `
        <li>
          <a class="route-node" href="#plan/${CITY_FIRST_DAY[c.id]}">
            <span class="route-node-top"><span>${esc(range)}</span><span>${esc(nights)}</span></span>
            <strong>${esc(CITY_SHORT[c.id] || c.name)}</strong>
            <small>${esc(f.name)}</small>
          </a>
        </li>`;
    })
    .join('');

  document.getElementById('quick-add-exp')?.addEventListener('click', () => {
    location.hash = '#money';
    setTimeout(() => openExpenseDialog(), 80);
  });
}

function renderChecklist() {
  const saved = loadSaved(KEYS.checks, {});
  const list = debateData.meta.checklist;
  const ul = document.getElementById('prebooking-checklist');
  ul.innerHTML = list
    .map(
      (item) => `
      <li>
        <label class="check-item">
          <input type="checkbox" data-check="${esc(item.id)}" ${saved[item.id] ? 'checked' : ''} />
          <span><em class="check-cat">${esc(item.tag)}</em>${esc(item.text)}</span>
        </label>
      </li>`
    )
    .join('');

  const updateProgress = () => {
    const done = list.filter((it) => saved[it.id]).length;
    document.getElementById('check-progress').max = list.length;
    document.getElementById('check-progress').value = done;
    document.getElementById('check-progress-label').textContent = `${done}/${list.length} 완료`;
  };
  updateProgress();

  ul.onchange = (e) => {
    const cb = e.target.closest('[data-check]');
    if (!cb) return;
    saved[cb.dataset.check] = cb.checked;
    saveState(KEYS.checks, saved);
    updateProgress();
  };
}

function renderDecisions() {
  document.getElementById('decisions').innerHTML = debateData.meta.decisions
    .map(
      (d) => `
      <article class="decision">
        <span class="decision-vote">${esc(d.consensus)}</span>
        <p class="decision-q">${esc(d.topic)}</p>
        <h3>${esc(d.verdict)}</h3>
        <p>${esc(d.summary)}</p>
      </article>`
    )
    .join('');
}

/* ---------------- VIEW: 일정 (Day 1~14 + 동선 지도) ---------------- */

function renderDaySwitch() {
  const el = document.getElementById('day-switch');
  el.innerHTML = itineraryDefault.days
    .map(
      (d) => `
      <button type="button" class="day-pill" role="tab" data-day="${d.day}" aria-selected="${d.day === activeDay}">
        <strong>D${d.day}</strong>
        <span>${d.date.slice(5).replace('-', '/')} ${d.dow}</span>
      </button>`
    )
    .join('');

  el.onclick = (e) => {
    const btn = e.target.closest('[data-day]');
    if (!btn) return;
    activeDay = Number(btn.dataset.day);
    history.replaceState(null, '', `#plan/${activeDay}`);
    renderDayPanel(activeDay);
  };
}

function renderDayMap(dayNum, items) {
  const wrap = document.getElementById('day-map-el');
  const distEl = document.getElementById('day-route-dist');
  if (!wrap || typeof L === 'undefined') return;

  if (dayMap) {
    dayMap.remove();
    dayMap = null;
  }

  const meta = getDayMeta(dayNum);
  const pts = [];
  items.forEach((item, idx) => {
    const c = resolveItemCoords(item, meta.cityId);
    if (c) pts.push({ ...c, item, order: idx + 1 });
  });

  dayMap = L.map(wrap, { scrollWheelZoom: false, zoomControl: true });
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a>',
    maxZoom: 19,
  }).addTo(dayMap);

  let totalKm = 0;
  if (pts.length > 1) {
    const latlngs = pts.map((p) => [p.lat, p.lng]);
    for (let i = 1; i < pts.length; i++) {
      totalKm += haversineKm(pts[i - 1].lat, pts[i - 1].lng, pts[i].lat, pts[i].lng);
    }
    L.polyline(latlngs, { color: '#2a5687', weight: 3, opacity: 0.72, dashArray: '6 6' }).addTo(dayMap);
  }
  distEl.textContent = pts.length > 1 ? `직선 합계 약 ${totalKm.toFixed(1)}km` : `${pts.length}곳 표시`;

  pts.forEach((p) => {
    const isStay = p.item.cat === 'stay' || p.item.isCityStay;
    const isFixed = !!p.item.fixed;
    const cls = `stay-pin${isStay ? ' is-picked' : !isFixed ? ' is-approx' : ''}`;
    const size = isStay ? 32 : 28;
    const icon = L.divIcon({
      className: '',
      html: `<div class="${cls}">${p.order}</div>`,
      iconSize: [size, size],
      iconAnchor: [size / 2, size / 2],
      popupAnchor: [0, -size / 2],
    });
    const gmaps = `https://www.google.com/maps/search/?api=1&query=${p.lat},${p.lng}`;
    L.marker([p.lat, p.lng], { icon })
      .addTo(dayMap)
      .bindPopup(
        `<div class="mpop">
          <p class="mpop-meta"><span>${esc(p.item.time)}</span><span>${esc(CAT_LABELS[p.item.cat] || p.item.cat)}</span></p>
          <p class="mpop-title">${esc(p.label)}</p>
          ${p.address ? `<p class="mpop-loc">${esc(p.address)}</p>` : ''}
          <div class="mpop-actions"><a class="btn btn-ghost" href="${esc(gmaps)}" target="_blank" rel="noopener noreferrer">Google 지도</a></div>
        </div>`
      );
  });

  if (pts.length === 1) dayMap.setView([pts[0].lat, pts[0].lng], 14);
  else if (pts.length > 1) dayMap.fitBounds(pts.map((p) => [p.lat, p.lng]), { padding: [36, 36], maxZoom: 15 });
  else {
    const lm = locationsData?.landmarks?.[meta.cityId]?.[0];
    dayMap.setView(lm ? [lm.lat, lm.lng] : [43.9, 4.8], 13);
  }
  setTimeout(() => dayMap && dayMap.invalidateSize(), 120);
}

function renderDayPanel(dayNum) {
  activeDay = Number(dayNum);
  document.querySelectorAll('#day-switch [role="tab"]').forEach((b) => {
    const on = Number(b.dataset.day) === activeDay;
    b.setAttribute('aria-selected', String(on));
    if (on) b.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  });

  const meta = getDayMeta(activeDay);
  const items = getDayItems(activeDay);

  document.getElementById('day-meta').innerHTML = `
    <div>
      <h2>Day ${meta.day} · ${esc(meta.cityLabel)}</h2>
      <p>${meta.date} (${meta.dow}) · ${esc(meta.weather)} · 일몰 ${esc(meta.sunset)}</p>
    </div>`;

  const ul = document.getElementById('day-items');
  if (!items.length) {
    ul.innerHTML = `<li class="empty-state">등록된 일정이 없어요. 위에서 <strong>일정 추가</strong>를 눌러 보세요.</li>`;
  } else {
    ul.innerHTML = items
      .map((item, idx) => {
        const c = resolveItemCoords(item, meta.cityId);
        const gmaps = c ? `https://www.google.com/maps/search/?api=1&query=${c.lat},${c.lng}` : null;
        const stayName = item.isCityStay ? ` (${getPick(meta.cityId).name})` : '';
        return `
          <li class="tl-item">
            <span class="tl-time">${esc(item.time)}</span>
            <article class="tl-card${item.fixed ? ' is-fixed' : ''}${item.cat === 'stay' ? ' is-stay' : ''}">
              <div class="tl-head">
                <p class="tags" style="margin:0">
                  <span class="tag tag-${item.cat === 'stay' ? 'olive' : item.cat === 'move' ? 'accent' : 'cobalt'}">${esc(CAT_LABELS[item.cat] || item.cat)}</span>
                  ${item.fixed ? '<span class="tag"><span class="ico ico-lock" aria-hidden="true"></span> 고정</span>' : ''}
                </p>
              </div>
              <h3 class="tl-title">${esc(item.title)}</h3>
              <p class="tl-loc">${esc(item.loc || '')}${esc(stayName)}</p>
              ${item.memo ? `<p class="tl-memo">${esc(item.memo)}</p>` : ''}
              <div class="tl-actions">
                ${gmaps ? `<a class="btn btn-ghost btn-sm" href="${esc(gmaps)}" target="_blank" rel="noopener noreferrer"><span class="ico ico-pin" aria-hidden="true"></span> 길찾기</a>` : ''}
                <button type="button" class="btn-icon" data-tl-move="${idx}" data-dir="-1" aria-label="위로 이동" ${idx === 0 ? 'disabled' : ''}><span class="ico ico-up" aria-hidden="true"></span></button>
                <button type="button" class="btn-icon" data-tl-move="${idx}" data-dir="1" aria-label="아래로 이동" ${idx === items.length - 1 ? 'disabled' : ''}><span class="ico ico-down" aria-hidden="true"></span></button>
                <button type="button" class="btn-icon" data-tl-edit="${esc(item.id)}" aria-label="수정"><span class="ico ico-edit" aria-hidden="true"></span></button>
                <button type="button" class="btn-icon btn-danger-ghost" data-tl-del="${esc(item.id)}" aria-label="삭제"><span class="ico ico-trash" aria-hidden="true"></span></button>
              </div>
            </article>
          </li>`;
      })
      .join('');
  }

  renderDayMap(activeDay, items);
}

function sortDayRoute(dayNum) {
  const meta = getDayMeta(dayNum);
  const items = getDayItems(dayNum);
  const calcDist = (arr) => {
    let d = 0;
    let prev = null;
    for (const it of arr) {
      const c = resolveItemCoords(it, meta.cityId);
      if (c && prev) d += haversineKm(prev.lat, prev.lng, c.lat, c.lng);
      if (c) prev = c;
    }
    return d;
  };
  const before = calcDist(items);

  // Keep fixed slots anchored in place, reorder movable items by nearest-neighbor
  const movableIdx = [];
  const movable = [];
  items.forEach((it, i) => {
    if (!it.fixed && resolveItemCoords(it, meta.cityId)) {
      movableIdx.push(i);
      movable.push(it);
    }
  });
  if (movable.length < 2) {
    toast('정렬할 유동 일정(좌표 포함)이 2곳 이상 필요해요');
    return;
  }

  let anchor = null;
  for (const it of items) {
    const c = resolveItemCoords(it, meta.cityId);
    if (it.fixed && c) { anchor = c; break; }
  }
  const remaining = [...movable];
  const ordered = [];
  let cur = anchor || resolveItemCoords(remaining.shift(), meta.cityId);
  if (!anchor) ordered.push(movable[0]);

  while (remaining.length) {
    let bestI = 0;
    let bestD = Infinity;
    remaining.forEach((it, i) => {
      const c = resolveItemCoords(it, meta.cityId);
      const dist = haversineKm(cur.lat, cur.lng, c.lat, c.lng);
      if (dist < bestD) { bestD = dist; bestI = i; }
    });
    const next = remaining.splice(bestI, 1)[0];
    ordered.push(next);
    cur = resolveItemCoords(next, meta.cityId);
  }

  const nextItems = [...items];
  movableIdx.forEach((pos, k) => { nextItems[pos] = ordered[k]; });
  const after = calcDist(nextItems);
  saveDayItems(dayNum, nextItems);
  renderDayPanel(dayNum);
  const saved = before - after;
  toast(saved > 0.05 ? `동선을 정렬했어요 (약 ${saved.toFixed(1)}km 단축)` : '이미 가장 가까운 순서예요');
}

function openItemDialog(item = null) {
  const dlg = document.getElementById('dlg-item');
  const form = document.getElementById('form-item');
  form.reset();
  document.getElementById('dlg-item-title').textContent = item ? '일정 수정' : '일정 추가';
  form.elements.id.value = item?.id || '';
  form.elements.time.value = item?.time || '10:00';
  form.elements.cat.value = item?.cat || 'spot';
  form.elements.title.value = item?.title || '';
  form.elements.loc.value = item?.loc || '';
  form.elements.lat.value = item?.lat ?? '';
  form.elements.lng.value = item?.lng ?? '';
  form.elements.memo.value = item?.memo || '';
  form.elements.fixed.checked = !!item?.fixed;
  dlg.showModal();
}

/* ---------------- VIEW: 숙소 (조합 + 도시별 비교 + 42곳 지도) ---------------- */

function renderPlanScore() {
  const picks = debateData.cities.map((c) => getPick(c.id));
  const avg = (k) => picks.reduce((sum, f) => sum + f.scores[k], 0) / picks.length;
  const axisAvg = { senior: avg('senior'), logistics: avg('logistics'), vibe: avg('vibe'), budget: avg('budget') };
  const overall = avgScore(axisAvg);

  const matched = Object.entries(debateData.meta.presets).find(([, p]) =>
    debateData.cities.every((c) => p.picks[c.id] === currentPicks[c.id])
  )?.[0];
  document.querySelectorAll('input[name="preset"]').forEach((r) => {
    r.checked = r.value === matched;
  });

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
    ${axisBars(axisAvg)}`;
}

function renderCritics() {
  document.getElementById('critics').innerHTML = debateData.meta.critics
    .map(
      (c) => `
      <div class="critic">
        <span class="critic-dot" style="background:var(--c-${esc(c.id)})" aria-hidden="true"></span>
        <div><strong>${esc(c.name)}</strong><small>${esc(c.role)}</small><p>${esc(c.focus)}</p></div>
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

let cityMarkers = new Map();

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

function renderCityMap(cityId) {
  const wrap = document.getElementById('city-map-el');
  if (!wrap || !locationsData || typeof L === 'undefined') return;
  if (cityMap) {
    cityMap.remove();
    cityMap = null;
  }
  cityMarkers = new Map();

  const city = getCity(cityId);
  cityMap = L.map(wrap, { scrollWheelZoom: false, zoomControl: true });
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a>',
    maxZoom: 19,
  }).addTo(cityMap);

  for (const lm of locationsData.landmarks?.[cityId] || []) {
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
      .bindPopup(() => {
        const isPicked = currentPicks[city.id] === f.id;
        const gmaps = `https://www.google.com/maps/search/?api=1&query=${loc.lat},${loc.lng}`;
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
              <button type="button" class="btn btn-pick" data-map-pick="${esc(f.id)}" aria-pressed="${isPicked}">${isPicked ? '내 일정에 담김' : '내 일정에 담기'}</button>
              <a class="btn btn-ghost" href="${esc(f.url)}" target="_blank" rel="noopener noreferrer">요금 보기</a>
              <a class="btn btn-ghost" href="${esc(gmaps)}" target="_blank" rel="noopener noreferrer">Google 지도</a>
            </div>
          </div>`;
      });
    cityMarkers.set(f.id, marker);
  }
  fitCityBounds(cityId, false);
  setTimeout(() => cityMap && cityMap.invalidateSize(), 120);
}

function renderCityPanel(cityId) {
  const city = getCity(cityId);
  const panel = document.getElementById('city-panel');
  panel.dataset.city = cityId;
  panel.setAttribute('aria-labelledby', `tab-${cityId}`);
  const { range, nights } = parseDates(city.dates);
  const station = locationsData?.landmarks?.[cityId]?.[0];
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
    <div class="fcard-list">${city.finalists
      .map((f) => {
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
      })
      .join('')}</div>
    <div class="more">
      <details>
        <summary>심사 토론 요약 <span class="count">${city.debate.length}</span></summary>
        <div class="more-body">${city.debate.map((d) => `<div class="debate"><strong>${esc(d.title)}</strong><p>${esc(d.text)}</p></div>`).join('')}</div>
      </details>
      <details>
        <summary>탈락·매진된 후보 <span class="count">${city.vetoes.length}</span></summary>
        <ul class="more-body veto-list">${city.vetoes.map((v) => `<li><strong>${esc(v.name)}</strong> <span class="tag">${esc(sourceLabel(v.source))}</span><p>${esc(v.reason)}</p></li>`).join('')}</ul>
      </details>
    </div>`;

  if (locationsData) renderCityMap(cityId);
}

/* ---------------- VIEW: 가계부 (EUR/KRW + 최소 송금 정산) ---------------- */

const toEUR = (e) => (e.currency === 'KRW' ? Number(e.amount) / fxRate : Number(e.amount));

function computeSettlement() {
  const balances = Object.fromEntries(members.map((m) => [m, 0]));
  for (const e of expenses) {
    if (e.personal) continue;
    const eur = toEUR(e);
    if (balances[e.payer] !== undefined) balances[e.payer] += eur;
    const splits = (e.splitWith || members).filter((m) => balances[m] !== undefined);
    if (!splits.length) continue;
    const share = eur / splits.length;
    for (const m of splits) balances[m] -= share;
  }

  const debtors = [];
  const creditors = [];
  for (const [name, bal] of Object.entries(balances)) {
    if (bal < -0.01) debtors.push({ name, amt: -bal });
    else if (bal > 0.01) creditors.push({ name, amt: bal });
  }
  debtors.sort((a, b) => b.amt - a.amt);
  creditors.sort((a, b) => b.amt - a.amt);

  const transfers = [];
  let i = 0;
  let j = 0;
  while (i < debtors.length && j < creditors.length) {
    const pay = Math.min(debtors[i].amt, creditors[j].amt);
    if (pay > 0.01) transfers.push({ from: debtors[i].name, to: creditors[j].name, eur: pay });
    debtors[i].amt -= pay;
    creditors[j].amt -= pay;
    if (debtors[i].amt < 0.01) i++;
    if (creditors[j].amt < 0.01) j++;
  }
  return transfers;
}

function renderMoney() {
  const catFilter = document.getElementById('exp-filter-cat').value;
  const sharedTotalEur = expenses.filter((e) => !e.personal).reduce((s, e) => s + toEUR(e), 0);
  const allTotalEur = expenses.reduce((s, e) => s + toEUR(e), 0);
  const perPersonEur = members.length ? sharedTotalEur / members.length : 0;

  document.getElementById('money-summary').innerHTML = `
    <div class="stat-card"><span>공동 지출 합계</span><strong>${fmtEUR(sharedTotalEur)}</strong><small>${fmtKRW(sharedTotalEur * fxRate)}</small></div>
    <div class="stat-card"><span>1인당 평균 (공동)</span><strong>${fmtEUR(perPersonEur)}</strong><small>${fmtKRW(perPersonEur * fxRate)}</small></div>
    <div class="stat-card"><span>전체 기록</span><strong>${expenses.length}건</strong><small>개인 포함 ${fmtEUR(allTotalEur)}</small></div>`;

  const shown = expenses.filter((e) => !catFilter || e.cat === catFilter).slice().reverse();
  const ul = document.getElementById('expense-list');
  if (!shown.length) {
    ul.innerHTML = `<li class="empty-state">아직 기록된 지출이 없어요.<br><strong>지출 기록</strong>으로 추가하거나 <strong>예상 경비 담기</strong>로 시작해 보세요.</li>`;
  } else {
    ul.innerHTML = shown
      .map((e) => {
        const eur = toEUR(e);
        const krw = eur * fxRate;
        return `
          <li class="exp-row">
            <div>
              <p class="exp-title">${esc(e.title)} ${e.personal ? '<span class="tag">개인</span>' : ''}</p>
              <p class="exp-meta">
                <span>${esc(EXP_CAT_LABELS[e.cat] || e.cat)}</span>
                <span>${esc(e.date || '')}</span>
                <span>결제: ${esc(e.payer)}</span>
                ${e.personal ? '' : `<span>${(e.splitWith || members).length}명 분할</span>`}
              </p>
            </div>
            <div class="exp-amt">
              <strong>${e.currency === 'EUR' ? fmtEUR(e.amount) : fmtKRW(e.amount)}</strong>
              <small>${e.currency === 'EUR' ? fmtKRW(krw) : fmtEUR(eur)}</small>
            </div>
            <div class="exp-row-actions">
              <button type="button" class="btn-icon" data-exp-edit="${esc(e.id)}" aria-label="수정"><span class="ico ico-edit" aria-hidden="true"></span></button>
              <button type="button" class="btn-icon btn-danger-ghost" data-exp-del="${esc(e.id)}" aria-label="삭제"><span class="ico ico-trash" aria-hidden="true"></span></button>
            </div>
          </li>`;
      })
      .join('');
  }

  const transfers = computeSettlement();
  const settleEl = document.getElementById('settlement-result');
  if (!transfers.length) {
    settleEl.innerHTML = `<p class="muted" style="font-size:0.86rem">현재 주고받을 금액이 없어요.</p>`;
  } else {
    settleEl.innerHTML = `<ul class="settle-list">${transfers
      .map((t) => `<li class="settle-row"><span>${esc(t.from)} → ${esc(t.to)}</span><strong>${fmtEUR(t.eur)} (${fmtKRW(t.eur * fxRate)})</strong></li>`)
      .join('')}</ul>`;
  }

  document.getElementById('fx-rate-input').value = fxRate;
  document.getElementById('member-names').innerHTML = members
    .map((m, idx) => `<input type="text" data-member-idx="${idx}" value="${esc(m)}" aria-label="가족 ${idx + 1} 이름" maxlength="12" />`)
    .join('');
}

function openExpenseDialog(exp = null) {
  const dlg = document.getElementById('dlg-expense');
  const form = document.getElementById('form-expense');
  form.reset();
  document.getElementById('dlg-expense-title').textContent = exp ? '지출 수정' : '지출 기록';
  document.getElementById('exp-payer-select').innerHTML = members.map((m) => `<option value="${esc(m)}">${esc(m)}</option>`).join('');
  const splitSet = new Set(exp?.splitWith || members);
  document.getElementById('exp-split-checks').innerHTML = members
    .map((m) => `<label><input type="checkbox" name="split" value="${esc(m)}" ${splitSet.has(m) ? 'checked' : ''} /><span>${esc(m)}</span></label>`)
    .join('');

  form.elements.id.value = exp?.id || '';
  form.elements.title.value = exp?.title || '';
  form.elements.amount.value = exp?.amount ?? '';
  form.elements.currency.value = exp?.currency || 'EUR';
  form.elements.cat.value = exp?.cat || 'food';
  form.elements.date.value = exp?.date || '2027-01-17';
  form.elements.payer.value = exp?.payer || members[0];
  form.elements.personal.checked = !!exp?.personal;
  dlg.showModal();
}

/* ---------------- VIEW: 키트 ---------------- */

function selectKitTab(tab) {
  if (!KIT_TABS.includes(tab)) tab = 'vouchers';
  activeKitTab = tab;
  document.querySelectorAll('[data-kit-tab]').forEach((b) => {
    b.setAttribute('aria-selected', String(b.dataset.kitTab === tab));
  });
  KIT_TABS.forEach((t) => {
    document.getElementById(`kit-${t}`).hidden = t !== tab;
  });
  if (tab === 'vouchers') renderVouchers();
  if (tab === 'phrases') renderPhrases();
  if (tab === 'packing') renderPacking();
  if (tab === 'transport') renderTransportKit();
}

function renderVouchers() {
  const el = document.getElementById('kit-vouchers');
  const autoStays = debateData.cities.map((c) => {
    const f = getPick(c.id);
    const loc = locationsData?.stays?.[f.name];
    return {
      id: `auto-${c.id}`,
      auto: true,
      kind: 'stay',
      title: `${CITY_SHORT[c.id]} · ${f.name}`,
      ref: `${c.dates.split(' (')[0]}`,
      address: loc?.address || f.location,
      note: f.checkNote,
      url: f.url,
    };
  });

  el.innerHTML = `
    <div class="panel-head">
      <div>
        <h2>선택 숙소 &amp; 내 바우처</h2>
        <p class="muted" style="font-size:0.84rem">기차 PNR, 렌터카 예약번호, 숙소 비밀번호를 저장해 두면 오프라인에서도 바로 열려요.</p>
      </div>
      <button type="button" class="btn btn-primary btn-sm" id="btn-add-voucher"><span class="ico ico-plus" aria-hidden="true"></span> 바우처 추가</button>
    </div>
    <div class="voucher-grid">
      ${[...customVouchers, ...autoStays]
        .map(
          (v) => `
          <article class="vcard">
            <p class="tags" style="margin:0"><span class="tag tag-${v.auto ? 'olive' : 'accent'}">${v.auto ? '선택 숙소' : esc(VOUCHER_KIND_LABELS[v.kind] || v.kind)}</span></p>
            <h3>${esc(v.title)}</h3>
            ${v.ref ? `<span class="vcard-ref">${esc(v.ref)}</span>` : ''}
            ${v.address ? `<p class="vcard-addr">${esc(v.address)}</p>` : ''}
            ${v.note ? `<p class="vcard-note">${esc(v.note)}</p>` : ''}
            <div class="vcard-actions">
              ${v.address ? `<button type="button" class="btn btn-ghost" data-copy-addr="${esc(v.address)}"><span class="ico ico-copy" aria-hidden="true"></span> 주소</button>` : ''}
              ${!v.auto && v.ref ? `<button type="button" class="btn btn-ghost" data-copy-addr="${esc(v.ref)}"><span class="ico ico-copy" aria-hidden="true"></span> 번호</button>` : ''}
              ${v.url ? `<a class="btn btn-ghost" href="${esc(v.url)}" target="_blank" rel="noopener noreferrer">열기 <span class="ico ico-ext" aria-hidden="true"></span></a>` : ''}
              ${!v.auto ? `<button type="button" class="btn-icon" data-v-edit="${esc(v.id)}" aria-label="수정"><span class="ico ico-edit" aria-hidden="true"></span></button><button type="button" class="btn-icon btn-danger-ghost" data-v-del="${esc(v.id)}" aria-label="삭제"><span class="ico ico-trash" aria-hidden="true"></span></button>` : ''}
            </div>
          </article>`
        )
        .join('')}
    </div>`;

  document.getElementById('btn-add-voucher').onclick = () => openVoucherDialog();
}

function openVoucherDialog(v = null) {
  const form = document.getElementById('form-voucher');
  form.reset();
  form.elements.id.value = v?.id || '';
  form.elements.kind.value = v?.kind || 'train';
  form.elements.ref.value = v?.ref || '';
  form.elements.title.value = v?.title || '';
  form.elements.address.value = v?.address || '';
  form.elements.note.value = v?.note || '';
  document.getElementById('dlg-voucher').showModal();
}

function renderPhrases() {
  const el = document.getElementById('kit-phrases');
  el.innerHTML = phrasesData.categories
    .map(
      (cat, ci) => `
      <div class="block-head" style="margin-top:${ci === 0 ? '0' : '1.75rem'}">
        <h2>${esc(cat.label)}</h2>
      </div>
      <div class="phrase-grid">
        ${cat.cards
          .map(
            (card, ki) => `
            <button type="button" class="phrase-card" data-phrase="${ci}:${ki}">
              <h3>${esc(card.title)}</h3>
              <p>FR: ${esc(card.fr)}</p>
              <p>ES: ${esc(card.es)}</p>
              <small>눌러서 큰 글씨로 보여주기</small>
            </button>`
          )
          .join('')}
      </div>`
    )
    .join('');
}

function openPhraseBig(ci, ki) {
  const card = phrasesData.categories[ci]?.cards[ki];
  if (!card) return;
  activePhrase = card;
  document.getElementById('dlg-phrase-title').textContent = card.title;
  document.getElementById('phrase-big-content').innerHTML = `
    <div class="phrase-big-block">
      <span>프랑스어 (FR)</span>
      <p>${esc(card.fr)}</p>
      <small>${esc(card.frPron)}</small>
    </div>
    <div class="phrase-big-block">
      <span>스페인어 (ES)</span>
      <p>${esc(card.es)}</p>
      <small>${esc(card.esPron)}</small>
    </div>`;
  document.getElementById('dlg-phrase').showModal();
}

function renderPacking() {
  const el = document.getElementById('kit-packing');
  const groups = [
    ...packingDefault.groups,
    ...(packingCustom.length ? [{ id: 'custom', title: '직접 추가한 준비물', items: packingCustom }] : []),
  ];
  const allItems = groups.flatMap((g) => g.items);
  const doneCount = allItems.filter((it) => packingChecks[it.id]).length;

  el.innerHTML = `
    <div class="panel">
      <div class="panel-head">
        <h2>짐 싸기 진행률</h2>
        <span class="muted-num">${doneCount}/${allItems.length} 완료</span>
      </div>
      <progress max="${allItems.length || 1}" value="${doneCount}"></progress>
      <form id="form-pack-add" class="pack-add">
        <input type="text" id="pack-add-input" placeholder="준비물 추가 (예: 휴대용 커피포트)…" maxlength="50" />
        <button type="submit" class="btn btn-primary btn-sm">추가</button>
      </form>
    </div>
    <div class="pack-grid">
      ${groups
        .map(
          (g) => `
          <div class="panel">
            <div class="panel-head"><h2>${esc(g.title)}</h2></div>
            <ul class="checklist">
              ${g.items
                .map(
                  (it) => `
                  <li>
                    <label class="check-item">
                      <input type="checkbox" data-pack="${esc(it.id)}" ${packingChecks[it.id] ? 'checked' : ''} />
                      <span>${esc(it.text)}</span>
                    </label>
                  </li>`
                )
                .join('')}
            </ul>
          </div>`
        )
        .join('')}
    </div>`;

  document.getElementById('form-pack-add').onsubmit = (e) => {
    e.preventDefault();
    const inp = document.getElementById('pack-add-input');
    const txt = inp.value.trim();
    if (!txt) return;
    packingCustom.push({ id: uid('pkc'), text: txt });
    saveState(KEYS.packingCustom, packingCustom);
    renderPacking();
  };
}

function renderTransportKit() {
  const root = document.getElementById('kit-transport');
  const data = transportData;
  const v = data?.vanVerdict;

  root.innerHTML = `
    <div class="block-head" style="margin-top:0"><h2>긴급 연락처</h2></div>
    <div class="emergency-grid">
      <a class="em-card" href="tel:112"><div><strong>유럽 통합 긴급번호</strong><small>경찰 · 구급 · 소방 · 112</small></div><span class="ico ico-phone" aria-hidden="true"></span></a>
      <a class="em-card" href="tel:+82232100404"><div><strong>외교부 영사콜센터</strong><small>+82-2-3210-0404 (24시간)</small></div><span class="ico ico-phone" aria-hidden="true"></span></a>
      <a class="em-card" href="tel:+33147530101"><div><strong>주프랑스 한국대사관</strong><small>+33-1-4753-0101 (파리)</small></div><span class="ico ico-phone" aria-hidden="true"></span></a>
      <a class="em-card" href="tel:+34913532000"><div><strong>주스페인 한국대사관</strong><small>+34-91-353-2000 (마드리드)</small></div><span class="ico ico-phone" aria-hidden="true"></span></a>
    </div>

    <div class="panel" style="margin-bottom:1.5rem">
      <div class="panel-head"><h2>가족 공유 · 백업</h2></div>
      <p class="muted" style="font-size:0.84rem">이 앱은 서버 없이 기기에 저장됩니다. 아래 버튼으로 JSON 파일을 내보내 카톡으로 보내면 다른 가족 폰에 그대로 불러올 수 있어요.</p>
      <div class="backup-bar">
        <button type="button" class="btn btn-primary btn-sm" id="btn-export-json">데이터 내보내기 (JSON)</button>
        <label class="btn btn-ghost btn-sm" style="cursor:pointer">
          데이터 가져오기
          <input type="file" id="input-import-json" accept="application/json" hidden />
        </label>
        <button type="button" class="btn btn-ghost btn-sm" id="btn-copy-summary">일정 요약 복사</button>
      </div>
    </div>

    ${
      data
        ? `<div class="stat-strip">${data.summaryCards
            .map(
              (c) => `
              <div class="stat">
                <span class="stat-label">${esc(c.label)}</span>
                <strong class="stat-value">${esc(c.value)}</strong>
                <span class="stat-sub">${esc(c.sub)}</span>
              </div>`
            )
            .join('')}</div>
          <h2 class="sub-head">구간별 기차 <span>성인 5명 기준</span></h2>
          <div class="train-list">${data.trains
            .map(
              (t) => `
              <article class="panel train">
                <div class="train-body">
                  <h3>${esc(t.route)}</h3>
                  <p class="train-meta"><strong>${esc(t.times)}</strong> · ${esc(t.train)}</p>
                  <p class="train-note">${esc(t.note)}</p>
                </div>
                <div class="train-fares">${t.fares
                  .map(
                    (f) => `
                    <div class="fare">
                      <span class="fare-label">${esc(f.label)}</span>
                      <div class="fare-price"><strong>${esc(f.total)}</strong><small>${esc(f.perPerson)}</small></div>
                    </div>`
                  )
                  .join('')}</div>
                <div class="train-foot">
                  <span class="tag tag-cobalt">${esc(t.status)}</span>
                  <a class="btn btn-ghost btn-sm" href="${esc(t.url)}" target="_blank" rel="noopener noreferrer">공식 예매 <span class="ico ico-ext" aria-hidden="true"></span></a>
                </div>
              </article>`
            )
            .join('')}</div>
          <h2 class="sub-head">9인승 자동 밴 <span>1/25 픽업 → 1/29 반납 · 편도</span></h2>
          <article class="verdict">
            <span class="tag tag-olive">추천 결론</span>
            <h3>${esc(v.winner)}</h3>
            <div class="verdict-prices">
              <div><span>기본가</span><strong>${esc(v.baseTotal)}</strong></div>
              <div><span>완전자차 포함</span><strong>${esc(v.fullCoverTotal)}</strong></div>
            </div>
            <p>${esc(v.reason)}</p>
            <a class="btn btn-primary btn-sm" href="${esc(data.discoverCarsUrl)}" target="_blank" rel="noopener noreferrer">DiscoverCars 조회 <span class="ico ico-ext" aria-hidden="true"></span></a>
          </article>`
        : ''
    }`;

  document.getElementById('btn-export-json').onclick = () => {
    const dump = {
      version: 1,
      exportedAt: new Date().toISOString(),
      picks: currentPicks,
      checks: loadSaved(KEYS.checks, {}),
      itinerary: itineraryState,
      expenses,
      members,
      fxRate,
      customVouchers,
      packingChecks,
      packingCustom,
    };
    const blob = new Blob([JSON.stringify(dump, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `fs2027-family-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
    toast('백업 파일을 저장했어요');
  };

  document.getElementById('input-import-json').onchange = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const data = JSON.parse(await file.text());
      if (data.picks) { currentPicks = data.picks; saveState(KEYS.picks, currentPicks); }
      if (data.checks) saveState(KEYS.checks, data.checks);
      if (data.itinerary) { itineraryState = data.itinerary; saveState(KEYS.itinerary, itineraryState); }
      if (Array.isArray(data.expenses)) { expenses = data.expenses; saveState(KEYS.expenses, expenses); }
      if (Array.isArray(data.members)) { members = data.members; saveState(KEYS.members, members); }
      if (Number(data.fxRate)) { fxRate = Number(data.fxRate); saveState(KEYS.fx, fxRate); }
      if (Array.isArray(data.customVouchers)) { customVouchers = data.customVouchers; saveState(KEYS.vouchers, customVouchers); }
      if (data.packingChecks) { packingChecks = data.packingChecks; saveState(KEYS.packing, packingChecks); }
      if (Array.isArray(data.packingCustom)) { packingCustom = data.packingCustom; saveState(KEYS.packingCustom, packingCustom); }
      renderToday(); renderChecklist(); renderPlanScore(); renderDayPanel(activeDay); renderMoney(); renderVouchers();
      toast('백업 데이터를 불러왔어요');
    } catch {
      toast('올바른 JSON 백업 파일이 아니에요');
    }
    e.target.value = '';
  };

  document.getElementById('btn-copy-summary').onclick = () => {
    const lines = ['[남프랑스·바르셀로나 2027 가족 여행 요약]'];
    debateData.cities.forEach((c) => {
      const f = getPick(c.id);
      lines.push(`- ${CITY_SHORT[c.id]} (${c.dates.split(' (')[0]}): ${f.name}`);
    });
    const t = computeSettlement();
    if (t.length) {
      lines.push('\n[정산 요약]');
      t.forEach((x) => lines.push(`- ${x.from} → ${x.to}: ${fmtEUR(x.eur)} (${fmtKRW(x.eur * fxRate)})`));
    }
    copyText(lines.join('\n'), '일정·정산 요약을 복사했어요');
  };
}

/* ---------------- VIEW: 전체 숙소 (190곳 탐색기) ---------------- */

function setupExplorer() {
  const qEl = document.getElementById('filter-search');
  const cityEl = document.getElementById('filter-city');
  const platEl = document.getElementById('filter-platform');
  const srcEl = document.getElementById('filter-source');
  const finEl = document.getElementById('filter-finalists-only');
  const sofaEl = document.getElementById('filter-no-sofa');
  const soldEl = document.getElementById('filter-hide-soldout');
  const countEl = document.getElementById('result-count');
  const listEl = document.getElementById('stays-list');

  const render = () => {
    const q = qEl.value.trim().toLowerCase();
    const filtered = allStays.filter((item) => {
      const fin = finalistLookup.get(normUrlKey(item.url, item.name));
      const soldout = (item.notes || '').includes('매진');
      if (soldEl.checked && soldout) return false;
      if (finEl.checked && !fin) return false;
      if (sofaEl.checked && item.sofa && !/없음|불필요|X|NO/i.test(item.sofa)) return false;
      if (cityEl.value && !(item.city || '').includes(cityEl.value)) return false;
      if (platEl.value && item.platform !== platEl.value) return false;
      if (srcEl.value && item.source !== srcEl.value) return false;
      if (q) {
        const hay = `${item.name} ${item.city} ${item.location} ${item.type} ${item.notes} ${item.beds}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    countEl.textContent = `${allStays.length}곳 중 ${filtered.length}곳`;
    if (!filtered.length) {
      listEl.innerHTML = `<p class="empty-state">조건에 맞는 숙소가 없어요. 검색어나 필터를 조정해 보세요.</p>`;
      return;
    }
    listEl.innerHTML = filtered
      .map((item) => {
        const fin = finalistLookup.get(normUrlKey(item.url, item.name));
        const soldout = (item.notes || '').includes('매진');
        return `
          <article class="srow${soldout ? ' is-soldout' : ''}">
            <div class="srow-main">
              <p class="tags">
                <span class="tag tag-city">${esc(item.city)}</span>
                ${fin ? `<span class="tag tag-olive">결선 ${fin.rank}위 · ${avgScore(fin.scores).toFixed(1)}</span>` : ''}
                ${soldout ? '<span class="tag tag-danger">매진</span>' : ''}
              </p>
              <h3>${esc(item.name)}</h3>
              <p class="srow-loc">${esc(item.location)}</p>
              <p class="srow-meta">${[item.type, item.rooms, item.beds].filter(Boolean).map(esc).join(' · ')}</p>
              ${item.notes ? `<p class="srow-note">${esc(item.notes)}</p>` : ''}
            </div>
            <div class="srow-side">
              <strong>${esc(item.price || '요금 확인')}</strong>
              <span class="srow-src">${esc(item.platform)} · ${esc(sourceLabel(item.source))}</span>
              ${item.url ? `<a class="btn btn-ghost btn-sm" href="${esc(item.url)}" target="_blank" rel="noopener noreferrer">열기 <span class="ico ico-ext" aria-hidden="true"></span></a>` : ''}
            </div>
          </article>`;
      })
      .join('');
  };

  [qEl, cityEl, platEl, srcEl, finEl, sofaEl, soldEl].forEach((el) => {
    el.addEventListener(el.type === 'search' ? 'input' : 'change', render);
  });
  render();
}

/* ---------------- Router ---------------- */

function route() {
  const raw = location.hash.replace(/^#/, '') || 'today';
  let [rawView, arg] = raw.split('/');
  if (rawView === 'move') { rawView = 'kit'; arg = 'transport'; }
  const view = VIEWS.includes(rawView) ? rawView : 'today';

  const prev = document.querySelector('.view:not([hidden])');
  document.querySelectorAll('.view').forEach((v) => { v.hidden = v.dataset.view !== view; });
  document.querySelectorAll('[data-view-link]').forEach((a) => {
    const active = a.dataset.viewLink === (view === 'all' ? 'stays' : view);
    if (active) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });

  if (view === 'today') renderToday();
  if (view === 'plan') {
    const d = Number(arg);
    renderDayPanel(d >= 1 && d <= 14 ? d : activeDay);
  }
  if (view === 'stays') {
    renderPlanScore();
    selectCity(arg || activeCityId);
  }
  if (view === 'money') renderMoney();
  if (view === 'kit') selectKitTab(arg || activeKitTab);

  if (prev?.dataset.view !== view) window.scrollTo({ top: 0, behavior: 'instant' });
  const titles = { today: '오늘', plan: '일정', stays: '숙소', money: '가계부', kit: '키트', all: '전체 숙소' };
  document.title = `${titles[view]} · 우리 가족 남프랑스·바르셀로나 2027`;
}

/* ---------------- Init ---------------- */

async function init() {
  const [debateRes, staysRes, transportRes, locRes, itinRes, phrRes, packRes] = await Promise.all([
    fetch('./data/debate.json'),
    fetch('./data/all_stays.json'),
    fetch('./data/transport.json'),
    fetch('./data/locations.json'),
    fetch('./data/itinerary_default.json'),
    fetch('./data/phrases.json'),
    fetch('./data/packing_default.json'),
  ]);
  debateData = await debateRes.json();
  allStays = await staysRes.json();
  transportData = transportRes.ok ? await transportRes.json() : null;
  locationsData = locRes.ok ? await locRes.json() : null;
  itineraryDefault = await itinRes.json();
  phrasesData = await phrRes.json();
  packingDefault = await packRes.json();

  for (const city of debateData.cities) {
    for (const f of city.finalists) finalistLookup.set(normUrlKey(f.url, f.name), f);
  }

  const defaults = debateData.meta.presets.balanced.picks;
  currentPicks = loadSaved(KEYS.picks, { ...defaults });
  for (const city of debateData.cities) {
    if (!city.finalists.some((f) => f.id === currentPicks[city.id])) currentPicks[city.id] = defaults[city.id];
  }
  itineraryState = loadSaved(KEYS.itinerary, {});
  expenses = loadSaved(KEYS.expenses, []);
  members = loadSaved(KEYS.members, [...DEFAULT_MEMBERS]);
  fxRate = Number(loadSaved(KEYS.fx, DEFAULT_FX)) || DEFAULT_FX;
  customVouchers = loadSaved(KEYS.vouchers, []);
  packingChecks = loadSaved(KEYS.packing, {});
  packingCustom = loadSaved(KEYS.packingCustom, []);

  activeDay = detectTripDay().day;

  renderToday();
  renderChecklist();
  renderDecisions();
  renderDaySwitch();
  renderCritics();
  renderCitySwitch();
  renderPlanScore();
  setupExplorer();

  // Global copy delegation
  document.body.addEventListener('click', (e) => {
    const cBtn = e.target.closest('[data-copy-addr]');
    if (cBtn) { copyText(cBtn.dataset.copyAddr, '복사했어요'); return; }
    const closeBtn = e.target.closest('[data-close-dlg]');
    if (closeBtn) { document.getElementById(closeBtn.dataset.closeDlg)?.close(); return; }
  });

  // Preset switching
  document.getElementById('preset-group').addEventListener('change', (e) => {
    const preset = debateData.meta.presets[e.target.value];
    if (!preset) return;
    currentPicks = { ...preset.picks };
    saveState(KEYS.picks, currentPicks);
    renderPlanScore();
    renderToday();
    if (document.getElementById('city-panel').dataset.city) renderCityPanel(activeCityId);
    toast('숙소 조합을 바꿨어요');
  });

  // Stays panel actions
  document.getElementById('city-panel').addEventListener('click', (e) => {
    const pickBtn = e.target.closest('[data-pick], [data-map-pick]');
    if (pickBtn) { setPick(activeCityId, pickBtn.dataset.pick || pickBtn.dataset.mapPick, { announce: true }); return; }
    const focusBtn = e.target.closest('[data-focus-map]');
    if (focusBtn) {
      const m = cityMarkers.get(focusBtn.dataset.focusMap);
      if (m && cityMap) {
        document.querySelector('#view-stays .map-card')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        cityMap.setView(m.getLatLng(), Math.max(cityMap.getZoom(), 15), { animate: true });
        setTimeout(() => m.openPopup(), 260);
      }
      return;
    }
    const fitBtn = e.target.closest('[data-map-fit]');
    if (fitBtn) fitCityBounds(activeCityId, fitBtn.dataset.mapFit === 'all');
  });

  // Plan timeline actions
  document.getElementById('btn-add-item').onclick = () => openItemDialog();
  document.getElementById('btn-sort-day').onclick = () => sortDayRoute(activeDay);
  document.getElementById('btn-reset-day').onclick = () => {
    delete itineraryState[activeDay];
    saveState(KEYS.itinerary, itineraryState);
    renderDayPanel(activeDay);
    toast(`Day ${activeDay} 추천 일정으로 되돌렸어요`);
  };
  document.getElementById('day-items').addEventListener('click', (e) => {
    const items = getDayItems(activeDay);
    const mv = e.target.closest('[data-tl-move]');
    if (mv) {
      const idx = Number(mv.dataset.tlMove);
      const next = idx + Number(mv.dataset.dir);
      if (next >= 0 && next < items.length) {
        [items[idx], items[next]] = [items[next], items[idx]];
        saveDayItems(activeDay, items);
        renderDayPanel(activeDay);
      }
      return;
    }
    const ed = e.target.closest('[data-tl-edit]');
    if (ed) {
      const found = items.find((x) => x.id === ed.dataset.tlEdit);
      if (found) openItemDialog(found);
      return;
    }
    const dl = e.target.closest('[data-tl-del]');
    if (dl) {
      saveDayItems(activeDay, items.filter((x) => x.id !== dl.dataset.tlDel));
      renderDayPanel(activeDay);
      toast('일정을 삭제했어요');
    }
  });
  document.getElementById('form-item').onsubmit = (e) => {
    e.preventDefault();
    const f = e.target.elements;
    const items = getDayItems(activeDay);
    const lat = f.lat.value.trim() ? Number(f.lat.value.trim()) : undefined;
    const lng = f.lng.value.trim() ? Number(f.lng.value.trim()) : undefined;
    const payload = {
      id: f.id.value || uid('tl'),
      time: f.time.value || '10:00',
      cat: f.cat.value,
      title: f.title.value.trim(),
      loc: f.loc.value.trim(),
      lat: Number.isFinite(lat) ? lat : undefined,
      lng: Number.isFinite(lng) ? lng : undefined,
      memo: f.memo.value.trim(),
      fixed: f.fixed.checked,
    };
    const i = items.findIndex((x) => x.id === payload.id);
    if (i >= 0) items[i] = { ...items[i], ...payload };
    else items.push(payload);
    items.sort((a, b) => (a.time || '').localeCompare(b.time || ''));
    saveDayItems(activeDay, items);
    document.getElementById('dlg-item').close();
    renderDayPanel(activeDay);
    toast(i >= 0 ? '일정을 수정했어요' : '일정을 추가했어요');
  };

  // Money actions
  document.getElementById('btn-add-expense').onclick = () => openExpenseDialog();
  document.getElementById('exp-filter-cat').onchange = renderMoney;
  document.getElementById('btn-copy-settlement').onclick = () => {
    const t = computeSettlement();
    if (!t.length) { toast('정산할 내역이 없어요'); return; }
    copyText(t.map((x) => `${x.from} → ${x.to}: ${fmtEUR(x.eur)} (${fmtKRW(x.eur * fxRate)})`).join('\n'), '정산 결과를 복사했어요');
  };
  document.getElementById('btn-seed-budget').onclick = () => {
    if (expenses.length && !confirm('기존 지출 뒤에 예상 교통비를 추가할까요?')) return;
    expenses.push(
      { id: uid('ex'), title: '렌터카 9인승 밴 (Alamo 완전자차 예상)', amount: 478, currency: 'EUR', cat: 'move', date: '2027-01-25', payer: members[0], splitWith: [...members], personal: false },
      { id: uid('ex'), title: '바르셀로나→리옹 AVE 5인 (예상)', amount: 245, currency: 'EUR', cat: 'move', date: '2027-01-19', payer: members[0], splitWith: [...members], personal: false }
    );
    saveState(KEYS.expenses, expenses);
    renderMoney();
    toast('예상 큰 교통비 2건을 담았어요');
  };
  document.getElementById('fx-rate-input').onchange = (e) => {
    const v = Number(e.target.value);
    if (v >= 500 && v <= 3000) { fxRate = v; saveState(KEYS.fx, fxRate); renderMoney(); }
  };
  document.getElementById('member-names').onchange = (e) => {
    const idx = Number(e.target.dataset.memberIdx);
    const oldName = members[idx];
    const newName = e.target.value.trim();
    if (!newName || oldName === newName) return;
    members[idx] = newName;
    expenses = expenses.map((ex) => ({
      ...ex,
      payer: ex.payer === oldName ? newName : ex.payer,
      splitWith: (ex.splitWith || members).map((m) => (m === oldName ? newName : m)),
    }));
    saveState(KEYS.members, members);
    saveState(KEYS.expenses, expenses);
    renderMoney();
    toast('가족 이름을 바꿨어요');
  };
  document.getElementById('expense-list').addEventListener('click', (e) => {
    const ed = e.target.closest('[data-exp-edit]');
    if (ed) { const found = expenses.find((x) => x.id === ed.dataset.expEdit); if (found) openExpenseDialog(found); return; }
    const dl = e.target.closest('[data-exp-del]');
    if (dl) { expenses = expenses.filter((x) => x.id !== dl.dataset.expDel); saveState(KEYS.expenses, expenses); renderMoney(); toast('지출을 삭제했어요'); }
  });
  document.getElementById('form-expense').onsubmit = (e) => {
    e.preventDefault();
    const f = e.target.elements;
    const splitWith = [...e.target.querySelectorAll('input[name="split"]:checked')].map((c) => c.value);
    const payload = {
      id: f.id.value || uid('ex'),
      title: f.title.value.trim(),
      amount: Number(f.amount.value),
      currency: f.currency.value,
      cat: f.cat.value,
      date: f.date.value,
      payer: f.payer.value,
      splitWith: splitWith.length ? splitWith : [...members],
      personal: f.personal.checked,
    };
    const i = expenses.findIndex((x) => x.id === payload.id);
    if (i >= 0) expenses[i] = payload;
    else expenses.push(payload);
    saveState(KEYS.expenses, expenses);
    document.getElementById('dlg-expense').close();
    renderMoney();
    toast(i >= 0 ? '지출을 수정했어요' : '지출을 기록했어요');
  };

  // Kit sub-tabs & actions
  document.querySelector('.seg-tabs').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-kit-tab]');
    if (btn) { history.replaceState(null, '', `#kit/${btn.dataset.kitTab}`); selectKitTab(btn.dataset.kitTab); }
  });
  document.getElementById('kit-vouchers').addEventListener('click', (e) => {
    const ed = e.target.closest('[data-v-edit]');
    if (ed) { const found = customVouchers.find((v) => v.id === ed.dataset.vEdit); if (found) openVoucherDialog(found); return; }
    const dl = e.target.closest('[data-v-del]');
    if (dl) { customVouchers = customVouchers.filter((v) => v.id !== dl.dataset.vDel); saveState(KEYS.vouchers, customVouchers); renderVouchers(); toast('바우처를 삭제했어요'); }
  });
  document.getElementById('form-voucher').onsubmit = (e) => {
    e.preventDefault();
    const f = e.target.elements;
    const payload = {
      id: f.id.value || uid('vc'),
      kind: f.kind.value,
      ref: f.ref.value.trim(),
      title: f.title.value.trim(),
      address: f.address.value.trim(),
      note: f.note.value.trim(),
    };
    const i = customVouchers.findIndex((v) => v.id === payload.id);
    if (i >= 0) customVouchers[i] = payload;
    else customVouchers.push(payload);
    saveState(KEYS.vouchers, customVouchers);
    document.getElementById('dlg-voucher').close();
    renderVouchers();
    toast('바우처를 저장했어요');
  };
  document.getElementById('kit-phrases').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-phrase]');
    if (!btn) return;
    const [ci, ki] = btn.dataset.phrase.split(':').map(Number);
    openPhraseBig(ci, ki);
  });
  document.getElementById('btn-copy-phrase').onclick = () => {
    if (activePhrase) copyText(`${activePhrase.fr}\n${activePhrase.es}`, '프랑스어·스페인어 문장을 복사했어요');
  };
  document.getElementById('kit-packing').addEventListener('change', (e) => {
    const cb = e.target.closest('[data-pack]');
    if (!cb) return;
    packingChecks[cb.dataset.pack] = cb.checked;
    saveState(KEYS.packing, packingChecks);
    renderPacking();
  });

  // Register Service Worker for offline PWA
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }

  window.addEventListener('hashchange', route);
  route();
}

init().catch((err) => {
  console.error(err);
  document.getElementById('main').innerHTML =
    '<div class="wrap view-head"><p>데이터를 불러오는 중 오류가 발생했습니다. 새로고침해 주세요.</p></div>';
});
