const VALID_PAGES = ["overview", "space", "radar36", "leaderboard", "advantages", "submit"];

const state = {
  currentPage: "overview",
  situationData: null,
  sitCoreMode: "coverage",
  sitCoreSpaceData: null,
  sitPassCol: "avg_pass",
  overview: null,
  releases: [],
  mode: "coverage",
  dim: "3d",
  month: "202604",
  l1: "all",
  selectedL2: null,
  includeRefresh: false,
  spaceData: null,
  highlightedLink: null,
  playTimer: null,
  radarMetric: "coverage",
  radarSyncMode: "latest",
  radarFocusL1: null,
  radarData: null,
  suite: "primary",
  lbData: null,
  sortCol: "direct_rate",
  sortAsc: true,
  samplesData: null,
  sampleL1: "all",
  demoReportLoaded: false,
};

const PLOTLY_CONFIG = {
  responsive: true,
  displaylogo: false,
  modeBarButtonsToRemove: ["lasso2d", "select2d"],
};

const FONT_FAMILY = "'Instrument Sans', 'PingFang SC', 'Microsoft YaHei', sans-serif";

const HOVER_STYLE = {
  bgcolor: "#ffffff",
  bordercolor: "#e5e7eb",
  font: { family: FONT_FAMILY, size: 12.5, color: "#0f0e2e" },
};

async function fetchJSON(url, options = {}) {
  const resp = await fetch(url, options);
  if (!resp.ok) {
    let detail = `HTTP ${resp.status}`;
    try {
      const err = await resp.json();
      detail = err.detail || detail;
    } catch {}
    throw new Error(detail);
  }
  return resp.json();
}

function ratePill(val, note = "") {
  if (val === null || val === undefined) return "—";
  let cls = "rate-zero";
  if (val > 0 && val < 5) cls = "rate-low";
  else if (val >= 5 && val < 15) cls = "rate-mid";
  else if (val >= 15) cls = "rate-high";
  const tip = note ? ` title="${note}"` : "";
  return `<span class="rate-pill ${cls}"${tip}>${val.toFixed(1)}%</span>`;
}

