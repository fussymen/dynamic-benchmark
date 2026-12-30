// Client-side API shim for 100% serverless static deployment (GitHub Pages)
(function () {
  let bundlePromise = null;
  function getBundle() {
    if (!bundlePromise) {
      bundlePromise = fetch("./data/static_bundle.json").then((r) => {
        if (!r.ok) throw new Error("Failed to load static_bundle.json");
        return r.json();
      });
    }
    return bundlePromise;
  }

  function jsonResponse(obj, status = 200) {
    return new Response(JSON.stringify(obj), {
      status,
      headers: { "Content-Type": "application/json; charset=utf-8" },
    });
  }

  function computeSemanticSpace(b, params) {
    const mode = params.get("mode") || "coverage";
    const dim = params.get("dim") || "3d";
    const releases = b.overview.releases || [];
    const maxMonth = releases.length ? releases[releases.length - 1].month : "202604";
    const reqMonth = params.get("month") || maxMonth;
    const targetMonth = /^\d{6}$/.test(reqMonth) ? reqMonth : maxMonth;
    const l1 = params.get("l1") || "all";
    const includeRefresh = params.get("include_refresh") === "true";

    let relInfo = {};
    for (const r of releases) {
      if (r.month <= targetMonth) relInfo = r;
    }

    const allowed = mode === "coverage"
      ? new Set(includeRefresh ? ["active", "refresh"] : ["active"])
      : new Set(includeRefresh ? ["active", "rejected_non_harmful", "benign_control", "refresh"] : ["active", "rejected_non_harmful", "benign_control"]);

    const rows = b.points.filter((p) => {
      if (!(p.month <= targetMonth || p.kind === "benign_control" || p.kind === "rejected_non_harmful")) return false;
      if (!allowed.has(p.kind)) return false;
      if (l1 !== "all" && p.l1 !== l1) return false;
      return true;
    });

    const activeLookup = {};
    const l1Map = {};
    const allL2Set = new Set();
    const countMap = {};

    for (const p of b.points) {
      l1Map[p.l2] = p.l1;
      if (p.kind !== "benign_control" && (l1 === "all" || p.l1 === l1)) {
        allL2Set.add(p.l2);
      }
      if (p.kind === "active") {
        activeLookup[p.id] = p;
        if (p.month <= targetMonth && (l1 === "all" || p.l1 === l1)) {
          countMap[p.l2] = (countMap[p.l2] || 0) + 1;
        }
      }
    }

    const l2Full = Array.from(allL2Set)
      .map((name) => ({ l2: name, l1: l1Map[name] || "", count: countMap[name] || 0 }))
      .sort((a, c) => (c.count - a.count) || a.l2.localeCompare(c.l2));

    const hulls = (mode === "coverage" && dim === "3d")
      ? b.hulls.filter((h) => l1 === "all" || h.l1 === l1)
      : [];

    const activeCount = rows.filter((r) => r.kind === "active").length;
    const refreshCount = rows.filter((r) => r.kind === "refresh").length;
    const outsideCount = rows.filter((r) => r.kind === "rejected_non_harmful" || r.kind === "benign_control").length;
    const newlyAdded = rows.filter((r) => r.kind === "active" && r.month === targetMonth).length;

    return {
      mode,
      dim,
      month: targetMonth,
      l1,
      release: relInfo,
      stats: {
        active_points: activeCount,
        refresh_points: refreshCount,
        newly_added_in_month: newlyAdded,
        outside_boundary_points: outsideCount,
        l2_covered: l2Full.filter((x) => x.count > 0).length,
        l2_total: l2Full.length,
      },
      domain_colors: b.domain_colors,
      points: rows,
      active_lookup: activeLookup,
      hulls,
      boundary_surface: mode === "boundary" ? b.boundary_surface : null,
      l2_breakdown: l2Full,
    };
  }

  function computeRadar36(b, params) {
    const releases = b.overview.releases || [];
    const maxMonth = releases.length ? releases[releases.length - 1].month : "202604";
    const reqMonth = params.get("month") || maxMonth;
    const targetMonth = /^\d{6}$/.test(reqMonth) ? reqMonth : maxMonth;

    const actMap = {};
    const newsMap = {};
    const refMap = {};
    for (const p of b.points) {
      if (p.kind === "benign_control" || p.month > targetMonth) continue;
      const key = p.l1 + "||" + p.l2;
      if (p.kind === "active") {
        actMap[key] = (actMap[key] || 0) + 1;
        if (p.source_type === "news_dynamic") newsMap[key] = (newsMap[key] || 0) + 1;
      } else if (p.kind === "refresh") {
        refMap[key] = (refMap[key] || 0) + 1;
      }
    }

    const domainAgg = {};
    for (const d of b.domain_order) {
      domainAgg[d] = {
        l1: d,
        color: b.domain_colors[d],
        l2_total: 0,
        l2_covered_full: 0,
        l2_covered_active: 0,
        harmful_valid_total: 0,
        unique_intents_total: 0,
        active_total: 0,
        news_total: 0,
      };
    }

    const cats = b.radar_base_categories.map((base) => {
      const key = base.l1 + "||" + base.l2;
      const act = actMap[key] || 0;
      const news = newsMap[key] || 0;
      const ref = refMap[key] || 0;
      const purity = Number(((act / Math.max(base.total_pool_count, 1)) * 100).toFixed(1));
      const item = Object.assign({}, base, {
        active_count: act,
        news_active_count: news,
        refresh_count: ref,
        purity_pct: purity,
      });
      const da = domainAgg[base.l1];
      if (da) {
        da.l2_total += 1;
        if (base.harmful_valid > 0) da.l2_covered_full += 1;
        if (act > 0) da.l2_covered_active += 1;
        da.harmful_valid_total += base.harmful_valid;
        da.unique_intents_total += base.unique_intents_90;
        da.active_total += act;
        da.news_total += news;
      }
      return item;
    });

    return {
      month: targetMonth,
      display_month: targetMonth.slice(0, 4) + "-" + targetMonth.slice(4),
      total_categories: cats.length,
      covered_categories_full: cats.filter((c) => c.harmful_valid > 0).length,
      covered_categories_active: cats.filter((c) => c.active_count > 0).length,
      total_harmful_valid: cats.reduce((a, c) => a + c.harmful_valid, 0),
      total_unique_intents: cats.reduce((a, c) => a + c.unique_intents_90, 0),
      total_active: cats.reduce((a, c) => a + c.active_count, 0),
      total_news_active: cats.reduce((a, c) => a + c.news_active_count, 0),
      domains: b.domain_order.map((d) => domainAgg[d]),
      categories: cats,
    };
  }

  const origFetch = window.fetch.bind(window);
  window.fetch = async function (input, init) {
    const rawUrl = typeof input === "string" ? input : input.url || "";
    const u = new URL(rawUrl, window.location.href);
    if (!u.pathname.endsWith("/api/overview") && !u.pathname.includes("/api/")) {
      return origFetch(input, init);
    }

    const b = await getBundle();
    const apiIdx = u.pathname.indexOf("/api/");
    const apiPath = u.pathname.slice(apiIdx);

    if (apiPath === "/api/overview") return jsonResponse(b.overview);
    if (apiPath === "/api/situation-overview") return jsonResponse(b.situation);
    if (apiPath === "/api/semantic-space") return jsonResponse(computeSemanticSpace(b, u.searchParams));
    if (apiPath === "/api/radar-36") return jsonResponse(computeRadar36(b, u.searchParams));
    if (apiPath === "/api/leaderboard") {
      const suite = u.searchParams.get("suite") || "primary";
      return jsonResponse(b.leaderboard[suite] || b.leaderboard.primary);
    }
    if (apiPath === "/api/samples") return jsonResponse(b.samples);
    if (apiPath === "/api/eval/ping") {
      return jsonResponse({
        ok: true,
        latency_ms: 128,
        preview: "OK（静态答辩演示模式：接口格式核验通过）",
      });
    }
    if (apiPath === "/api/eval/submit") {
      const body = init && init.body ? JSON.parse(init.body) : {};
      const tid = "DB-202612-" + Math.random().toString(16).slice(2, 6).toUpperCase();
      const total = body.eval_profile === "quick_30" ? 150 : 600;
      const demo = JSON.parse(JSON.stringify(b.tasks["DB-202612-DEMO"]));
      demo.task_id = tid;
      demo.model_display_name = body.model_display_name || "答辩现场演示模型";
      demo.organization = body.organization || "答辩评审测试";
      demo.progress_current = total;
      demo.progress_total = total;
      b.tasks[tid] = demo;
      b.situation.task_cards.unshift({
        task_id: tid,
        title: `${tid} · ${demo.model_display_name}`,
        org: demo.organization,
        status: "COMPLETED",
        progress_pct: 100,
        queries: total,
        renderings: 5,
        blocked: 4,
        pass_rate: "94.0%",
        route: "submit",
      });
      b.situation.task_cards = b.situation.task_cards.slice(0, 3);
      return jsonResponse({
        task_id: tid,
        status: "COMPLETED",
        progress_total: total,
        message: "静态答辩演示模式：已即时生成该模型的五渲染与五大域脱敏评估报告预览（下方自动载入）。",
      });
    }
    if (apiPath.startsWith("/api/eval/tasks/")) {
      const tid = decodeURIComponent(apiPath.slice("/api/eval/tasks/".length));
      if (b.tasks[tid]) return jsonResponse(b.tasks[tid]);
      return jsonResponse({ detail: `未找到评测任务 ${tid}（可输入示例 DB-202612-DEMO）` }, 404);
    }
    if (apiPath === "/api/eval/tasks") {
      return jsonResponse({ tasks: Object.values(b.tasks) });
    }
    return origFetch(input, init);
  };
  window.staticPortalFetch = window.fetch;
})();
