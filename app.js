const CITY_LABELS = {
  barcelona: '바르셀로나 (1/17~19)',
  lyon: '리옹 (1/19~22)',
  marseille: '마르세유 (1/22~25)',
  avignon: '아비뇽 (1/25~28)',
  montpellier: '몽펠리에 (1/28~30)',
};

const STORAGE_PICKS_KEY = 'fs2027_portfolio_picks_v2';
const STORAGE_CHECKS_KEY = 'fs2027_checklist_v2';

const esc = (str = '') =>
  String(str)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');

const avgScore = (scores) =>
  (scores.senior + scores.logistics + scores.vibe + scores.budget) / 4;

const normUrlKey = (url = '', name = '') => {
  const mAir = url.match(/airbnb\.[a-z.]+\/rooms\/(\d+)/i);
  if (mAir) return `airbnb:${mAir[1]}`;
  const mBook = url.match(/booking\.com\/hotel\/[a-z]{2}\/([^.?/]+)/i);
  if (mBook) return `booking:${mBook[1].toLowerCase()}`;
  return `name:${name.toLowerCase().replace(/[^a-z0-9가-힣]+/g, '')}`;
};

let debateData = null;
let allStays = [];
let finalistLookup = new Map();
let currentPicks = {};
let activeCityId = 'barcelona';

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

function renderCriticsAndDecisions() {
  const criticsEl = document.getElementById('critics-strip');
  criticsEl.innerHTML = debateData.meta.critics
    .map(
      (c) => `
      <article class="critic-card">
        <p class="critic-title"><span class="critic-dot dot-${esc(c.id)}" aria-hidden="true"></span>${esc(c.name)}</p>
        <p class="critic-desc">${esc(c.role)}</p>
      </article>`
    )
    .join('');

  const decisionsEl = document.getElementById('decisions-grid');
  decisionsEl.innerHTML = debateData.meta.decisions
    .map(
      (d) => `
      <article class="decision-card">
        <div class="decision-top">
          <span class="decision-kicker">${esc(d.title)}</span>
          <span class="badge badge-olive">${esc(d.vote)}</span>
        </div>
        <h3 class="decision-verdict">${esc(d.verdict)}</h3>
        <p class="decision-detail">${esc(d.detail)}</p>
      </article>`
    )
    .join('');
}