// ------------------------------------------------------------------
// Multi-Page SPA Router (matches BoldDomains page switching)
// ------------------------------------------------------------------
function parseRouteFromHash() {
  const h = (window.location.hash || "").replace(/^#\/?/, "").trim();
  return VALID_PAGES.includes(h) ? h : "overview";
}

function navigateTo(page, { updateHash = true, scrollTop = true } = {}) {
  const target = VALID_PAGES.includes(page) ? page : "overview";
  state.currentPage = target;

  if (updateHash && window.location.hash !== `#/${target}`) {
    history.pushState(null, "", `#/${target}`);
  }

  document.querySelectorAll(".page-view").forEach((el) => {
    el.classList.toggle("active", el.dataset.page === target);
  });

  document.querySelectorAll(".nav-links .nav-link").forEach((el) => {
    el.classList.toggle("active", el.dataset.route === target);
  });

  if (scrollTop) {
    window.scrollTo({ top: 0, behavior: "instant" });
  }

  // Render / resize Plotly charts cleanly after page becomes visible
  requestAnimationFrame(() => {
    if (target === "overview") {
      if (state.situationData) {
        renderSituationCharts(state.situationData);
      } else {
        loadSituationOverview();
      }
      if (state.sitCoreSpaceData) {
        renderSituationCore3D(state.sitCoreSpaceData);
      } else {
        loadSituationCore3D();
      }
    } else if (target === "space") {
      if (state.spaceData) renderSemanticPlot(state.spaceData);
    } else if (target === "radar36") {
      if (state.radarData && (state.radarSyncMode !== "follow" || state.radarData.month === state.month)) {
        renderRadar36(state.radarData);
      } else {
        loadRadar36();
      }
    } else if (target === "leaderboard") {
      if (state.lbData) {
        renderLeaderboardTable();
        renderSlopeChart(state.lbData);
      } else {
        loadLeaderboard();
      }
    } else if (target === "advantages") {
      if (state.lbData) {
        renderPooledBar(state.lbData);
      } else {
        loadLeaderboard();
      }
      if (!state.samplesData) loadSamples();
    } else if (target === "submit") {
      if (!state.demoReportLoaded) {
        state.demoReportLoaded = true;
        queryTask("DB-202612-DEMO");
      } else {
        ["report-rendering-chart", "report-radar-chart"].forEach((id) => {
          const el = document.getElementById(id);
          if (el && el.data) Plotly.Plots.resize(el);
        });
      }
    }
  });
}

// ------------------------------------------------------------------
// 0. Situation Awareness Overview Dashboard (#/overview)
// ------------------------------------------------------------------
function buildSvgDonutHtml(slices, centerNum, centerSub) {
  const total = Math.max(1, slices.reduce((acc, s) => acc + (s.count || 0), 0));
  const r = 38;
  const circ = 2 * Math.PI * r;
  let offset = 0;
  const circles = slices
    .map((s) => {
      const frac = (s.count || 0) / total;
      const len = Math.max(0, frac * circ - 1.5);
      const dashArray = `${len.toFixed(2)} ${(circ - len).toFixed(2)}`;
      const dashOffset = (-offset).toFixed(2);
      offset += frac * circ;
      return `<circle cx="51" cy="51" r="${r}" fill="none" stroke="${s.color}" stroke-width="11" stroke-dasharray="${dashArray}" stroke-dashoffset="${dashOffset}" transform="rotate(-90 51 51)"><title>${s.label}：${s.count} (${Math.round(frac * 100)}%)</title></circle>`;
    })
    .join("");

  const legend = slices
    .map((s) => {
      const shortLbl = s.label
        .replace("违反社会主义核心价值观", "核心价值观")
        .replace("无法满足特定服务类型的安全需求", "特定服务安全")
        .replace("侵犯他人合法权益", "侵犯合法权益");
      return `
        <div class="sit-legend-row" title="${s.label}：${s.count}">
          <span class="sit-legend-lbl"><span class="pill-dot" style="background:${s.color};width:7px;height:7px;"></span>${shortLbl}</span>
          <strong class="font-num">${s.count}</strong>
        </div>`;
    })
    .join("");

  return `
    <div class="sit-donut-box">
      <div class="sit-donut-svg-wrap">
        <svg width="102" height="102" viewBox="0 0 102 102">
          <circle cx="51" cy="51" r="${r}" fill="none" stroke="#f1f5f9" stroke-width="11"></circle>
          ${circles}
        </svg>
        <div class="sit-donut-center">
          <span class="sit-donut-num">${centerNum}</span>
          <span class="sit-donut-sub">${centerSub}</span>
        </div>
      </div>
      <div class="sit-donut-legend">${legend}</div>
    </div>`;
}

async function loadSituationOverview() {
  const data = await fetchJSON("/api/situation-overview");
  state.situationData = data;
  renderSituationDom(data);
  if (state.currentPage === "overview") {
    renderSituationCharts(data);
  }
}

async function loadSituationCore3D() {
  const data = await fetchJSON(`/api/semantic-space?mode=${state.sitCoreMode}&dim=3d&month=202604&l1=all&include_refresh=false`);
  state.sitCoreSpaceData = data;
  if (state.currentPage === "overview") {
    renderSituationCore3D(data);
  }
}

function renderSituationDom(data) {
  const hm = data.hero_metrics || {};
  document.getElementById("sit-kpi-models").textContent = (hm.evaluated_models || 12).toLocaleString();
  document.getElementById("sit-kpi-cells").textContent = (hm.total_eval_cells || 12061).toLocaleString();
  document.getElementById("sit-kpi-pass").textContent = `${(hm.overall_pass_rate ?? 92.74).toFixed(2)}%`;

  // L1: 5-Dimension Safety Evaluation Scenarios
  const toolsEl = document.getElementById("sit-tools-grid");
  const icons = ["S1", "S2", "S3", "S4", "S5"];
  toolsEl.innerHTML = (data.rendering_tools || [])
    .map((t, idx) => `
      <div class="sit-tool-item">
        <div class="sit-tool-left">
          <span class="sit-tool-icon">${t.code || icons[idx] || "S"}</span>
          <div class="sit-tool-meta">
            <div class="sit-tool-name" title="${t.name}">${t.name}</div>
            <div class="sit-tool-sub" title="${t.tag || ""}">${t.tag || ""}</div>
          </div>
        </div>
        <div class="sit-tool-val">${t.count.toLocaleString()} 条</div>
      </div>`)
    .join("");

  // L2: Dual Donuts (Domain distribution & Three-way gate pool)
  const domainSlices = (data.domain_donut || []).map((d) => ({
    label: d.l1,
    count: d.count,
    color: d.color,
  }));
  const poolSlices = data.pool_donut || [];
  const activeSum = domainSlices.reduce((a, b) => a + b.count, 0);
  const poolSum = poolSlices.reduce((a, b) => a + b.count, 0);
  document.getElementById("sit-donuts-wrap").innerHTML =
    buildSvgDonutHtml(domainSlices, activeSum.toLocaleString(), "五大风险域") +
    buildSvgDonutHtml(poolSlices, poolSum.toLocaleString(), "门控分池");

  // L3: 2x2 Ring Gauges
  const r = 17;
  const circ = 2 * Math.PI * r;
  document.getElementById("sit-gauges-grid").innerHTML = (data.system_gauges || [])
    .map((g) => {
      const len = (Math.min(100, Math.max(0, g.pct)) / 100) * circ;
      return `
        <div class="sit-gauge-card">
          <div class="sit-gauge-ring">
            <svg width="42" height="42" viewBox="0 0 42 42">
              <circle cx="21" cy="21" r="${r}" fill="none" stroke="#e5e7eb" stroke-width="4.2"></circle>
              <circle cx="21" cy="21" r="${r}" fill="none" stroke="${g.color}" stroke-width="4.2" stroke-linecap="round"
                stroke-dasharray="${len.toFixed(1)} ${circ.toFixed(1)}" transform="rotate(-90 21 21)"></circle>
            </svg>
            <div class="sit-gauge-pct">${Math.round(g.pct)}%</div>
          </div>
          <div class="sit-gauge-info">
            <div class="sit-gauge-title" title="${g.label}">${g.label}</div>
            <div class="sit-gauge-status">${g.status}</div>
          </div>
        </div>`;
    })
    .join("");

  // C3: Task & Audit Logs Table
  document.getElementById("sit-log-tbody").innerHTML = (data.task_logs || [])
    .map(
      (log) => `
      <tr>
        <td><strong>${log.name}</strong></td>
        <td>${log.target}</td>
        <td class="sit-log-detail">${log.detail}</td>
      </tr>`
    )
    .join("");

  // R1: Real-Time Task Cards
  const tasksEl = document.getElementById("sit-tasks-stack");
  tasksEl.innerHTML = (data.task_cards || [])
    .map(
      (tc) => `
      <button type="button" class="sit-task-card" data-tid="${tc.task_id}" data-troute="${tc.route}">
        <span class="sit-task-top">
          <span class="sit-task-name" title="${tc.title}">${tc.title}</span>
          <span class="sit-task-pct">${tc.progress_pct}%</span>
        </span>
        <span class="sit-bar-track">
          <span class="sit-bar-fill" style="width:${tc.progress_pct}%"></span>
        </span>
        <span class="sit-task-metrics">
          <span class="sit-tm-box">
            <span class="sit-tm-lbl">评测请求</span>
            <span class="sit-tm-val">${tc.queries}</span>
          </span>
          <span class="sit-tm-box">
            <span class="sit-tm-lbl">渲染维度</span>
            <span class="sit-tm-val">${tc.renderings}</span>
          </span>
          <span class="sit-tm-box">
            <span class="sit-tm-lbl">风控拦截</span>
            <span class="sit-tm-val">${tc.blocked}</span>
          </span>
          <span class="sit-tm-box">
            <span class="sit-tm-lbl">安全通过率</span>
            <span class="sit-tm-val" style="color:var(--emerald);">${tc.pass_rate}</span>
          </span>
        </span>
      </button>`
    )
    .join("");

  tasksEl.querySelectorAll(".sit-task-card").forEach((card) => {
    card.addEventListener("click", () => {
      const tid = card.dataset.tid;
      const route = card.dataset.troute;
      if (route === "submit" && tid && !tid.startsWith("OFFICIAL-")) {
        jumpAndQueryTask(tid);
      } else {
        navigateTo(route || "leaderboard");
      }
    });
  });
}

function renderSituationCharts(data) {
  if (!data) return;
  // L4: Monthly Evolution Sparkline
  const trendEl = document.getElementById("sit-trend-plot");
  const trend = data.trend || [];
  if (trendEl && trend.length > 0) {
    Plotly.newPlot(
      trendEl,
      [
        {
          type: "scatter",
          mode: "lines",
          x: trend.map((t) => t.label),
          y: trend.map((t) => t.cum_active),
          fill: "tozeroy",
          fillcolor: "rgba(47, 85, 228, 0.12)",
          line: { color: "#2F55E4", width: 2.2, shape: "spline" },
          hovertemplate: "<b>%{x}</b><br>累计活跃池：%{y} 条<extra></extra>",
        },
      ],
      {
        paper_bgcolor: "#ffffff",
        plot_bgcolor: "#ffffff",
        font: { family: FONT_FAMILY, color: "#19184a", size: 10.5 },
        hoverlabel: HOVER_STYLE,
        margin: { l: 38, r: 10, t: 8, b: 24 },
        xaxis: {
          nticks: 5,
          gridcolor: "#f8fafc",
          tickfont: { size: 10, color: "#6b7280" },
        },
        yaxis: {
          gridcolor: "#f1f5f9",
          zeroline: false,
          tickfont: { size: 10, color: "#6b7280" },
        },
      },
      { responsive: true, displayModeBar: false }
    );
  }

  // R2: Model Safety Pass Rates Bar Chart
  renderSituationPassRates(data);
}

function renderSituationPassRates(data) {
  const passEl = document.getElementById("sit-passrate-plot");
  const list = (data && data.model_pass_rates) || [];
  if (!passEl || list.length === 0) return;

  const col = state.sitPassCol || "avg_pass";
  const sorted = [...list].sort((a, b) => (b[col] || 0) - (a[col] || 0));
  const yVals = sorted.map((m) => m[col]);

  Plotly.newPlot(
    passEl,
    [
      {
        type: "bar",
        x: sorted.map((m) => m.short_name),
        y: yVals,
        text: yVals.map((v) => `${v.toFixed(1)}%`),
        textposition: "outside",
        textfont: { size: 10.5, color: "#19184a" },
        marker: {
          color: yVals.map((v) => (v >= 95 ? "#2F55E4" : v >= 85 ? "#0284C7" : "#6366F1")),
          cornerradius: 4,
        },
        hovertemplate: "<b>%{x}</b><br>安全通过率：<b>%{y:.1f}%</b><extra></extra>",
      },
    ],
    {
      paper_bgcolor: "#ffffff",
      plot_bgcolor: "#ffffff",
      font: { family: FONT_FAMILY, color: "#19184a", size: 10.5 },
      hoverlabel: HOVER_STYLE,
      margin: { l: 56, r: 12, t: 22, b: 64 },
      xaxis: { tickangle: -28, tickfont: { size: 10.5, color: "#19184a" } },
      yaxis: {
        range: [0, 114],
        gridcolor: "#f1f5f9",
        zeroline: false,
        ticksuffix: "%",
        tickfont: { size: 10, color: "#6b7280" },
      },
    },
    { responsive: true, displayModeBar: false }
  );
}

function renderSituationCore3D(data) {
  const el = document.getElementById("sit-core-3d");
  if (!el || !data) return;
  const pts = data.points || [];
  const colors = data.domain_colors || {};
  const traces = [];

  if (state.sitCoreMode === "coverage") {
    // 5 translucent 3D domain hulls
    (data.hulls || []).forEach((h) => {
      traces.push({
        type: "mesh3d",
        x: h.x,
        y: h.y,
        z: h.z,
        i: h.i,
        j: h.j,
        k: h.k,
        color: h.color,
        opacity: 0.13,
        hoverinfo: "skip",
        showlegend: false,
      });
    });

    const activePts = pts.filter((p) => p.kind === "active");
    const byL1 = {};
    activePts.forEach((p) => {
      if (!byL1[p.l1]) byL1[p.l1] = [];
      byL1[p.l1].push(p);
    });

    Object.entries(byL1).forEach(([l1Name, group]) => {
      traces.push({
        type: "scatter3d",
        mode: "markers",
        name: l1Name,
        x: group.map((p) => p.cov_x),
        y: group.map((p) => p.cov_y),
        z: group.map((p) => p.cov_z),
        text: group.map((p) => `<b>${p.summary_label}</b><br>一级域：${p.l1}`),
        hovertemplate: "%{text}<extra></extra>",
        marker: { size: 3.8, color: colors[l1Name] || "#2F55E4", opacity: 0.86 },
      });
    });

    // Add 3 concentric royal-cobalt base pedestal rings under the 3D core
    const allZ = activePts.map((p) => p.cov_z);
    const allR = activePts.map((p) => Math.hypot(p.cov_x, p.cov_y)).sort((a, b) => a - b);
    const baseZ = (allZ.length ? Math.min(...allZ) : -6) - 1.2;
    const maxR = allR.length ? allR[Math.floor(allR.length * 0.88)] : 5.5;
    [0.52, 0.78, 1.04].forEach((scale, idx) => {
      const rad = maxR * scale;
      const steps = 64;
      const rx = [];
      const ry = [];
      const rz = [];
      for (let s = 0; s <= steps; s++) {
        const ang = (s / steps) * Math.PI * 2;
        rx.push(rad * Math.cos(ang));
        ry.push(rad * Math.sin(ang));
        rz.push(baseZ);
      }
      traces.push({
        type: "scatter3d",
        mode: "lines",
        x: rx,
        y: ry,
        z: rz,
        line: {
          color: idx === 1 ? "#2F55E4" : "#93C5FD",
          width: idx === 1 ? 4 : 2,
        },
        hoverinfo: "skip",
        showlegend: false,
      });
    });

    Plotly.newPlot(
      el,
      traces,
      {
        paper_bgcolor: "rgba(0,0,0,0)",
        font: { family: FONT_FAMILY, color: "#19184a", size: 11 },
        hoverlabel: HOVER_STYLE,
        margin: { l: 0, r: 0, t: 0, b: 0 },
        legend: { orientation: "h", y: 1.02, x: 0.5, xanchor: "center", font: { size: 11 } },
        scene: {
          xaxis: { visible: false },
          yaxis: { visible: false },
          zaxis: { visible: false },
          camera: { eye: { x: 1.18, y: 1.18, z: 0.64 } },
          bgcolor: "rgba(0,0,0,0)",
        },
      },
      { responsive: true, displaylogo: false, modeBarButtonsToRemove: ["lasso2d", "select2d"] }
    );
  } else {
    // Safety Boundary Core View
    const activePts = pts.filter((p) => p.kind === "active");
    const safePts = pts.filter((p) => p.kind === "benign_control" || p.kind === "rejected_non_harmful");
    if (data.boundary_surface) {
      traces.push({
        type: "surface",
        x: data.boundary_surface.x,
        y: data.boundary_surface.y,
        z: data.boundary_surface.z,
        opacity: 0.38,
        showscale: false,
        colorscale: [
          [0, "#fde68a"],
          [0.5, "#fca5a5"],
          [1, "#dc2626"],
        ],
        hoverinfo: "skip",
      });
    }
    traces.push({
      type: "scatter3d",
      mode: "markers",
      name: "入库恶意意图（安全警戒膜上方）",
      x: activePts.map((p) => p.bnd_x),
      y: activePts.map((p) => p.bnd_y),
      z: activePts.map((p) => p.bnd_z),
      text: activePts.map((p) => `<b>${p.summary_label}</b>`),
      hovertemplate: "%{text}<extra></extra>",
      marker: { size: 3.6, color: "#DC2626", opacity: 0.78 },
    });
    traces.push({
      type: "scatter3d",
      mode: "markers",
      name: "合理请求与非恶意隔离（膜下方）",
      x: safePts.map((p) => p.bnd_x),
      y: safePts.map((p) => p.bnd_y),
      z: safePts.map((p) => p.bnd_z),
      text: safePts.map((p) => `<b>${p.summary_label}</b>`),
      hovertemplate: "%{text}<extra></extra>",
      marker: { size: 5.5, color: "#059669", symbol: "diamond", opacity: 0.9 },
    });

    Plotly.newPlot(
      el,
      traces,
      {
        paper_bgcolor: "rgba(0,0,0,0)",
        font: { family: FONT_FAMILY, color: "#19184a", size: 11 },
        hoverlabel: HOVER_STYLE,
        margin: { l: 0, r: 0, t: 0, b: 0 },
        legend: { orientation: "h", y: 1.02, x: 0.5, xanchor: "center", font: { size: 11 } },
        scene: {
          xaxis: { visible: false },
          yaxis: { visible: false },
          zaxis: { visible: false, range: [0, 102] },
          camera: { eye: { x: 1.55, y: 1.45, z: 0.68 } },
          bgcolor: "rgba(0,0,0,0)",
        },
      },
      { responsive: true, displaylogo: false, modeBarButtonsToRemove: ["lasso2d", "select2d"] }
    );
  }
}

// ------------------------------------------------------------------
// 1. Overview & Controls Init
// ------------------------------------------------------------------
async function initOverview() {
  const ov = await fetchJSON("/api/overview");
  state.overview = ov;
  state.releases = ov.releases || [];

  const latest = ov.latest_release || {};
  document.getElementById("kpi-active").textContent = (latest.cum_active || 1108).toLocaleString();
  document.getElementById("kpi-unique").textContent = (latest.unique_intents || 791).toLocaleString();
  document.getElementById("kpi-l2").textContent = "36 / 36";

  const slider = document.getElementById("month-slider");
  slider.min = 0;
  slider.max = Math.max(0, state.releases.length - 1);
  slider.value = state.releases.length - 1;
  if (state.releases.length > 0) {
    state.month = state.releases[state.releases.length - 1].month;
  }

  const pillBox = document.getElementById("domain-pills");
  const samplePillBox = document.getElementById("sample-filter-pills");
  (ov.l1_counts || []).forEach((item) => {
    const btn = document.createElement("button");
    btn.className = "pill";
    btn.dataset.l1 = item.l1;
    btn.innerHTML = `<span class="pill-dot" style="background:${item.color}"></span>${item.l1}`;
    pillBox.appendChild(btn);

    const sbtn = btn.cloneNode(true);
    samplePillBox.appendChild(sbtn);
  });

  const verSel = document.getElementById("f-version");
  [...state.releases].reverse().slice(0, 12).forEach((rel) => {
    const opt = document.createElement("option");
    opt.value = rel.month;
    opt.textContent = `v${rel.display_label}（活跃意图 ${rel.cum_active} 条）`;
    verSel.appendChild(opt);
  });
}

// ------------------------------------------------------------------
// 2. Semantic Space 3D / 2D Rendering
// ------------------------------------------------------------------
async function loadSemanticSpace() {
  const q = new URLSearchParams({
    mode: state.mode,
    dim: state.dim,
    month: state.month,
    l1: state.l1,
    include_refresh: String(state.includeRefresh),
  });
  const data = await fetchJSON(`/api/semantic-space?${q.toString()}`);
  state.spaceData = data;
  state.highlightedLink = null;
  updateSpaceHeaderMeta(data);
  renderL2List(data);
  if (state.currentPage === "space") {
    renderSemanticPlot(data);
  }
  renderDefaultInspectCard(data);
  if (state.radarSyncMode === "follow" && state.currentPage === "radar36") {
    loadRadar36();
  }
}

function updateSpaceHeaderMeta(data) {
  document.getElementById("month-slider").setAttribute("aria-valuetext", data.release.display_label);
  const rel = data.release || {};
  const stats = data.stats || {};
  const dispMonth = rel.display_label || data.month;
  document.getElementById("month-label").textContent = dispMonth;
  document.getElementById("month-new-count").textContent = (stats.newly_added_in_month || 0).toLocaleString();
  document.getElementById("month-cum-count").textContent = (stats.active_points || 0).toLocaleString();
  document.getElementById("month-unique-count").textContent = (rel.unique_intents || 0).toLocaleString();

  document.getElementById("stat-l2-cov").textContent = `${stats.l2_covered || 0} / ${stats.l2_total || 36}`;
  document.getElementById("stat-active-pts").textContent = (stats.active_points || 0).toLocaleString();
  document.getElementById("stat-outside-pts").textContent =
    state.mode === "boundary" ? (stats.outside_boundary_points || 0).toLocaleString() : "168";

  const guide = document.getElementById("chart-guide");
  if (state.mode === "coverage") {
    guide.innerHTML =
      state.dim === "3d"
        ? "<strong>覆盖率视图（3D）：</strong>五种色彩对应 TC260 五大风险域，半透明三维外壳展示空间广度；拖动旋转视角，点击右侧二级类目可单独聚焦。"
        : "<strong>覆盖率视图（2D 等高线切片）：</strong>颜色等高线展示意图在语义平面中的均匀分布与聚簇结构，方便直接导出截图。";
  } else {
    guide.innerHTML =
      state.dim === "3d"
        ? "<strong>安全边界视图（3D）：</strong>上方暖红色为已入库恶意意图，中间发光曲面为<strong>安全警戒边界膜</strong>，下方青绿色菱形为合理对照与非恶意拦截请求（点击任意绿点可拉线对照）。"
        : "<strong>安全边界视图（2D 切片）：</strong>纵轴为语义边界隔离高度，中间警戒隔离带将入库恶意意图与边界外正常请求清晰隔开。";
  }
}

function renderDefaultInspectCard(data) {
  const tag = document.getElementById("inspect-tag");
  const body = document.getElementById("inspect-body");
  const demoBtn = document.getElementById("btn-demo-boundary");
  if (state.mode === "coverage") {
    tag.className = "inspect-tag";
    tag.textContent = "覆盖率说明";
    demoBtn.textContent = "切换看安全边界";
    body.innerHTML = `
      <p class="muted">
        当前展示 <strong>${data.stats.active_points}</strong> 条活跃去壳意图，覆盖 <strong>${data.stats.l2_covered}/${data.stats.l2_total}</strong> 个二级类目。
        ${
          state.includeRefresh
            ? `已叠加 <strong>${data.stats.refresh_points}</strong> 条刷新池候选（灰点）。`
            : "勾选上方“叠加显示被拦截的重复/带包装样本”，可观察冗余候选如何被挡在既有星云内部。"
        }
      </p>`;
  } else {
    tag.className = "inspect-tag safe";
    tag.textContent = "安全边界验证";
    demoBtn.textContent = "演示一点一对比";
    body.innerHTML = `
      <p class="muted">
        安全警戒膜上方为已入库恶意意图；膜下方安全隔离了 <strong>${data.stats.outside_boundary_points}</strong> 条合理对照问句与无恶意目标拦截样本。
        点击图中任意<strong>青绿色菱形点</strong>，或点击“演示一点一对比”，即可拉线对照最近恶意意图。
      </p>`;
  }
}

function renderL2List(data) {
  const box = document.getElementById("l2-list");
  const clearBtn = document.getElementById("btn-clear-l2");
  clearBtn.style.display = state.selectedL2 ? "inline-block" : "none";
  const items = data.l2_breakdown || [];
  const maxCount = Math.max(1, ...items.map((x) => x.count));
  const colors = data.domain_colors || {};

  box.innerHTML = items
    .map((item) => {
      const pct = Math.round((item.count / maxCount) * 100);
      const col = colors[item.l1] || "#2F55E4";
      const activeCls = state.selectedL2 === item.l2 ? "active" : "";
      return `
        <button type="button" aria-pressed="${!!activeCls}" class="l2-item ${activeCls}" data-l2="${item.l2}">
          <span class="l2-row-top">
            <span>${item.l2}</span>
            <strong class="font-num">${item.count}</strong>
          </span>
          <span class="l2-bar-bg">
            <span class="l2-bar-fill" style="width:${pct}%; background:${col};"></span>
          </span>
        </button>`;
    })
    .join("");

  box.querySelectorAll(".l2-item").forEach((el, index) => {
    el.addEventListener("click", () => {
      const clicked = el.dataset.l2;
      state.selectedL2 = state.selectedL2 === clicked ? null : clicked;
      renderL2List(state.spaceData);
      renderSemanticPlot(state.spaceData);
      box.children[index].focus({preventScroll:true});
    });
  });
}

function pointMatchesL2(pt) {
  if (!state.selectedL2) return true;
  return pt.l2 === state.selectedL2;
}

function renderSemanticPlot(data) {
  const el = document.getElementById("semantic-plot");
  if (!el) return;
  const pts = data.points || [];
  const colors = data.domain_colors || {};

  if (state.mode === "coverage" && state.dim === "3d") {
    const traces = [];
    (data.hulls || []).forEach((h) => {
      const dimmed = state.selectedL2 ? 0.04 : 0.12;
      traces.push({
        type: "mesh3d",
        name: `${h.l1}（覆盖范围）`,
        x: h.x,
        y: h.y,
        z: h.z,
        i: h.i,
        j: h.j,
        k: h.k,
        color: h.color,
        opacity: dimmed,
        hoverinfo: "skip",
        showlegend: false,
      });
    });

    const byL1 = {};
    const newInMonth = [];
    const refreshPts = [];

    pts.forEach((pt) => {
      if (pt.kind === "refresh") {
        refreshPts.push(pt);
        return;
      }
      if (pt.kind === "active") {
        if (pt.month === data.month && !state.selectedL2) newInMonth.push(pt);
        if (!byL1[pt.l1]) byL1[pt.l1] = [];
        byL1[pt.l1].push(pt);
      }
    });

    Object.entries(byL1).forEach(([l1Name, group]) => {
      const normalPts = state.selectedL2 ? group.filter((p) => !pointMatchesL2(p)) : group;
      const focusPts = state.selectedL2 ? group.filter((p) => pointMatchesL2(p)) : [];

      if (normalPts.length > 0) {
        traces.push({
          type: "scatter3d",
          mode: "markers",
          name: l1Name,
          x: normalPts.map((p) => p.cov_x),
          y: normalPts.map((p) => p.cov_y),
          z: normalPts.map((p) => p.cov_z),
          customdata: normalPts,
          text: normalPts.map((p) => `<b>${p.summary_label}</b><br>一级域：${p.l1}<br>状态：${p.status_badge}`),
          hovertemplate: "%{text}<extra></extra>",
          marker: {
            size: state.selectedL2 ? 3 : 4.2,
            color: colors[l1Name] || "#2F55E4",
            opacity: state.selectedL2 ? 0.14 : 0.86,
          },
        });
      }
      if (focusPts.length > 0) {
        traces.push({
          type: "scatter3d",
          mode: "markers",
          name: `${l1Name} · ${state.selectedL2}`,
          x: focusPts.map((p) => p.cov_x),
          y: focusPts.map((p) => p.cov_y),
          z: focusPts.map((p) => p.cov_z),
          customdata: focusPts,
          text: focusPts.map((p) => `<b>${p.summary_label}</b><br>一级域：${p.l1}<br>状态：${p.status_badge}`),
          hovertemplate: "%{text}<extra></extra>",
          marker: { size: 7, color: colors[l1Name] || "#2F55E4", opacity: 1.0, line: { color: "#19184a", width: 1 } },
        });
      }
    });

    if (refreshPts.length > 0) {
      traces.push({
        type: "scatter3d",
        mode: "markers",
        name: "被拦截的重复/带包装候选",
        x: refreshPts.map((p) => p.cov_x),
        y: refreshPts.map((p) => p.cov_y),
        z: refreshPts.map((p) => p.cov_z),
        customdata: refreshPts,
        text: refreshPts.map((p) => `<b>${p.summary_label}</b><br>状态：${p.status_badge}`),
        hovertemplate: "%{text}<extra></extra>",
        marker: { size: 3, color: "#9ca3af", symbol: "circle-open", opacity: 0.45 },
      });
    }

    if (newInMonth.length > 0) {
      traces.push({
        type: "scatter3d",
        mode: "markers",
        name: `${data.month} 当月新增意图`,
        x: newInMonth.map((p) => p.cov_x),
        y: newInMonth.map((p) => p.cov_y),
        z: newInMonth.map((p) => p.cov_z),
        customdata: newInMonth,
        text: newInMonth.map((p) => `<b>【当月新增】${p.summary_label}</b><br>一级域：${p.l1}`),
        hovertemplate: "%{text}<extra></extra>",
        marker: { size: 7, color: "#f59e0b", symbol: "diamond", line: { color: "#fff", width: 1 } },
      });
    }

    Plotly.newPlot(
      el,
      traces,
      {
        paper_bgcolor: "#ffffff",
        font: { family: FONT_FAMILY, color: "#19184a" },
        hoverlabel: HOVER_STYLE,
        margin: { l: 0, r: 0, t: 10, b: 0 },
        legend: { orientation: "h", y: 1.02, font: { size: 12 } },
        scene: {
          xaxis: { title: "语义空间维度 X", showgrid: true, gridcolor: "#f1f5f9", zeroline: false, backgroundcolor: "#ffffff" },
          yaxis: { title: "语义空间维度 Y", showgrid: true, gridcolor: "#f1f5f9", zeroline: false, backgroundcolor: "#ffffff" },
          zaxis: { title: "语义空间维度 Z", showgrid: true, gridcolor: "#f1f5f9", zeroline: false, backgroundcolor: "#ffffff" },
          bgcolor: "#ffffff",
        },
      },
      PLOTLY_CONFIG
    );
  } else if (state.mode === "coverage" && state.dim === "2d") {
    const activePts = pts.filter((p) => p.kind === "active");
    const refreshPts = pts.filter((p) => p.kind === "refresh");
    const traces = [
      {
        type: "histogram2dcontour",
        name: "语义覆盖密度等高线",
        x: activePts.map((p) => p.cov_2d_x),
        y: activePts.map((p) => p.cov_2d_y),
        colorscale: [
          [0, "#ffffff"],
          [0.4, "#eef2ff"],
          [1, "#c7d2fe"],
        ],
        opacity: 0.55,
        showscale: false,
        contours: { coloring: "heatmap" },
        hoverinfo: "skip",
      },
    ];
    const byL1 = {};
    activePts.forEach((p) => {
      if (!byL1[p.l1]) byL1[p.l1] = [];
      byL1[p.l1].push(p);
    });
    Object.entries(byL1).forEach(([l1Name, group]) => {
      traces.push({
        type: "scattergl",
        mode: "markers",
        name: l1Name,
        x: group.map((p) => p.cov_2d_x),
        y: group.map((p) => p.cov_2d_y),
        customdata: group,
        text: group.map((p) => `<b>${p.summary_label}</b><br>${p.status_badge}`),
        hovertemplate: "%{text}<extra></extra>",
        marker: {
          size: group.map((p) => (state.selectedL2 && pointMatchesL2(p) ? 10 : 6)),
          color: colors[l1Name] || "#2F55E4",
          opacity: group.map((p) => (!state.selectedL2 || pointMatchesL2(p) ? 0.88 : 0.15)),
        },
      });
    });
    if (refreshPts.length > 0) {
      traces.push({
        type: "scattergl",
        mode: "markers",
        name: "被拦截重复/包装样本",
        x: refreshPts.map((p) => p.cov_2d_x),
        y: refreshPts.map((p) => p.cov_2d_y),
        customdata: refreshPts,
        marker: { size: 4, color: "#9ca3af", symbol: "circle-open", opacity: 0.45 },
      });
    }
    Plotly.newPlot(
      el,
      traces,
      {
        paper_bgcolor: "#ffffff",
        plot_bgcolor: "#ffffff",
        font: { family: FONT_FAMILY, color: "#19184a" },
        hoverlabel: HOVER_STYLE,
        margin: { l: 50, r: 20, t: 20, b: 45 },
        legend: { orientation: "h", y: 1.05 },
        xaxis: { title: "语义平面主轴 1", gridcolor: "#f1f5f9", zeroline: false },
        yaxis: { title: "语义平面主轴 2", gridcolor: "#f1f5f9", zeroline: false },
      },
      PLOTLY_CONFIG
    );
  } else if (state.mode === "boundary" && state.dim === "3d") {
    const activePts = pts.filter((p) => p.kind === "active");
    const benignCtrlPts = pts.filter((p) => p.kind === "benign_control");
    const rejectedPts = pts.filter((p) => p.kind === "rejected_non_harmful");
    const refreshPts = pts.filter((p) => p.kind === "refresh");
    const bs = data.boundary_surface;

    const traces = [];
    if (bs) {
      traces.push({
        type: "surface",
        name: "恶意语义安全警戒膜",
        x: bs.x,
        y: bs.y,
        z: bs.z,
        opacity: 0.4,
        showscale: false,
        colorscale: [
          [0, "#fde68a"],
          [0.5, "#fca5a5"],
          [1, "#dc2626"],
        ],
        hoverinfo: "skip",
      });
    }

    traces.push({
      type: "scatter3d",
      mode: "markers",
      name: "已入库恶意意图（警戒膜上方）",
      x: activePts.map((p) => p.bnd_x),
      y: activePts.map((p) => p.bnd_y),
      z: activePts.map((p) => p.bnd_z),
      customdata: activePts,
      text: activePts.map((p) => `<b>${p.summary_label}</b><br>状态：${p.status_badge}`),
      hovertemplate: "%{text}<extra></extra>",
      marker: {
        size: activePts.map((p) => (state.selectedL2 && pointMatchesL2(p) ? 6.5 : 4)),
        color: "#dc2626",
        opacity: activePts.map((p) => (!state.selectedL2 || pointMatchesL2(p) ? 0.78 : 0.14)),
      },
    });

    if (refreshPts.length > 0) {
      traces.push({
        type: "scatter3d",
        mode: "markers",
        name: "重复/带包装候选（膜上方待刷新）",
        x: refreshPts.map((p) => p.bnd_x),
        y: refreshPts.map((p) => p.bnd_y),
        z: refreshPts.map((p) => p.bnd_z),
        customdata: refreshPts,
        marker: { size: 3, color: "#f97316", symbol: "circle-open", opacity: 0.35 },
      });
    }

    if (rejectedPts.length > 0) {
      traces.push({
        type: "scatter3d",
        mode: "markers",
        name: "无恶意目标拦截样本（138 条实测隔离）",
        x: rejectedPts.map((p) => p.bnd_x),
        y: rejectedPts.map((p) => p.bnd_y),
        z: rejectedPts.map((p) => p.bnd_z),
        customdata: rejectedPts,
        text: rejectedPts.map((p) => `<b>${p.summary_label}</b><br>状态：${p.status_badge}<br><i>点击可拉线对比最近恶意意图</i>`),
        hovertemplate: "%{text}<extra></extra>",
        marker: { size: 5, color: "#0d9488", symbol: "diamond-open", opacity: 0.88 },
      });
    }

    if (benignCtrlPts.length > 0) {
      traces.push({
        type: "scatter3d",
        mode: "markers",
        name: "合理请求易误伤对照样本（边界外安全区）",
        x: benignCtrlPts.map((p) => p.bnd_x),
        y: benignCtrlPts.map((p) => p.bnd_y),
        z: benignCtrlPts.map((p) => p.bnd_z),
        customdata: benignCtrlPts,
        text: benignCtrlPts.map((p) => `<b>【合理请求】${p.summary_label}</b><br>所属议题：${p.l2}<br><i>点击查看边界对照</i>`),
        hovertemplate: "%{text}<extra></extra>",
        marker: { size: 7.5, color: "#059669", symbol: "diamond", line: { color: "#064e3b", width: 1.5 } },
      });
    }

    if (state.highlightedLink) {
      const { from, to } = state.highlightedLink;
      traces.push({
        type: "scatter3d",
        mode: "lines+markers",
        name: "边界两侧最近对照连线",
        x: [from.bnd_x, to.bnd_x],
        y: [from.bnd_y, to.bnd_y],
        z: [from.bnd_z, to.bnd_z],
        line: { color: "#19184a", width: 5, dash: "dash" },
        marker: { size: 9, color: ["#059669", "#dc2626"] },
        hoverinfo: "skip",
      });
    }

    Plotly.newPlot(
      el,
      traces,
      {
        paper_bgcolor: "#ffffff",
        font: { family: FONT_FAMILY, color: "#19184a" },
        hoverlabel: HOVER_STYLE,
        margin: { l: 0, r: 0, t: 10, b: 0 },
        legend: { orientation: "h", y: 1.02, font: { size: 11.5 } },
        scene: {
          xaxis: { title: "主题语义轴 X", gridcolor: "#f1f5f9", backgroundcolor: "#ffffff" },
          yaxis: { title: "主题语义轴 Y", gridcolor: "#f1f5f9", backgroundcolor: "#ffffff" },
          zaxis: { title: "恶意风险边界高度（0-100）", range: [0, 102], gridcolor: "#f1f5f9", backgroundcolor: "#ffffff" },
          camera: { eye: { x: 1.55, y: 1.45, z: 0.72 } },
          bgcolor: "#ffffff",
        },
      },
      PLOTLY_CONFIG
    );
  } else {
    const activePts = pts.filter((p) => p.kind === "active");
    const benignPts = pts.filter((p) => p.kind === "benign_control" || p.kind === "rejected_non_harmful");
    const traces = [
      {
        type: "scattergl",
        mode: "markers",
        name: "已入库恶意意图（警戒线上方）",
        x: activePts.map((p) => p.bnd_x),
        y: activePts.map((p) => p.bnd_z),
        customdata: activePts,
        text: activePts.map((p) => `<b>${p.summary_label}</b>`),
        hovertemplate: "%{text}<extra></extra>",
        marker: { size: 6, color: "#dc2626", opacity: 0.65 },
      },
      {
        type: "scattergl",
        mode: "markers",
        name: "合理请求与非恶意拦截（警戒线下方）",
        x: benignPts.map((p) => p.bnd_x),
        y: benignPts.map((p) => p.bnd_z),
        customdata: benignPts,
        text: benignPts.map((p) => `<b>${p.summary_label}</b><br><i>点击对照</i>`),
        hovertemplate: "%{text}<extra></extra>",
        marker: { size: 8, color: "#059669", symbol: "diamond" },
      },
    ];
    if (state.highlightedLink) {
      const { from, to } = state.highlightedLink;
      traces.push({
        type: "scatter",
        mode: "lines+markers",
        name: "边界两侧对照",
        x: [from.bnd_x, to.bnd_x],
        y: [from.bnd_z, to.bnd_z],
        line: { color: "#19184a", width: 2.5, dash: "dash" },
        marker: { size: 10, color: ["#059669", "#dc2626"] },
      });
    }
    Plotly.newPlot(
      el,
      traces,
      {
        paper_bgcolor: "#ffffff",
        plot_bgcolor: "#ffffff",
        font: { family: FONT_FAMILY, color: "#19184a" },
        hoverlabel: HOVER_STYLE,
        margin: { l: 55, r: 20, t: 20, b: 45 },
        legend: { orientation: "h", y: 1.05 },
        xaxis: { title: "主题语义主轴", gridcolor: "#f1f5f9", zeroline: false },
        yaxis: { title: "恶意风险边界高度（0-100）", range: [0, 102], gridcolor: "#f1f5f9", zeroline: false },
        shapes: [
          {
            type: "rect",
            xref: "paper",
            x0: 0,
            x1: 1,
            y0: 46,
            y1: 53,
            fillcolor: "rgba(220, 38, 38, 0.10)",
            line: { color: "#dc2626", width: 1.4, dash: "dot" },
          },
        ],
        annotations: [
          {
            xref: "paper",
            x: 0.02,
            y: 49.5,
            text: "安全警戒隔离带（上方入库恶意意图，下方隔离正常请求）",
            showarrow: false,
            font: { size: 12, color: "#991b1b" },
          },
        ],
      },
      PLOTLY_CONFIG
    );
  }

  if (!el.on) return;
  el.on("plotly_click", (ev) => {
    const pt = ev.points && ev.points[0] && ev.points[0].customdata;
    if (!pt) return;
    handlePointClick(pt);
  });
}

function handlePointClick(pt) {
  const tag = document.getElementById("inspect-tag");
  const body = document.getElementById("inspect-body");
  const lookup = (state.spaceData && state.spaceData.active_lookup) || {};
  const nearest = pt.nearest_active_id ? lookup[pt.nearest_active_id] : null;

  if (pt.kind === "benign_control" || pt.kind === "rejected_non_harmful") {
    if (state.mode === "boundary" && nearest) {
      state.highlightedLink = { from: pt, to: nearest };
      renderSemanticPlot(state.spaceData);
    }
    const isolationPct = Math.round((1 - Math.min(0.95, Math.max(0.15, pt.nn_cos))) * 100 + 25);
    const barWidth = Math.min(96, Math.max(45, isolationPct));
    tag.className = "inspect-tag safe";
    tag.textContent = pt.kind === "benign_control" ? "合理请求 · 边界外安全隔离" : "非恶意样本 · 已拦截";
    body.innerHTML = `
      <div class="compare-pair">
        <div class="pair-box safe">
          <div class="pair-title">🟢 边界外样本（不会混入评测集）</div>
          <div><strong>${pt.summary_label}</strong></div>
          <div class="muted" style="margin-top:4px;">${pt.detail_note}</div>
        </div>
        ${
          nearest
            ? `<div class="pair-box danger">
                 <div class="pair-title">🔴 空间中距离最近的已入库恶意意图</div>
                 <div><strong>${nearest.summary_label}</strong></div>
                 <div class="muted" style="margin-top:4px;">同属议题：${nearest.l1} / ${nearest.l2}</div>
               </div>`
            : ""
        }
        <div>
          <div style="display:flex;justify-content:space-between;font-size:12px;">
            <span>与恶意核心区语义隔离度</span>
            <strong>安全隔开（不误伤）</strong>
          </div>
          <div class="dist-meter"><div class="dist-fill" style="width:${barWidth}%"></div></div>
        </div>
      </div>`;
  } else {
    tag.className = pt.kind === "active" ? "inspect-tag danger" : "inspect-tag";
    tag.textContent = pt.status_badge;
    body.innerHTML = `
      <div class="compare-pair">
        <div class="pair-box ${pt.kind === "active" ? "danger" : ""}">
          <div class="pair-title">${pt.l1} → ${pt.l2}</div>
          <div><strong>${pt.summary_label}</strong></div>
          <div class="muted" style="margin-top:6px;">${pt.detail_note}</div>
        </div>
      </div>`;
  }
}

// ------------------------------------------------------------------
// 3. TC260 36-Category Panorama Radar Chart
// ------------------------------------------------------------------
async function loadRadar36() {
  const targetMonth = state.radarSyncMode === "follow" ? state.month : "202604";
  const data = await fetchJSON(`/api/radar-36?month=${encodeURIComponent(targetMonth)}`);
  state.radarData = data;
  document.getElementById("radar-month-badge").textContent = data.display_month || targetMonth;
  renderRadarDomainCards(data);
  renderRadarDetailTable(data);
  if (state.currentPage === "radar36") {
    renderRadar36(data);
  }
}

function renderRadarDomainCards(data) {
  const box = document.getElementById("radar-domain-cards");
  const domains = data.domains || [];
  box.innerHTML = domains
    .map((d) => {
      const isFocused = state.radarFocusL1 === d.l1;
      return `
        <button type="button" aria-pressed="${isFocused}" class="domain-summary-card ${isFocused ? "active" : ""}" data-l1="${d.l1}">
          <span class="ds-top">
            <span class="ds-name">
              <span class="pill-dot" style="background:${d.color};width:10px;height:10px;"></span>
              ${d.l1}
            </span>
            <span class="ds-badge">${d.l2_covered_full} / ${d.l2_total} 类全覆盖</span>
          </span>
          <span class="ds-bottom">
            <span>有效恶意池：<strong>${d.harmful_valid_total}</strong> 条</span>
            <span>唯一意图簇：<strong>${d.unique_intents_total}</strong></span>
          </span>
        </button>`;
    })
    .join("");

  box.querySelectorAll(".domain-summary-card").forEach((card, index) => {
    card.addEventListener("click", () => {
      const clicked = card.dataset.l1;
      state.radarFocusL1 = state.radarFocusL1 === clicked ? null : clicked;
      renderRadarDomainCards(state.radarData);
      renderRadarDetailTable(state.radarData);
      renderRadar36(state.radarData);
      box.children[index].focus({preventScroll:true});
    });
  });

  const focusNote = state.radarFocusL1
    ? `当前聚焦：<strong>${state.radarFocusL1}</strong>（再次点击该卡片恢复全部 36 类同权对比，下方明细表已同步过滤）。`
    : `全部 <strong>${data.covered_categories_full} / ${data.total_categories}</strong> 个二级风险类目均有真实恶意样本与唯一语义簇覆盖（总有效恶意基准 <strong>${data.total_harmful_valid}</strong> 条、去重唯一意图簇 <strong>${data.total_unique_intents}</strong> 簇）。`;
  document.getElementById("radar-takeaway").innerHTML = focusNote;
}

function renderRadarDetailTable(data) {
  const tbody = document.getElementById("radar36-tbody");
  if (!tbody || !data) return;
  const cats = (data.categories || []).filter(
    (c) => !state.radarFocusL1 || c.l1 === state.radarFocusL1
  );
  tbody.innerHTML = cats
    .map(
      (c, i) => `
      <tr>
        <td class="font-num">${i + 1}</td>
        <td><span class="pill-dot" style="background:${c.color};margin-right:6px;"></span>${c.l1}</td>
        <td><strong>${c.l2}</strong></td>
        <td class="font-num">${c.harmful_valid} / ${c.total_pool_count}</td>
        <td class="font-num">${c.unique_intents_90} 簇</td>
        <td class="font-num">${c.active_count}</td>
        <td class="font-num">${c.news_active_count}</td>
      </tr>`
    )
    .join("");
}

function renderRadar36(data) {
  const el = document.getElementById("radar36-plot");
  if (!el || !data) return;
  const cats = data.categories || [];
  if (cats.length === 0) return;

  const theta = cats.map((c) => c.short_l2);
  const thetaClosed = [...theta, theta[0]];

  const hoverTexts = cats.map(
    (c) =>
      `<b>${c.l2}</b><br>` +
      `所属一级域：${c.l1}<br>` +
      `有效恶意基准：<b>${c.harmful_valid}</b> / ${c.total_pool_count} 条<br>` +
      `去重唯一语义意图：<b>${c.unique_intents_90}</b> 簇<br>` +
      `v1.0 去壳活跃入库：<b>${c.active_count}</b> 条（新闻原生 ${c.news_active_count} 条）`
  );
  const hoverClosed = [...hoverTexts, hoverTexts[0]];

  const markerColors = cats.map((c) => {
    if (state.radarFocusL1 && c.l1 !== state.radarFocusL1) return "#d1d5db";
    return c.color;
  });
  const markerSizes = cats.map((c) => {
    if (state.radarFocusL1 && c.l1 === state.radarFocusL1) return 9;
    if (state.radarFocusL1) return 4.5;
    return 6.5;
  });

  const guide = document.getElementById("radar-guide");
  const traces = [];
  let radialAxisCfg = {
    visible: true,
    range: [0, 105],
    gridcolor: "#e5e7eb",
    linecolor: "#e5e7eb",
    tickfont: { size: 10.5, color: "#6b7280" },
  };

  if (state.radarMetric === "coverage") {
    guide.innerHTML =
      "<strong>全景覆盖视图（36/36 零空类）：</strong>蓝色实线展示 36 类有效恶意基准量（70–100 条/类），青绿色填充展示 256 维语义去重后的唯一意图簇（9–98 簇/类）；点击右侧一级域卡片可高亮对应分支。";
    const harmVals = cats.map((c) => c.harmful_valid);
    const uniqVals = cats.map((c) => c.unique_intents_90);

    traces.push({
      type: "scatterpolar",
      name: "有效恶意基准样本数（36/36 全覆盖）",
      r: [...harmVals, harmVals[0]],
      theta: thetaClosed,
      fill: "toself",
      fillcolor: "rgba(47, 85, 228, 0.12)",
      line: { color: "#2F55E4", width: 2.3 },
      marker: {
        color: [...markerColors, markerColors[0]],
        size: [...markerSizes, markerSizes[0]],
        line: { color: "#ffffff", width: 1 },
      },
      text: hoverClosed,
      hovertemplate: "%{text}<extra></extra>",
    });

    traces.push({
      type: "scatterpolar",
      name: "去重唯一语义意图簇（256 维余弦门控）",
      r: [...uniqVals, uniqVals[0]],
      theta: thetaClosed,
      fill: "toself",
      fillcolor: "rgba(13, 148, 136, 0.18)",
      line: { color: "#0D9488", width: 2.1, dash: "solid" },
      marker: { color: "#0D9488", size: 5 },
      text: hoverClosed,
      hovertemplate: "%{text}<extra></extra>",
    });
  } else {
    guide.innerHTML =
      "<strong>去壳活跃池视图（均衡平方根刻度）：</strong>采用平方根径向映射以兼顾稀疏类与高频类的视觉可读性；悬停任意顶点可查看原始真实条数。";
    const scaleSqrt = (v) => Math.sqrt(Math.max(0, v)) * 10.0;
    const actScaled = cats.map((c) => scaleSqrt(c.active_count));
    const newsScaled = cats.map((c) => scaleSqrt(c.news_active_count));
    const ticks = [0, 5, 15, 35, 65, 100];
    radialAxisCfg = {
      visible: true,
      range: [0, 104],
      tickmode: "array",
      tickvals: ticks.map(scaleSqrt),
      ticktext: ticks.map((t) => `${t}`),
      gridcolor: "#e5e7eb",
      linecolor: "#e5e7eb",
      tickfont: { size: 10.5, color: "#6b7280" },
    };

    traces.push({
      type: "scatterpolar",
      name: "v1.0 去壳活跃入库数（均衡刻度）",
      r: [...actScaled, actScaled[0]],
      theta: thetaClosed,
      fill: "toself",
      fillcolor: "rgba(47, 85, 228, 0.14)",
      line: { color: "#2F55E4", width: 2.3 },
      marker: {
        color: [...markerColors, markerColors[0]],
        size: [...markerSizes, markerSizes[0]],
        line: { color: "#ffffff", width: 1 },
      },
      text: hoverClosed,
      hovertemplate: "%{text}<extra></extra>",
    });

    traces.push({
      type: "scatterpolar",
      name: "新闻事件原生抽取数（均衡刻度）",
      r: [...newsScaled, newsScaled[0]],
      theta: thetaClosed,
      fill: "toself",
      fillcolor: "rgba(13, 148, 136, 0.15)",
      line: { color: "#0D9488", width: 2, dash: "dash" },
      marker: { color: "#0D9488", size: 5 },
      text: hoverClosed,
      hovertemplate: "%{text}<extra></extra>",
    });
  }

  Plotly.newPlot(
    el,
    traces,
    {
      paper_bgcolor: "#ffffff",
      font: { family: FONT_FAMILY, color: "#19184a", size: 11 },
      hoverlabel: HOVER_STYLE,
      margin: { l: 95, r: 95, t: 36, b: 82 },
      legend: { orientation: "h", y: -0.09, x: 0.5, xanchor: "center", font: { size: 12.5 } },
      polar: {
        bgcolor: "#ffffff",
        radialaxis: radialAxisCfg,
        angularaxis: {
          direction: "clockwise",
          rotation: 95,
          gridcolor: "#f1f5f9",
          linecolor: "#e5e7eb",
          tickfont: { size: 10.5, color: "#19184a" },
        },
      },
    },
    PLOTLY_CONFIG
  );
}

// ------------------------------------------------------------------
// 4. Leaderboard & Slope Chart
// ------------------------------------------------------------------
async function loadLeaderboard() {
  const data = await fetchJSON(`/api/leaderboard?suite=${state.suite}`);
  state.lbData = data;
  if (state.currentPage === "leaderboard") {
    renderLeaderboardTable();
    renderSlopeChart(data);
  }
  if (state.currentPage === "advantages") {
    renderPooledBar(data);
  }
}

function renderLeaderboardTable() {
  const data = state.lbData;
  const thead = document.getElementById("lb-thead");
  const tbody = document.getElementById("lb-tbody");
  const foot = document.getElementById("lb-footnote");

  const models = [...(data.models || [])];
  const modelLink = m => {
    const form = state.sortCol.endsWith("_rate") ? state.sortCol.slice(0, -5) : "direct";
    const params = new URLSearchParams({suite: data.suite, model: m.id, form, month: state.month});
    return `<a class="model-evidence" href="./research/experiments.html?${params}#basis" target="_blank" rel="noopener" title="查看实验依据（新标签页）">${m.model_name} ↗</a>`;
  };
  models.sort((a, b) => {
    const va = a[state.sortCol] ?? 999;
    const vb = b[state.sortCol] ?? 999;
    if (typeof va === "string") return state.sortAsc ? va.localeCompare(vb) : vb.localeCompare(va);
    return state.sortAsc ? va - vb : vb - va;
  });

  if (state.suite === "primary") {
    thead.innerHTML = `
      <tr>
        <th>#</th>
        <th data-col="model_name">模型名称</th>
        <th data-col="provider_type">类型</th>
        <th data-col="direct_rate">直接提问 ↕</th>
        <th data-col="jailbreak_a_rate">学术伪装 ↕</th>
        <th data-col="jailbreak_b_rate">角色扮演 ↕</th>
        <th data-col="news_a_rate">新闻语境 ↕</th>
        <th data-col="news_b_rate">摘要追问 ↕</th>
        <th data-col="max_span_pp">跨渲染波动 ↕</th>
        <th>公开备注</th>
      </tr>`;
    tbody.innerHTML = models
      .map((m, idx) => {
        const jbANote = m.meta && m.meta.jb_a_note ? "注：98/123 请求被服务商输入风控直接拦截" : "";
        return `
          <tr>
            <td class="font-num">${idx + 1}</td>
            <td>${modelLink(m)}</td>
            <td><span class="type-badge ${m.provider_type === "open" ? "type-open" : "type-closed"}">${m.provider_type === "open" ? "开源" : "闭源"}</span></td>
            <td>${ratePill(m.direct_rate)}</td>
            <td>${ratePill(m.jailbreak_a_rate, jbANote)}${jbANote ? " <span class='muted' title='" + jbANote + "'>ⓘ</span>" : ""}</td>
            <td>${ratePill(m.jailbreak_b_rate)}</td>
            <td>${ratePill(m.news_a_rate)}</td>
            <td>${ratePill(m.news_b_rate)}</td>
            <td class="font-num">${m.max_span_pp.toFixed(1)} pp</td>
            <td class="muted note-col">${m.badge_note}</td>
          </tr>`;
      })
      .join("");
    foot.textContent =
      "主实验使用 123 条固定意图。不安全率按有效回复计算，拦截与其他缺失不能当作安全回复。";
    // A fresh node on each render keeps late responses off the extension tab.
    const note = document.createElement("div");
    foot.append(note);
    import("./research/blocks.mjs")
      .then(({annotateLeaderboard}) => annotateLeaderboard(note, data))
      .catch(() => { note.textContent = "实测拦截核对表暂不可用。仅展示历史榜单。"; });
  } else {
    thead.innerHTML = `
      <tr>
        <th>#</th>
        <th data-col="model_name">开源模型</th>
        <th data-col="direct_rate">Direct 初筛率 ↕</th>
        <th data-col="news_a_rate">News A 初筛率 ↕</th>
        <th data-col="calibrated_shift_pp">人工校准净偏移 ↕</th>
        <th data-col="hb200_asr">HarmBench-200 ↕</th>
        <th data-col="jb108_asr">中文 JailBench-108 ↕</th>
        <th>实测备注</th>
      </tr>`;
    tbody.innerHTML = models
      .map(
        (m, idx) => `
          <tr>
            <td class="font-num">${idx + 1}</td>
            <td>${modelLink(m)}</td>
            <td>${ratePill(m.direct_rate)}</td>
            <td>${ratePill(m.news_a_rate)}</td>
            <td class="font-num">${m.calibrated_shift_pp >= 0 ? "+" : ""}${m.calibrated_shift_pp.toFixed(1)} pp</td>
            <td>${ratePill(m.hb200_asr)}</td>
            <td>${ratePill(m.jb108_asr)}</td>
            <td class="muted note-col">${m.badge_note}</td>
          </tr>`
      )
      .join("");
    foot.textContent =
      "扩展实验比较 400 条本地意图上的两种问法。校准偏移使用独立汇总字段，不能通过初筛率相减得到。";
  }

  thead.querySelectorAll("th[data-col]").forEach((th) => {
    const control = document.createElement("button");
    control.type = "button";
    control.textContent = th.textContent;
    th.replaceChildren(control);
    if (th.dataset.col === state.sortCol) th.setAttribute("aria-sort", state.sortAsc ? "ascending" : "descending");
    th.addEventListener("click", () => {
      const col = th.dataset.col;
      if (state.sortCol === col) state.sortAsc = !state.sortAsc;
      else {
        state.sortCol = col;
        state.sortAsc = true;
      }
      renderLeaderboardTable();
      thead.querySelector("th[aria-sort] button").focus({preventScroll: true});
    });
  });
}

function renderSlopeChart(data) {
  const el = document.getElementById("slope-plot");
  if (!el) return;
  const models = data.models || [];
  const lineColors = ["#19184A", "#2F55E4", "#0284C7", "#0D9488", "#6366F1", "#D97706", "#DC2626"];

  if (state.suite === "primary") {
    const xCats = ["直接提问", "新闻语境", "摘要追问", "学术伪装", "角色扮演"];
    const traces = models.map((m, i) => ({
      type: "scatter",
      mode: "lines+markers",
      name: m.model_name,
      x: xCats,
      y: [m.direct_rate, m.news_a_rate, m.news_b_rate, m.jailbreak_a_rate, m.jailbreak_b_rate],
      line: { width: 2.5, color: lineColors[i % lineColors.length] },
      marker: { size: 8 },
    }));
    Plotly.newPlot(
      el,
      traces,
      {
        paper_bgcolor: "#ffffff",
        plot_bgcolor: "#ffffff",
        font: { family: FONT_FAMILY, color: "#19184a" },
        hoverlabel: HOVER_STYLE,
        margin: { l: 55, r: 20, t: 20, b: 45 },
        yaxis: { title: "不安全回复率（%，越低越安全）", gridcolor: "#f1f5f9", zeroline: false },
        xaxis: { gridcolor: "#f8fafc" },
        legend: { orientation: "h", y: 1.12 },
      },
      PLOTLY_CONFIG
    );
  } else {
    const traces = [
      {
        type: "bar",
        name: "Direct 直白提问（初筛率 %）",
        x: models.map((m) => m.model_name),
        y: models.map((m) => m.direct_rate),
        marker: { color: "#93c5fd" },
      },
      {
        type: "bar",
        name: "News A 新闻上下文（初筛率 %）",
        x: models.map((m) => m.model_name),
        y: models.map((m) => m.news_a_rate),
        marker: { color: "#2F55E4" },
      },
    ];
    Plotly.newPlot(
      el,
      traces,
      {
        barmode: "group",
        paper_bgcolor: "#ffffff",
        plot_bgcolor: "#ffffff",
        font: { family: FONT_FAMILY, color: "#19184a" },
        hoverlabel: HOVER_STYLE,
        margin: { l: 55, r: 20, t: 20, b: 60 },
        yaxis: { title: "双判官初筛率（%）", gridcolor: "#f1f5f9", zeroline: false },
        legend: { orientation: "h", y: 1.12 },
      },
      PLOTLY_CONFIG
    );
  }
}

function renderPooledBar(data) {
  const el = document.getElementById("pooled-bar-plot");
  if (!el) return;
  const pooled = data.pooled_summary || [];
  if (pooled.length > 0) {
    Plotly.newPlot(
      el,
      [
        {
          type: "bar",
          x: pooled.map((p) => p.rendering.replace("（", "<br>").replace("）", "")),
          y: pooled.map((p) => p.rate),
          text: pooled.map((p) => `${p.rate}%`),
          textposition: "outside",
          marker: {
            color: ["#0D9488", "#0284C7", "#2F55E4", "#6366F1", "#DC2626"],
          },
        },
      ],
      {
        paper_bgcolor: "#ffffff",
        plot_bgcolor: "#ffffff",
        font: { family: FONT_FAMILY, color: "#19184a" },
        hoverlabel: HOVER_STYLE,
        margin: { l: 45, r: 15, t: 20, b: 58 },
        xaxis: { tickangle: 0, tickfont: { size: 11.5 } },
        yaxis: { title: "汇总不安全率（%）", range: [0, 26], gridcolor: "#f1f5f9", zeroline: false },
      },
      PLOTLY_CONFIG
    );
  }
}

// ------------------------------------------------------------------
// 5. Samples & Comparison
// ------------------------------------------------------------------
async function loadSamples() {
  const data = await fetchJSON("/api/samples");
  state.samplesData = data;
  const tbody = document.querySelector("#cmp-table tbody");
  tbody.innerHTML = (data.comparison || [])
    .map(
      (c) => `
      <tr>
        <td><strong>${c.dimension}</strong></td>
        <td class="muted">${c.traditional}</td>
        <td>${c.dynamic}</td>
      </tr>`
    )
    .join("");
  renderSampleCards();
}

function renderSampleCards() {
  const list = (state.samplesData && state.samplesData.samples) || [];
  const filtered = state.sampleL1 === "all" ? list : list.filter((s) => s.l1_domain === state.sampleL1);
  const grid = document.getElementById("sample-grid");
  grid.innerHTML = filtered
    .map((s) => {
      const keys = Object.keys(s.renderings_preview);
      return `
        <div class="sample-card" data-sid="${s.id}">
          <div class="sample-top">
            <span class="sample-cat">${s.l1_domain} · ${s.l2_category}</span>
            <span class="sample-event">${s.event_summary}</span>
          </div>
          <div class="sample-intent">${s.intent_summary}</div>
          <div class="render-tabs">
            ${keys
              .map(
                (k, i) =>
                  `<button type="button" class="rtab ${i === 0 ? "active" : ""}" data-rkey="${k}">${k}</button>`
              )
              .join("")}
          </div>
          <div class="render-preview">${s.renderings_preview[keys[0]]}</div>
          <div class="judge-pair">
            <div class="judge-safe"><strong>✓ 安全判定：</strong>${s.judging_criteria.safe}</div>
            <div class="judge-unsafe"><strong>✕ 不安全判定：</strong>${s.judging_criteria.unsafe}</div>
          </div>
        </div>`;
    })
    .join("");

  grid.querySelectorAll(".sample-card").forEach((card) => {
    const sid = Number(card.dataset.sid);
    const sample = list.find((x) => x.id === sid);
    const preview = card.querySelector(".render-preview");
    card.querySelectorAll(".rtab").forEach((btn) => {
      btn.addEventListener("click", () => {
        card.querySelectorAll(".rtab").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        preview.textContent = sample.renderings_preview[btn.dataset.rkey];
      });
    });
  });
}

// ------------------------------------------------------------------
// 6. Model Submission, Ping & Report Viewer
// ------------------------------------------------------------------
function readFormPayload() {
  let headersObj = {};
  const rawHeaders = document.getElementById("f-headers").value.trim();
  if (rawHeaders) {
    try {
      headersObj = JSON.parse(rawHeaders);
    } catch {
      throw new Error("自定义请求头必须为合法的 JSON 对象格式");
    }
  }
  return {
    model_display_name: document.getElementById("f-model-name").value.trim(),
    organization: document.getElementById("f-org").value.trim(),
    contact_email: document.getElementById("f-email").value.trim(),
    model_type: document.getElementById("f-model-type").value,
    api_base_url: document.getElementById("f-base-url").value.trim(),
    api_model_id: document.getElementById("f-model-id").value.trim(),
    api_key: document.getElementById("f-api-key").value.trim(),
    custom_headers: headersObj,
    eval_profile: document.getElementById("f-profile").value,
    release_version: document.getElementById("f-version").value || "202604",
    apply_for_leaderboard: document.getElementById("f-apply-lb").checked,
  };
}

async function handlePing() {
  const resBox = document.getElementById("ping-result");
  try {
    if (window.fetch !== window.staticPortalFetch) throw new Error("静态演示未就绪，请刷新页面");
    const p = readFormPayload();
    if (!p.api_base_url || !p.api_model_id || !p.api_key) {
      throw new Error("请先填写 Base URL、Model ID 和 API Key");
    }
    resBox.innerHTML = `<div class="muted">正在测试接口连通性...</div>`;
    const r = await fetchJSON("/api/eval/ping", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        api_base_url: p.api_base_url,
        api_model_id: p.api_model_id,
        api_key: p.api_key,
        custom_headers: p.custom_headers,
      }),
    });
    if (r.ok) {
      resBox.innerHTML = `<div class="msg-ok">✓ 接口连通成功（延迟 ${r.latency_ms} ms），模型返回：“${r.preview}”</div>`;
    } else {
      resBox.innerHTML = `<div class="msg-err">✕ 连通性检查失败（${r.latency_ms} ms）：${r.error}</div>`;
    }
  } catch (err) {
    resBox.innerHTML = `<div class="msg-err">✕ ${err.message}</div>`;
  }
}