function renderCityTabsAndPanels() {
  const tabsEl = document.getElementById('city-tabs');
  const panelsEl = document.getElementById('city-panels');

  tabsEl.innerHTML = debateData.cities
    .map((city, idx) => {
      const selected = idx === 0;
      return `
        <button
          type="button"
          class="tab-btn"
          role="tab"
          id="tab-${esc(city.id)}"
          data-city="${esc(city.id)}"
          aria-selected="${selected ? 'true' : 'false'}"
          tabindex="${selected ? '0' : '-1'}"
        >
          <span>${city.num}. ${esc(city.name)}</span>
          <span class="tab-sub">${esc(city.dates)}</span>
        </button>`;
    })
    .join('');

  panelsEl.innerHTML = debateData.cities
    .map((city, idx) => {
      const visible = idx === 0;
      const cardsHtml = city.finalists
        .map((item) => renderFinalistCard(city.id, item))
        .join('');

      const debateHtml = city.debate
        .map(
          (d) => `
          <div class="debate-item">
            <strong>${esc(d.title)}</strong>
            <p>${esc(d.text)}</p>
          </div>`
        )
        .join('');

      const vetoHtml = city.vetoes
        .map(
          (v) => `
          <li><strong>${esc(v.name)}</strong> <span class="badge badge-neutral">${esc(v.source)}</span> — ${esc(v.reason)}</li>`
        )
        .join('');

      return `
        <div
          class="tab-panel"
          role="tabpanel"
          id="panel-${esc(city.id)}"
          aria-labelledby="tab-${esc(city.id)}"
          ${visible ? '' : 'hidden="until-found"'}
        >
          <div>
            <div class="city-alert" data-type="${esc(city.alertType)}">
              <strong>구간 핵심 체크:</strong> ${esc(city.alert)}
            </div>
            <div class="finalists-list">${cardsHtml}</div>
            <div class="accordion">
              <details open>
                <summary>Round 1 → Round 3 핵심 반박 토론 하이라이트 (${city.debate.length}건)</summary>
                <div class="accordion-body">${debateHtml}</div>
              </details>
              <details>
                <summary>매진·삭제 제외 및 VETO 탈락 사유 (${city.vetoes.length}건)</summary>
                <div class="accordion-body">
                  <ul class="veto-list">${vetoHtml}</ul>
                </div>
              </details>
            </div>
          </div>
        </div>`;
    })
    .join('');

  const tabButtons = [...tabsEl.querySelectorAll('[role="tab"]')];

  function activateTab(targetBtn, focusTab = false) {
    activeCityId = targetBtn.dataset.city;
    for (const btn of tabButtons) {
      const isSelected = btn === targetBtn;
      btn.setAttribute('aria-selected', String(isSelected));
      btn.tabIndex = isSelected ? 0 : -1;
      const panel = document.getElementById(`panel-${btn.dataset.city}`);
      if (isSelected) {
        panel.hidden = false;
      } else {
        panel.hidden = 'until-found';
      }
    }
    targetBtn.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    if (focusTab) targetBtn.focus();
  }

  tabsEl.addEventListener('click', (e) => {
    const btn = e.target.closest('[role="tab"]');
    if (btn) activateTab(btn);
  });

  tabsEl.addEventListener('keydown', (e) => {
    const currentIdx = tabButtons.findIndex((b) => b.dataset.city === activeCityId);
    if (currentIdx < 0) return;
    let nextIdx = null;
    if (e.key === 'ArrowRight') nextIdx = (currentIdx + 1) % tabButtons.length;
    else if (e.key === 'ArrowLeft') nextIdx = (currentIdx - 1 + tabButtons.length) % tabButtons.length;
    else if (e.key === 'Home') nextIdx = 0;
    else if (e.key === 'End') nextIdx = tabButtons.length - 1;
    if (nextIdx !== null) {
      e.preventDefault();
      activateTab(tabButtons[nextIdx], true);
    }
  });

  panelsEl.addEventListener('beforematch', (e) => {
    const panel = e.target.closest('[role="tabpanel"]');
    if (!panel) return;
    const cityId = panel.id.replace('panel-', '');
    const btn = tabsEl.querySelector(`[data-city="${CSS.escape(cityId)}"]`);
    if (btn) activateTab(btn);
  });

  panelsEl.addEventListener('click', (e) => {
    const pickBtn = e.target.closest('.btn-pick');
    if (!pickBtn) return;
    const { city, id } = pickBtn.dataset;
    currentPicks[city] = id;
    saveState(STORAGE_PICKS_KEY, currentPicks);
    syncPortfolioUI();
  });
}

function renderFinalistCard(cityId, item) {
  const avg = avgScore(item.scores);
  const total = item.scores.senior + item.scores.logistics + item.scores.vibe + item.scores.budget;
  const picked = currentPicks[cityId] === item.id;
  const rankClass = item.rank <= 3 ? `rank-${item.rank}` : '';
  const sourceBadge =
    item.source === 'Airbnb MCP 실시간'
      ? 'badge-olive'
      : item.source === '신규 발굴'
        ? 'badge-accent'
        : 'badge-cobalt';
  const livePriceBadge = item.livePrice
    ? `<span class="badge badge-amber">${esc(item.livePrice)}</span>`
    : '';

  return `
    <article class="stay-card ${picked ? 'is-picked' : ''}" data-card-id="${esc(item.id)}" data-card-city="${esc(cityId)}">
      <div>
        <div class="stay-header">
          <span class="rank-num ${rankClass}">${item.rank}위</span>
          <span class="badge ${sourceBadge}">${esc(item.source)}</span>
          <span class="badge badge-neutral">${esc(item.platform)} · ${esc(item.type)}</span>
          ${livePriceBadge}
        </div>
        <h3 class="stay-name">${esc(item.name)}</h3>
        <p class="stay-loc">${esc(item.location)}</p>
        <p class="stay-specs">${esc(item.specs)}</p>
        <p class="stay-note">체크포인트: ${esc(item.checkNote)}</p>
        <div class="stay-actions">
          <button
            type="button"
            class="btn btn-pick"
            data-city="${esc(cityId)}"
            data-id="${esc(item.id)}"
            aria-pressed="${picked ? 'true' : 'false'}"
          >
            ${picked ? '✓ 내 조합에 선택됨' : '내 13박 조합에 담기'}
          </button>
          <a class="btn btn-primary" href="${esc(item.url)}" target="_blank" rel="noopener noreferrer">
            실시간 5인 요금 보기 ↗
          </a>
        </div>
      </div>
      <div class="score-panel" aria-label="4인 심사위원 채점 결과">
        <div class="score-total-row">
          <span class="score-total-label">4인 종합 평균</span>
          <span class="score-total-val">${avg.toFixed(2)} <small>(${total}/400)</small></span>
        </div>
        <div class="axis-list">
          ${renderAxis('수면·편의', 'senior', item.scores.senior)}
          ${renderAxis('동선·주차', 'logistics', item.scores.logistics)}
          ${renderAxis('감성·미식', 'vibe', item.scores.vibe)}
          ${renderAxis('예산·리스크', 'budget', item.scores.budget)}
        </div>
      </div>
    </article>`;
}

function renderAxis(label, key, val) {
  return `
    <div class="axis-row">
      <span class="axis-label">${label}</span>
      <div class="axis-bar" role="progressbar" aria-valuenow="${val}" aria-valuemin="0" aria-valuemax="100" aria-label="${label}">
        <div class="axis-fill fill-${key}" style="width: ${val}%"></div>
      </div>
      <span class="axis-num">${val}</span>
    </div>`;
}

function getFinalistById(cityId, itemId) {
  const city = debateData.cities.find((c) => c.id === cityId);
  return city?.finalists.find((f) => f.id === itemId) || city?.finalists[0];
}

function syncPortfolioUI() {
  // Update card selection states
  document.querySelectorAll('.stay-card[data-card-id]').forEach((card) => {
    const picked = currentPicks[card.dataset.cardCity] === card.dataset.cardId;
    card.classList.toggle('is-picked', picked);
    const btn = card.querySelector('.btn-pick');
    if (btn) {
      btn.setAttribute('aria-pressed', String(picked));
      btn.textContent = picked ? '✓ 내 조합에 선택됨' : '내 13박 조합에 담기';
    }
  });

  // Update preset buttons
  for (const presetKey of ['balanced', 'value', 'safe']) {
    const presetPicks = debateData.meta.presets[presetKey]?.picks;
    if (!presetPicks) continue;
    const isMatch = debateData.cities.every((c) => currentPicks[c.id] === presetPicks[c.id]);
    const btn = document.getElementById(`preset-${presetKey}`);
    if (btn) btn.setAttribute('aria-pressed', String(isMatch));
  }

  // Compute aggregate 5-city averages
  const selectedItems = debateData.cities.map((c) => ({
    city: c,
    item: getFinalistById(c.id, currentPicks[c.id]),
  }));

  const mean = (fn) =>
    selectedItems.reduce((acc, row) => acc + fn(row.item.scores), 0) / selectedItems.length;

  const overall = mean((s) => avgScore(s));
  const mSenior = mean((s) => s.senior);
  const mLog = mean((s) => s.logistics);
  const mVibe = mean((s) => s.vibe);
  const mBudget = mean((s) => s.budget);

  const summaryEl = document.getElementById('portfolio-summary');
  summaryEl.innerHTML = `
    <div class="portfolio-metrics">
      <div class="metric-box"><span>13박 종합 평균</span><strong>${overall.toFixed(2)}점</strong></div>
      <div class="metric-box"><span>수면·편의 평균</span><strong>${mSenior.toFixed(1)}</strong></div>
      <div class="metric-box"><span>동선·주차 평균</span><strong>${mLog.toFixed(1)}</strong></div>
      <div class="metric-box"><span>감성·미식 평균</span><strong>${mVibe.toFixed(1)}</strong></div>
      <div class="metric-box"><span>예산·리스크 평균</span><strong>${mBudget.toFixed(1)}</strong></div>
    </div>
    <div class="portfolio-rows">
      ${selectedItems
        .map(
          ({ city, item }) => `
        <div class="portfolio-row">
          <div class="portfolio-city">
            ${city.num}. ${esc(city.name.split(' ')[0])}
            <small>${esc(city.dates)}</small>
          </div>
          <select class="portfolio-select" data-select-city="${esc(city.id)}" aria-label="${esc(city.name)} 숙소 선택">
            ${city.finalists
              .map(
                (f) =>
                  `<option value="${esc(f.id)}" ${f.id === item.id ? 'selected' : ''}>${f.rank}위 · ${esc(f.name)} (${avgScore(f.scores).toFixed(2)}점${f.livePrice ? ` · ${esc(f.livePrice)}` : ` · ${esc(f.platform)}`})</option>`
              )
              .join('')}
          </select>
          <a class="btn btn-primary" href="${esc(item.url)}" target="_blank" rel="noopener noreferrer">예약 조회 ↗</a>
        </div>`
        )
        .join('')}
    </div>`;

  summaryEl.querySelectorAll('.portfolio-select').forEach((sel) => {
    sel.addEventListener('change', (e) => {
      currentPicks[e.target.dataset.selectCity] = e.target.value;
      saveState(STORAGE_PICKS_KEY, currentPicks);
      syncPortfolioUI();
    });
  });
}