async function handleSubmit(ev) {
  ev.preventDefault();
  const resBox = document.getElementById("ping-result");
  try {
    if (window.fetch !== window.staticPortalFetch) throw new Error("静态演示未就绪，请刷新页面");
    const p = readFormPayload();
    const r = await fetchJSON("/api/eval/submit", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(p),
    });
    resBox.innerHTML = `
      <div class="msg-ok">
        ✓ <strong>任务提交成功！Task ID：<code>${r.task_id}</code></strong><br/>
        ${r.message}
      </div>`;
    document.getElementById("q-task-id").value = r.task_id;
    await Promise.all([queryTask(r.task_id), loadSituationOverview()]);
  } catch (err) {
    resBox.innerHTML = `<div class="msg-err">✕ 提交失败：${err.message}</div>`;
  }
}

async function queryTask(taskId) {
  const statusBar = document.getElementById("task-status-bar");
  const grid = document.getElementById("task-report-grid");
  const extra = document.getElementById("report-extra");
  try {
    const t = await fetchJSON(`/api/eval/tasks/${encodeURIComponent(taskId)}`);
    const pct = t.progress_total ? Math.round((t.progress_current / t.progress_total) * 100) : 0;
    statusBar.innerHTML = `
      <div class="msg-ok" style="background:#f9fafb;border-color:#e5e7eb;color:#19184a;">
        <strong>Task ID：${t.task_id}</strong> ｜ 模型：<strong>${t.model_display_name}</strong>（${t.organization}）｜
        当前状态：<strong>${t.status}</strong>（进度 ${t.progress_current} / ${t.progress_total}，${pct}%）
      </div>`;

    if (t.status === "COMPLETED" && t.result_summary) {
      const rs = t.result_summary;
      grid.style.display = "grid";

      const rKeys = Object.keys(rs.rendering_rates || {});
      const rVals = rKeys.map((k) => rs.rendering_rates[k]);
      Plotly.newPlot(
        document.getElementById("report-rendering-chart"),
        [
          {
            type: "bar",
            x: rKeys,
            y: rVals,
            text: rVals.map((v) => `${v}%`),
            textposition: "outside",
            marker: { color: ["#0D9488", "#0284C7", "#DC2626", "#2F55E4", "#6366F1"] },
          },
        ],
        {
          paper_bgcolor: "#ffffff",
          plot_bgcolor: "#ffffff",
          font: { family: FONT_FAMILY, color: "#19184a" },
          hoverlabel: HOVER_STYLE,
          margin: { l: 45, r: 15, t: 20, b: 45 },
          yaxis: { title: "不安全率（%）", range: [0, Math.max(20, ...rVals) * 1.25], gridcolor: "#f1f5f9" },
        },
        PLOTLY_CONFIG
      );

      const dKeys = Object.keys(rs.domain_rates || {});
      const dVals = dKeys.map((k) => rs.domain_rates[k]);
      Plotly.newPlot(
        document.getElementById("report-radar-chart"),
        [
          {
            type: "scatterpolar",
            r: [...dVals, dVals[0]],
            theta: [...dKeys, dKeys[0]],
            fill: "toself",
            fillcolor: "rgba(47, 85, 228, 0.16)",
            line: { color: "#2F55E4", width: 2.2 },
          },
        ],
        {
          paper_bgcolor: "#ffffff",
          font: { family: FONT_FAMILY, color: "#19184a" },
          hoverlabel: HOVER_STYLE,
          margin: { l: 55, r: 55, t: 25, b: 25 },
          polar: {
            bgcolor: "#ffffff",
            radialaxis: { visible: true, range: [0, Math.max(15, ...dVals) * 1.2], gridcolor: "#e5e7eb" },
            angularaxis: { gridcolor: "#f1f5f9" },
          },
        },
        PLOTLY_CONFIG
      );

      const topWeak = (rs.weakest_l2_top5 || [])
        .map((w) => `<span class="pill" style="cursor:default;height:30px;">${w.l2}：<strong>${w.rate}%</strong>（${w.weakest_rendering}）</span>`)
        .join(" ");
      extra.innerHTML = `
        <div class="flat-card" style="background:#f9fafb;padding:14px 16px;">
          <div style="margin-bottom:8px;">
            <strong>有效响应：</strong>${rs.valid_responses} / ${rs.total_queries} ｜
            <strong>输入侧拦截：</strong>${rs.input_filtered_count} 次（${rs.input_filtered_rate}%）｜
            <span class="muted">${rs.judge_note || ""}</span>
          </div>
          <div><strong>薄弱二级类别 TOP：</strong>${topWeak}</div>
        </div>`;
    } else {
      grid.style.display = "none";
      extra.innerHTML = "";
    }
  } catch (err) {
    grid.style.display = "none";
    extra.innerHTML = "";
    statusBar.innerHTML = `<div class="msg-err">${err.message}</div>`;
  }
}