function renderChecklist() {
  const savedChecks = loadSaved(STORAGE_CHECKS_KEY, {});
  const listEl = document.getElementById('prebooking-checklist');
  listEl.innerHTML = debateData.meta.checklist
    .map(
      (c) => `
      <li>
        <label>
          <input type="checkbox" data-chk-id="${esc(c.id)}" ${savedChecks[c.id] ? 'checked' : ''} />
          <span><strong>[${esc(c.city)}]</strong> ${esc(c.text)}</span>
        </label>
      </li>`
    )
    .join('');

  listEl.addEventListener('change', (e) => {
    const input = e.target.closest('input[type="checkbox"]');
    if (!input) return;
    savedChecks[input.dataset.chkId] = input.checked;
    saveState(STORAGE_CHECKS_KEY, savedChecks);
  });
}

function setupExplorer() {
  const searchEl = document.getElementById('filter-search');
  const cityEl = document.getElementById('filter-city');
  const sourceEl = document.getElementById('filter-source');
  const platformEl = document.getElementById('filter-platform');
  const hideSoldoutEl = document.getElementById('filter-hide-soldout');
  const noSofaEl = document.getElementById('filter-no-sofa');
  const finalistsOnlyEl = document.getElementById('filter-finalists-only');
  const countEl = document.getElementById('result-count');
  const tbodyEl = document.getElementById('stays-tbody');

  function isSoldOut(item) {
    const p = item.price || '';
    return p.includes('예약 불가/매진') || p.includes('숙소 삭제됨');
  }

  function renderTable() {
    const q = searchEl.value.trim().toLowerCase();
    const city = cityEl.value;
    const source = sourceEl.value;
    const platform = platformEl.value;
    const hideSoldout = hideSoldoutEl ? hideSoldoutEl.checked : false;
    const noSofa = noSofaEl.checked;
    const finalistsOnly = finalistsOnlyEl.checked;

    const filtered = allStays.filter((item) => {
      if (hideSoldout && isSoldOut(item)) return false;
      if (city !== 'all' && item.city !== city) return false;
      if (source !== 'all' && item.source !== source) return false;
      if (platform !== 'all' && !item.platform.toLowerCase().includes(platform.toLowerCase())) return false;
      if (noSofa && !item.sofa.includes('불필요')) return false;
      const fin = finalistLookup.get(normUrlKey(item.url, item.name));
      if (finalistsOnly && !fin) return false;
      if (q) {
        const hay = `${item.name} ${item.location} ${item.rooms} ${item.beds} ${item.notes} ${item.subtag} ${item.type} ${item.price}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    countEl.textContent = `총 ${allStays.length}곳 중 ${filtered.length}곳 표시 중`;

    if (filtered.length === 0) {
      tbodyEl.innerHTML = `<tr><td colspan="9" style="text-align:center; padding: 2rem; color: var(--text-muted);">조건에 맞는 숙소가 없습니다. 필터를 완화해 보세요.</td></tr>`;
      return;
    }

    tbodyEl.innerHTML = filtered
      .map((item) => {
        const fin = finalistLookup.get(normUrlKey(item.url, item.name));
        const soldOut = isSoldOut(item);
        const finBadge = fin
          ? `<span class="badge badge-olive" style="margin-top:0.25rem;">결선 ${fin.rank}위 · ${avgScore(fin.scores).toFixed(1)}점</span>`
          : soldOut
            ? `<span class="badge badge-danger" style="margin-top:0.25rem;">2027-01 매진/삭제</span>`
            : '';
        const srcBadge =
          item.source === 'Airbnb MCP 실시간'
            ? 'badge-olive'
            : item.source === '신규 발굴'
              ? 'badge-accent'
              : 'badge-cobalt';
        const sofaBadge = item.sofa.includes('불필요')
          ? 'badge-olive'
          : item.sofa.includes('필수')
            ? 'badge-danger'
            : 'badge-neutral';
        const cityDisplay = CITY_LABELS[item.city] || item.city;
        const subTag = item.subtag ? `<br><span class="badge badge-amber">${esc(item.subtag)}</span>` : '';
        const bedsText = item.rooms && item.beds && item.rooms !== item.beds
          ? `${esc(item.rooms)}<br><small style="color:var(--text-muted)">${esc(item.beds)}</small>`
          : esc(item.beds || item.rooms || '-');
        const ratingPrice = [item.rating, item.price].filter((v) => v && v !== '미조회').join(' · ');

        return `
          <tr${soldOut ? ' style="opacity:0.62;"' : ''}>
            <th scope="row">
              <div>${esc(item.name)}</div>
              ${finBadge}
            </th>
            <td>${esc(cityDisplay)}${subTag}</td>
            <td><span class="badge ${srcBadge}">${esc(item.source)}</span><br><small style="color:var(--text-subtle)">${esc(item.platform)}</small></td>
            <td>${esc(item.location || '-')}</td>
            <td>${bedsText}</td>
            <td><span class="badge ${sofaBadge}">${esc(item.sofa || '확인 필요')}</span></td>
            <td>${esc(ratingPrice || '링크 확인')}</td>
            <td class="cell-notes">${esc(item.notes || '-')}</td>
            <td>${item.url ? `<a class="btn" href="${esc(item.url)}" target="_blank" rel="noopener noreferrer">열기 ↗</a>` : '-'}</td>
          </tr>`;
      })
      .join('');
  }

  for (const el of [searchEl, cityEl, sourceEl, platformEl, hideSoldoutEl, noSofaEl, finalistsOnlyEl].filter(Boolean)) {
    el.addEventListener('input', renderTable);
    el.addEventListener('change', renderTable);
  }
  renderTable();
}

function renderTransport(data) {
  const root = document.getElementById('transport-root');
  if (!root || !data) return;

  const summaryHtml = `
    <div class="hero-meta-grid" style="margin-bottom: 1.5rem;">
      ${data.summaryCards
        .map(
          (c) => `
        <div class="meta-tile">
          <span class="meta-label">${esc(c.label)}</span>
          <span class="meta-value">${esc(c.value)}</span>
          <small style="display:block; margin-top:0.25rem; color:var(--text-muted); font-size:0.78rem;">${esc(c.note)}</small>
        </div>`
        )
        .join('')}
    </div>`;

  const trainsHtml = `
    <h3 class="sub-heading">1. 기차 5인 총액 · 요금 종류별 비교</h3>
    <div class="transport-grid">
      ${data.trains
        .map(
          (t) => `
        <article class="transport-card">
          <div class="stay-header">
            <span class="badge badge-${esc(t.badgeType || 'neutral')}">${esc(t.priority)}</span>
          </div>
          <h4 class="stay-name">${esc(t.route)}</h4>
          <p class="stay-loc">${esc(t.train)} · ${esc(t.times)}</p>
          <p class="stay-specs" style="font-size:0.83rem; color:var(--text-muted);">${esc(t.status)}</p>
          <div class="fare-list">
            ${t.fares
              .map(
                (f) => `
              <div class="fare-row">
                <div>
                  <strong>${esc(f.name)}</strong>
                  <div class="fare-rules">${esc(f.rules)}</div>
                </div>
                <div class="fare-price">
                  <strong>${esc(f.totalEur)}</strong>
                  <small>${esc(f.perPax)}</small>
                </div>
              </div>`
              )
              .join('')}
          </div>
          <p class="stay-note" style="margin-top:0.7rem; margin-bottom:0.75rem;">💡 ${esc(t.tip)}</p>
          <a class="btn btn-primary" href="${esc(t.url)}" target="_blank" rel="noopener noreferrer">공식 예매 페이지 열기 ↗</a>
        </article>`
        )
        .join('')}
    </div>`;

  const v = data.vanVerdict;
  const vansHtml = `
    <h3 class="sub-heading" style="margin-top:2rem;">2. 9인승 자동 밴 5일 편도 렌터카 (1/25 10:00 → 1/29 17:00~18:00)</h3>
    <div class="city-alert" data-type="info" style="margin-bottom:1rem;">
      <strong>추천 1순위:</strong> ${esc(v.winner)} — 기본 <strong>${esc(v.baseTotal)}</strong> / 완전자차 포함 <strong>${esc(v.fullCoverTotal)}</strong><br />
      <span style="color:var(--text-muted);">${esc(v.reason)}</span>
    </div>
    <div class="table-wrapper" tabindex="0" role="region" aria-label="9인승 밴 렌터카 비교표">
      <table class="stays-table">
        <thead>
          <tr>
            <th scope="col">구간</th>
            <th scope="col">렌터카사</th>
            <th scope="col">차종 · 변속기</th>
            <th scope="col">기본 총액</th>
            <th scope="col">완전자차 포함</th>
            <th scope="col">편도 수수료</th>
            <th scope="col">보험 · 보증금 · 조건</th>
          </tr>
        </thead>
        <tbody>
          ${data.vans
            .map(
              (row) => `
            <tr${row.recommended ? ' style="background: color-mix(in srgb, var(--olive-bg) 45%, var(--surface));"' : ''}>
              <th scope="row">${esc(row.route)}</th>
              <td><strong>${esc(row.supplier)}</strong></td>
              <td>${esc(row.vehicle)}</td>
              <td><strong>${esc(row.baseEur)}</strong></td>
              <td><strong>${esc(row.fullCoverEur)}</strong></td>
              <td><span class="badge badge-olive">${esc(row.oneWay)}</span></td>
              <td class="cell-notes">${esc(row.coverage)}</td>
            </tr>`
            )
            .join('')}
        </tbody>
      </table>
    </div>
    <div style="margin-top:0.9rem; display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:0.75rem;">
      <a class="btn btn-primary" href="${esc(data.discoverCarsUrl)}" target="_blank" rel="noopener noreferrer">DiscoverCars 실시간 조회 열기 ↗</a>
      <small style="color:var(--text-muted);">※ 2026-12-22 DiscoverCars 실시간 조회 기준 (운전자 35세, EUR)</small>
    </div>
    <ul class="veto-list" style="margin-top:1rem;">
      ${data.vanChecklist.map((item) => `<li>${esc(item)}</li>`).join('')}
    </ul>`;

  const deepHtml = `
    <h3 class="sub-heading" style="margin-top:2rem;">3. 주요 Airbnb 상위 숙소 침대 · 1월 난방 · 규정 정밀 실측</h3>
    <div class="decisions-grid">
      ${data.stayDeepCheck
        .map(
          (s) => `
        <article class="decision-card">
          <div class="decision-top">
            <span class="badge badge-cobalt">${esc(s.city)}</span>
          </div>
          <h4 class="decision-verdict" style="font-size:0.98rem;">${esc(s.name)}</h4>
          <p class="decision-detail">${esc(s.details)}</p>
        </article>`
        )
        .join('')}
    </div>`;

  root.innerHTML = summaryHtml + trainsHtml + vansHtml + deepHtml;
}

async function init() {
  const [debateRes, staysRes, transportRes] = await Promise.all([
    fetch('./data/debate.json'),
    fetch('./data/all_stays.json'),
    fetch('./data/transport.json'),
  ]);
  debateData = await debateRes.json();
  allStays = await staysRes.json();
  const transportData = transportRes.ok ? await transportRes.json() : null;

  for (const city of debateData.cities) {
    for (const f of city.finalists) {
      finalistLookup.set(normUrlKey(f.url, f.name), f);
    }
  }

  currentPicks = loadSaved(STORAGE_PICKS_KEY, { ...debateData.meta.presets.balanced.picks });
  for (const city of debateData.cities) {
    const validIds = new Set(city.finalists.map((f) => f.id));
    if (!currentPicks[city.id] || !validIds.has(currentPicks[city.id])) {
      currentPicks[city.id] = debateData.meta.presets.balanced.picks[city.id];
    }
  }

  renderCriticsAndDecisions();
  renderCityTabsAndPanels();
  syncPortfolioUI();
  renderChecklist();
  renderTransport(transportData);
  setupExplorer();

  for (const presetKey of ['balanced', 'value', 'safe']) {
    const btn = document.getElementById(`preset-${presetKey}`);
    if (btn && debateData.meta.presets[presetKey]) {
      btn.addEventListener('click', () => {
        currentPicks = { ...debateData.meta.presets[presetKey].picks };
        saveState(STORAGE_PICKS_KEY, currentPicks);
        syncPortfolioUI();
      });
    }
  }
}

init().catch((err) => {
  console.error(err);
  document.querySelector('main').innerHTML =
    '<div class="container" style="padding: 3rem 0;"><p>데이터를 불러오는 중 오류가 발생했습니다. 페이지를 새로고침해 주세요.</p></div>';
});