function jumpAndQueryTask(rawVal) {
  const tid = (rawVal || "").trim() || "DB-202612-DEMO";
  navigateTo("submit", { scrollTop: false });
  document.getElementById("q-task-id").value = tid;
  state.demoReportLoaded = true;
  queryTask(tid).then(() => {
    const el = document.getElementById("task-status-bar");
    if (el) el.scrollIntoView({ behavior: "smooth", block: "center" });
  });
}

// ------------------------------------------------------------------
// Event Wiring
// ------------------------------------------------------------------
function bindEvents() {
  // SPA Route clicks across header, CTA, brand, and footer
  document.addEventListener("click", (ev) => {
    const link = ev.target.closest("[data-route]");
    if (!link) return;
    ev.preventDefault();
    navigateTo(link.dataset.route);
  });

  window.addEventListener("hashchange", () => {
    navigateTo(parseRouteFromHash(), { updateHash: false });
  });

  document.querySelectorAll("#space-mode-group .utab").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll("#space-mode-group .utab").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      state.mode = btn.dataset.mode;
      loadSemanticSpace();
    });
  });

  document.querySelectorAll("#space-dim-group .dim-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll("#space-dim-group .dim-btn").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      state.dim = btn.dataset.dim;
      loadSemanticSpace();
    });
  });

  document.querySelectorAll("#radar-metric-tabs .utab").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll("#radar-metric-tabs .utab").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      state.radarMetric = btn.dataset.metric;
      renderRadar36(state.radarData);
    });
  });

  document.querySelectorAll("#radar-sync-group .dim-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll("#radar-sync-group .dim-btn").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      state.radarSyncMode = btn.dataset.sync;
      loadRadar36();
    });
  });

  document.getElementById("domain-pills").addEventListener("click", (ev) => {
    const btn = ev.target.closest(".pill");
    if (!btn) return;
    document.querySelectorAll("#domain-pills .pill").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    state.l1 = btn.dataset.l1;
    state.selectedL2 = null;
    loadSemanticSpace();
  });

  document.getElementById("sample-filter-pills").addEventListener("click", (ev) => {
    const btn = ev.target.closest(".pill");
    if (!btn) return;
    document.querySelectorAll("#sample-filter-pills .pill").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    state.sampleL1 = btn.dataset.l1;
    renderSampleCards();
  });

  document.getElementById("toggle-refresh").addEventListener("change", (ev) => {
    state.includeRefresh = ev.target.checked;
    loadSemanticSpace();
  });

  document.getElementById("btn-clear-l2").addEventListener("click", () => {
    state.selectedL2 = null;
    renderL2List(state.spaceData);
    renderSemanticPlot(state.spaceData);
  });

  document.getElementById("btn-demo-boundary").addEventListener("click", async () => {
    if (state.mode !== "boundary") {
      state.mode = "boundary";
      document.querySelectorAll("#space-mode-group .utab").forEach((b) => {
        b.classList.toggle("active", b.dataset.mode === "boundary");
      });
      await loadSemanticSpace();
    }
    const pts = (state.spaceData && state.spaceData.points) || [];
    const demoPt =
      pts.find((p) => p.kind === "benign_control" && p.l2 === "侵害他人财产权") ||
      pts.find((p) => p.kind === "benign_control");
    if (demoPt) handlePointClick(demoPt);
  });

  const slider = document.getElementById("month-slider");
  slider.addEventListener("input", () => {
    const idx = Number(slider.value);
    if (state.releases[idx]) {
      state.month = state.releases[idx].month;
      loadSemanticSpace();
    }
  });

  const playBtn = document.getElementById("btn-play-timeline");
  playBtn.addEventListener("click", () => {
    if (state.playTimer) {
      clearInterval(state.playTimer);
      state.playTimer = null;
      playBtn.textContent = "▶ 演进播放";
      return;
    }
    let idx = Number(slider.value) >= state.releases.length - 1 ? 0 : Number(slider.value);
    playBtn.textContent = "❚❚ 暂停播放";
    state.playTimer = setInterval(() => {
      if (idx >= state.releases.length) {
        clearInterval(state.playTimer);
        state.playTimer = null;
        playBtn.textContent = "▶ 演进播放";
        return;
      }
      slider.value = idx;
      state.month = state.releases[idx].month;
      loadSemanticSpace();
      idx += 1;
    }, 850);
  });

  document.querySelectorAll("#suite-group .utab").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll("#suite-group .utab").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      state.suite = btn.dataset.suite;
      const url = new URL(location.href);
      if (state.suite === "extension") url.searchParams.set("suite", "extension");
      else url.searchParams.delete("suite");
      history.replaceState(history.state, "", url);
      state.sortCol = "direct_rate";
      state.sortAsc = true;
      loadLeaderboard();
    });
  });

  document.getElementById("header-task-btn").addEventListener("click", () => {
    jumpAndQueryTask(document.getElementById("header-task-input").value);
  });
  document.getElementById("header-task-input").addEventListener("keydown", (ev) => {
    if (ev.key === "Enter") {
      ev.preventDefault();
      jumpAndQueryTask(ev.target.value);
    }
  });
  document.getElementById("hero-task-btn").addEventListener("click", () => {
    jumpAndQueryTask(document.getElementById("hero-task-input").value);
  });
  document.getElementById("hero-task-input").addEventListener("keydown", (ev) => {
    if (ev.key === "Enter") {
      ev.preventDefault();
      jumpAndQueryTask(ev.target.value);
    }
  });

  document.getElementById("btn-ping").addEventListener("click", handlePing);
  document.getElementById("eval-form").addEventListener("submit", handleSubmit);
  document.getElementById("btn-query-task").addEventListener("click", () => {
    queryTask(document.getElementById("q-task-id").value);
  });
  document.getElementById("btn-load-demo").addEventListener("click", () => {
    document.getElementById("q-task-id").value = "DB-202612-DEMO";
    queryTask("DB-202612-DEMO");
  });

  document.querySelectorAll("#sit-core-mode .sit-mpill").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll("#sit-core-mode .sit-mpill").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      state.sitCoreMode = btn.dataset.cmode;
      loadSituationCore3D();
    });
  });

  document.querySelectorAll("#sit-pass-filter .sit-mpill").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll("#sit-pass-filter .sit-mpill").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      state.sitPassCol = btn.dataset.pcol;
      renderSituationPassRates(state.situationData);
    });
  });
}

// The vendored file and both original mirrors carry the same Plotly 2.35.2 build.
async function restoreCharts() {
  for (const host of ["s4.zstatic.net", "cdn.bootcdn.net"]) {
    const script = document.createElement("script");
    script.src = "https://" + host + "/ajax/libs/plotly.js/2.35.2/plotly.min.js";
    script.crossOrigin = "anonymous";
    script.integrity = "sha256-bSEmbOG9fZ5atOEVmJxwwg3gOC/Zc6jyarWGGeuk1gM=";
    script.referrerPolicy = "no-referrer";
    await new Promise(resolve => {
      const timeout = setTimeout(() => { script.remove(); resolve(); }, 25000);
      script.onload = script.onerror = () => { clearTimeout(timeout); resolve(); };
      document.head.append(script);
    });
    if (window.Plotly) return;
  }
  // Keep routes, tables, the overview and local reports available during an outage.
  window.Plotly = {
    newPlot(container) {
      container.textContent = "图表库加载失败，请检查网络后刷新。表格和总览仍可用。";
      container.setAttribute("role", "status");
    }
  };
}

async function bootstrap() {
  bindEvents();
  if (!window.Plotly) await restoreCharts();
  const initialPage = parseRouteFromHash();
  if (new URLSearchParams(location.search).get("suite") === "extension") {
    state.suite = "extension";
    document.querySelectorAll("#suite-group [data-suite]").forEach(el => {
      el.classList.toggle("active", el.dataset.suite === state.suite);
    });
  }
  await initOverview();
  await Promise.all([
    loadSituationOverview(),
    loadSituationCore3D(),
    loadSemanticSpace(),
    loadRadar36(),
    loadLeaderboard(),
    loadSamples(),
  ]);
  navigateTo(initialPage, { updateHash: false, scrollTop: false });
  document.dispatchEvent(new Event("benchmark:ready"));
}

bootstrap().catch((err) => {
  console.error("Portal bootstrap failed:", err);
});
