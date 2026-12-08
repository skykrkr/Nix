(function () {
  "use strict";

  /* ═══════════════════════════ Constants ═══════════════════════════ */
  const ENGINES = {
    bing: (q) => `https://www.bing.com/search?q=${encodeURIComponent(q)}`,
    google: (q) => `https://www.google.com/search?q=${encodeURIComponent(q)}`,
    baidu: (q) => `https://www.baidu.com/s?wd=${encodeURIComponent(q)}`,
    sogou: (q) => `https://www.sogou.com/web?query=${encodeURIComponent(q)}`,
  };
  // 布局版本：默认间距在 v4.7.0 由 30 改为 44，旧存档的 posY 会让把手压到搜索栏
  const LAYOUT_REV = 2;
  // 手机（竖屏窄屏）单独一套默认值：桌面那套 100px 时钟 + 520px 搜索栏在 390 宽下会溢出
  const IS_MOBILE = innerWidth <= 600;
  const DEF = {
    searchBar: {
      show: true,
      width: IS_MOBILE ? 350 : 520,
      height: IS_MOBILE ? 44 : 48,
      radius: 50,
      posX: 50,
      posY: 50,
      opacityDef: 25,
      opacityHover: 100,
      dragBtnOpacity: 10,
      // scale 之前不在 DEF 里，导致「还原全部默认」漏掉整体大小
      scale: 1,
    },
    clock: {
      show: true,
      showSeconds: false,
      showDate: false,
      showLunar: false,
      color: "light",
      fontSize: IS_MOBILE ? 56 : 100,
      opacity: 100,
      fontWeight: 600,
      posX: 50,
      posY: 40,
      dragBtnOpacity: 10,
      scale: 1,
    },
    engine: "bing",
    videoVolume: 100,
  };

  /* ═══════════════════════════ State ═══════════════════════════ */
  let state = JSON.parse(JSON.stringify(DEF));
  let _dirty = false; // 只有真的改过才在 pagehide 落盘
  let _as; // 防抖句柄，提前声明：初始化早期就可能调用 saveNow()
  let _bgBlobUrl = null,
    _thumbBlobUrls = [],
    _cv = null;

  const ENGINE_IDS = Object.keys(ENGINES);
  function num(v, min, max, dflt) {
    const n = Number(v);
    if (!isFinite(n)) return dflt;
    return Math.min(max, Math.max(min, n));
  }
  function bool(v, dflt) {
    return v === true || v === false ? v : dflt;
  }
  // 把可能被改坏的 localStorage 值收敛回合法区间，避免 NaN 进 CSS
  function sanitizeState() {
    const s = state.searchBar,
      c = state.clock,
      D = DEF;
    s.show = bool(s.show, D.searchBar.show);
    s.width = num(s.width, 200, 900, D.searchBar.width);
    s.height = num(s.height, 32, 80, D.searchBar.height);
    s.radius = num(s.radius, 4, 60, D.searchBar.radius);
    s.posX = num(s.posX, -20, 120, D.searchBar.posX);
    s.posY = num(s.posY, -20, 120, D.searchBar.posY);
    s.opacityDef = num(s.opacityDef, 0, 100, D.searchBar.opacityDef);
    s.opacityHover = num(s.opacityHover, 0, 100, D.searchBar.opacityHover);
    s.dragBtnOpacity = num(s.dragBtnOpacity, 0, 100, D.searchBar.dragBtnOpacity);
    s.scale = num(s.scale, 0.3, 3, 1);
    c.show = bool(c.show, D.clock.show);
    c.showSeconds = bool(c.showSeconds, D.clock.showSeconds);
    c.showDate = bool(c.showDate, D.clock.showDate);
    c.showLunar = bool(c.showLunar, D.clock.showLunar);
    c.color = c.color === "dark" ? "dark" : "light";
    c.fontSize = num(c.fontSize, 40, 240, D.clock.fontSize);
    c.opacity = num(c.opacity, 0, 100, D.clock.opacity);
    c.fontWeight = num(c.fontWeight, 100, 900, D.clock.fontWeight);
    c.posX = num(c.posX, -20, 120, D.clock.posX);
    c.posY = num(c.posY, -20, 120, D.clock.posY);
    c.dragBtnOpacity = num(c.dragBtnOpacity, 0, 100, D.clock.dragBtnOpacity);
    c.scale = num(c.scale, 0.3, 3, 1);
    state.globalScale = num(state.globalScale, 0.3, 3, 1);
    state.videoVolume = num(state.videoVolume, 0, 100, 100);
    state.engine = ENGINE_IDS.indexOf(state.engine) >= 0 ? state.engine : "bing";
    state.snapX = bool(state.snapX, false);
    state.snapPair = bool(state.snapPair, false);
    const dw = state.design && state.design.w,
      dh = state.design && state.design.h;
    state.design = {
      w: num(dw, 320, 7680, innerWidth || 1280),
      h: num(dh, 240, 4320, innerHeight || 800),
    };
  }

  // ?fresh=1：清掉本地存档后重载，用来查看「第一次打开」的效果
  (function () {
    try {
      if (new URLSearchParams(location.search).get("fresh") !== "1") return;
      localStorage.clear();
      history.replaceState(null, "", location.pathname);
      let done = false;
      const go = () => {
        if (done) return;
        done = true;
        location.reload();
      };
      // 背景的图片/视频存在 IndexedDB，只清 localStorage 会留下孤儿记录
      try {
        const rq = indexedDB.deleteDatabase("ntp-bg-store");
        rq.onsuccess = go;
        rq.onerror = go;
        rq.onblocked = go;
      } catch (e) {}
      setTimeout(go, 800); // 兜底：删库被别的标签页占着时也要能重载
    } catch (e) {}
  })();

  // Restore saved state
  (function () {
    try {
      const s = JSON.parse(localStorage.getItem("ntp_state"));
      if (s) {
        Object.assign(state.searchBar, s.searchBar);
        Object.assign(state.clock, s.clock);
        if (s.design) state.design = s.design;
        if (s.globalScale != null) state.globalScale = s.globalScale;
        if (s.snapX != null) state.snapX = s.snapX;
        if (s.snapPair != null) state.snapPair = s.snapPair;
        if (s.volDef100) state.volDef100 = s.volDef100;
        if (s.engine) state.engine = s.engine;
        if (s.videoVolume !== undefined) state.videoVolume = s.videoVolume;
        // 少了这一行，每次加载都会被判定成"旧存档" → 重算 posY → 纵向位置永远回中
        if (s.layoutRev != null) state.layoutRev = s.layoutRev;
      }
    } catch (e) {}
  })();
  sanitizeState();
  if (!(state.layoutRev >= LAYOUT_REV)) {
    state.clock.posY = computeClockPosY();
    state.searchBar.posY = computeSearchBarPosY();
    state.layoutRev = LAYOUT_REV;
    saveNow();
  }
  // Compute clock posY as center of composite block above search bar
  function calcBlockLayout() {
    const clkH = DEF.clock.fontSize,
      // 44 = 拖拽把手占位（时钟底边往下 12–30px）+ 14px 余量，默认布局不再压到搜索栏
      gap = 44,
      sbH = DEF.searchBar.height,
      totalH = clkH + gap + sbH,
      topY = (innerHeight - totalH) / 2;
    return { topY, clkH, gap, sbH };
  }
  function computeClockPosY() {
    const b = calcBlockLayout();
    return Math.round(((b.topY + b.clkH / 2) / innerHeight) * 100);
  }
  function computeSearchBarPosY() {
    const b = calcBlockLayout();
    return Math.round(
      ((b.topY + b.clkH + b.gap + b.sbH / 2) / innerHeight) * 100,
    );
  }
  // First load: compute composite block layout (clock above search bar, block centered)
  (function () {
    if (!localStorage.getItem("ntp_state")) {
      state.clock.posY = computeClockPosY();
      state.searchBar.posY = computeSearchBarPosY();
    }
  })();
  // 设计画布：旧数据（视口百分比）首次升级时把当前视口当作画布尺寸，视觉零变化
  (function () {
    if (!state.design)
      state.design = { w: innerWidth || 1280, h: innerHeight || 800 };
    // 画布必须跟屏幕类型对齐：桌面存档（宽>600）带到手机上会把整体 scale 压到 0.3，
    // 而界面上没有任何入口能改回来；反向同理
    const savedW = state.design && state.design.w;
    if (IS_MOBILE && savedW > 600)
      state.design = { w: innerWidth || 390, h: innerHeight || 844 };
    else if (!IS_MOBILE && savedW && savedW <= 600)
      state.design = { w: innerWidth || 1280, h: innerHeight || 800 };
    // 手机上把超宽的历史搜索栏一次性收回视口内，避免两侧被裁
    if (IS_MOBILE && state.searchBar.width > innerWidth - 40)
      state.searchBar.width = Math.max(240, innerWidth - 40);
    if (state.searchBar.scale == null) state.searchBar.scale = 1;
    if (state.clock.scale == null) state.clock.scale = 1;
    if (state.globalScale == null) state.globalScale = 1;
    if (state.snapX == null) state.snapX = false;
    if (state.snapPair == null) state.snapPair = false;
    if (state.videoVolume == null) state.videoVolume = 100;
    if (!state.volDef100) {
      if (state.videoVolume === 0) state.videoVolume = 100;
      state.volDef100 = true;
    }
  })();

  /* ═══════════════════════════ Helpers ═══════════════════════════ */
  const $ = (id) => document.getElementById(id);
  // 位置统一由 transform 表达：拖拽与落位同一条渲染路径，避免合成层/布局层取整不一致导致 1px 跳变
  function placeHandle(el, t, h, k) {
    const kk = k || 1;
    const below = innerHeight - (t + h * kk);
    el.classList.remove("handle-top", "handle-in");
    if (below < 30 * kk) {
      if (t >= 30 * kk) el.classList.add("handle-top");
      else el.classList.add("handle-in");
    }
  }
  function setPos(el, l, t, k) {
    el.style.left = "0px";
    el.style.top = "0px";
    el.style.transform =
      "translate3d(" +
      l +
      "px," +
      t +
      "px,0) scale(" +
      (k == null ? 1 : k) +
      ")";
  }
  // 越界钳制：把中心点百分比夹到「元素整体不出视口」的范围内
  /* 设计画布：位置以设计坐标的百分比保存，渲染时整体等比缩放到当前视口 */
  function viewT() {
    const d = state.design,
      g = state.globalScale || 1;
    const raw = Math.min(innerWidth / d.w, innerHeight / d.h);
    const sc = raw * g;
    return {
      s: sc,
      ox: (innerWidth - d.w * sc) / 2,
      oy: (innerHeight - d.h * sc) / 2,
    };
  }

  let _guideT = null;
  function setGuide(on, x) {
    const g = $("snap-guide");
    if (!g) return;
    clearTimeout(_guideT);
    if (on && x != null) g.style.left = x + "px";
    g.classList.toggle("on", !!on);
  }
  function snapCenter(vx, el) {
    const TH = 8;
    // 优先贴另一个组件的中线
    if (state.snapPair) {
      const others = [sb, clk].filter(function (o) {
        return o && o !== el && o.getBoundingClientRect().width > 0;
      });
      for (let i = 0; i < others.length; i++) {
        const r = others[i].getBoundingClientRect(),
          c = r.left + r.width / 2;
        if (Math.abs(vx - c) <= TH) {
          setGuide(true, c);
          return c;
        }
      }
    }
    if (state.snapX) {
      const mid = innerWidth / 2;
      if (Math.abs(vx - mid) <= TH) {
        setGuide(true, mid);
        return mid;
      }
    }
    setGuide(false);
    return vx;
  }
  function designPx(pX, pY, w, h, k) {
    const t = viewT(),
      kk = t.s * (k || 1);
    const cx = (pX / 100) * state.design.w,
      cy = (pY / 100) * state.design.h;
    return {
      x: t.ox + cx * t.s - (w * kk) / 2,
      y: t.oy + cy * t.s - (h * kk) / 2,
      k: kk,
    };
  }
  function clampPct(w, h, pX, pY, k) {
    const t = viewT(),
      kk = t.s * (k || 1),
      hw = (w * kk) / 2,
      hh = (h * kk) / 2;
    let vx = t.ox + (pX / 100) * state.design.w * t.s,
      vy = t.oy + (pY / 100) * state.design.h * t.s;
    // 元素小于视口：中心夹在 [hw, W-hw]，两边不出界
    // 元素大于视口：区间反转，要求元素始终覆盖视口；拖到端点时贴边，不露背景
    const loX = Math.min(hw, innerWidth - hw),
      hiX = Math.max(hw, innerWidth - hw),
      loY = Math.min(hh, innerHeight - hh),
      hiY = Math.max(hh, innerHeight - hh);
    vx = Math.min(Math.max(vx, loX), hiX);
    vy = Math.min(Math.max(vy, loY), hiY);
    return {
      pX: ((vx - t.ox) / t.s / state.design.w) * 100,
      pY: ((vy - t.oy) / t.s / state.design.h) * 100,
    };
  }

  function getSearchUrl(engine, q) {
    return (ENGINES[engine] || ENGINES.bing)(q.trim());
  }

  /* ═══════════════════════════ DOM Refs ═══════════════════════════ */
  const bgL = $("bg-layer"),
    sb = $("search-bar"),
    si = $("search-input");
  const gear = $("gear-btn"),
    pn = $("settings-panel"),
    ov = $("panel-overlay");
  const es = $("engine-select"),
    clk = $("clock"),
    ci = clk.querySelector(".clock-inner");
  const ht = $("hint"),
    bgLst = $("bg-list"),
    bgUp = document.querySelector('#bgc input[type="file"]'),
    rBg = $("reset-bg");
  const tplLst = $("tpl-list"),
    tplN = $("tpl-name"),
    tplSv = $("tpl-save");
  const sbTog = $("sb-toggle");
  const sw = $("sw"),
    swv = $("swv"),
    sh = $("sh"),
    shv = $("shv"),
    sr = $("sr"),
    srv = $("srv");
  const sx = $("sx"),
    sxv = $("sxv"),
    sy = $("sy"),
    syv = $("syv"),
    sod = $("sod"),
    sodv = $("sodv"),
    soh = $("soh"),
    sohv = $("sohv");
  const rSb = $("reset-search"),
    ct = $("ct"),
    ccol = $("ccol"),
    ccolv = $("ccolv");
  const csz = $("csz"),
    cszv = $("cszv"),
    co = $("co"),
    cov = $("cov"),
    cfw = $("cfw"),
    cfwv = $("cfwv");
  const cx = $("cx"),
    cxv = $("cxv"),
    cy = $("cy"),
    cyv = $("cyv"),
    rClk = $("reset-clock");
  const sd = $("sd"),
    sdv = $("sdv"),
    cd = $("cd"),
    cdv = $("cdv");
  const vol = $("vol"),
    vv = $("vv");

  /* ═══════════════════════════ Rendering ═══════════════════════════ */
  function applyCSS() {
    const s = state.searchBar,
      c = state.clock,
      R = document.documentElement.style;
    R.setProperty("--sb-width", s.width + "px");
    R.setProperty("--sb-height", s.height + "px");
    R.setProperty("--sb-pad", Math.round(s.height * 0.5) + "px");
    R.setProperty("--sb-radius", s.radius + "px");
    R.setProperty(
      "--sb-bg",
      "rgba(255,255,255," + 0.1 * (s.opacityDef / 100) + ")",
    );
    R.setProperty(
      "--sb-bg-hover",
      "rgba(255,255,255," + 0.14 * (s.opacityHover / 100) + ")",
    );
    R.setProperty("--sb-font-size", Math.round(s.height * 0.36) + "px");
    // 文字不透明度与「底色透明度」解耦：底色可以很淡，字必须看得清
    R.setProperty("--sb-input-opacity", "0.92");
    R.setProperty("--clk-color", c.color === "dark" ? "#000" : "#fff");
    R.setProperty("--clk-opacity", String(c.opacity / 100));
  }

  function applyPositions() {
    tk(); // 先更新文本（副行显示/隐藏）再测量高度，否则还原后会按旧高度定位
    // 只读钳制：越界值只在画面上贴边，不写回 state。
    // 写回只发生在用户操作收尾（拖拽结束 / 滑块），否则换显示器时布局会被"漂"掉并落库。
    const s = state.searchBar,
      c = state.clock;
    const sa = clampPct(s.width, s.height, s.posX, s.posY, s.scale);
    sb.classList.toggle("hidden", !s.show);
    if (s.show) {
      const p = designPx(sa.pX, sa.pY, s.width, s.height, s.scale);
      setPos(sb, p.x, p.y, p.k);
      placeHandle(sb, p.y, s.height, p.k);
    }
    clk.classList.toggle("show", c.show);
    if (c.show) {
      ci.style.fontSize = c.fontSize + "px";
      ci.style.fontWeight = c.fontWeight;
      const cw = clk.offsetWidth,
        ch = clk.offsetHeight;
      if (cw > 0 && ch > 0) {
        const ca = clampPct(cw, ch, c.posX, c.posY, c.scale);
        const p = designPx(ca.pX, ca.pY, cw, ch, c.scale);
        // 副行（日期/农历）出现时整体上移相应高度：底边与拖拽把手位置不动，
        // 否则组件向下长会把把手挤进搜索栏
        const subEl = ci.querySelector(".clk-sub");
        const subH = subEl && subEl.offsetHeight ? subEl.offsetHeight : 0;
        // 中心锚定的组件长高 S 后，底边会下移 S/2，所以补 S/2 才能让底边（把手）不动
        if (subH > 0) p.y -= (subH * p.k) / 2;
        setPos(clk, p.x, p.y, p.k);
        placeHandle(clk, p.y, ch, p.k);
      }
    }
    const sbBtn = sb.querySelector(".drag-btn"),
      clkBtn = clk.querySelector(".drag-btn");
    if (sbBtn)
      sbBtn.style.background =
        "rgba(255,255,255," + s.dragBtnOpacity / 100 + ")";
    if (clkBtn)
      clkBtn.style.background =
        "rgba(255,255,255," + c.dragBtnOpacity / 100 + ")";
  }

  function syncSlidersUI() {
    const s = state.searchBar,
      c = state.clock;
    sbTog.checked = s.show;
    sw.value = s.width;
    sh.value = s.height;
    sr.value = s.radius;
    sx.value = Math.round(s.posX);
    sy.value = Math.round(s.posY);
    sod.value = s.opacityDef;
    soh.value = s.opacityHover;
    swv.textContent = s.width + "px";
    shv.textContent = s.height + "px";
    srv.textContent = s.radius + "px";
    sxv.textContent = Math.round(s.posX) + "%";
    syv.textContent = Math.round(s.posY) + "%";
    sodv.textContent = s.opacityDef + "%";
    sohv.textContent = s.opacityHover + "%";
    sdv.textContent = s.dragBtnOpacity + "%";
    sd.value = s.dragBtnOpacity;
    {
      const e1 = $("ssc"),
        e2 = $("sscv");
      if (e1) {
        e1.value = Math.round((s.scale || 1) * 100);
        if (e2) e2.textContent = Math.round((s.scale || 1) * 100) + "%";
      }
    }
    {
      const e1 = $("csc"),
        e2 = $("cscv");
      if (e1) {
        e1.value = Math.round((c.scale || 1) * 100);
        if (e2) e2.textContent = Math.round((c.scale || 1) * 100) + "%";
      }
    }

    ct.checked = c.show;
    {
      const e1 = $("clk-sec"),
        e2 = $("clk-date"),
        e3 = $("clk-lunar");
      if (e1) e1.checked = !!c.showSeconds;
      if (e2) e2.checked = !!c.showDate;
      if (e3) e3.checked = !!c.showLunar;
    }
    csz.value = c.fontSize;
    co.value = c.opacity;
    cfw.value = c.fontWeight;
    cx.value = Math.round(c.posX);
    cy.value = Math.round(c.posY);
    cd.value = c.dragBtnOpacity;
    cszv.textContent = c.fontSize + "px";
    cov.textContent = c.opacity + "%";
    cfwv.textContent = c.fontWeight;
    cxv.textContent = Math.round(c.posX) + "%";
    cyv.textContent = Math.round(c.posY) + "%";
    {
      const g = $("gsc"),
        gv = $("gscv"),
        sn = $("snapx");
      if (g) {
        g.value = Math.round((state.globalScale || 1) * 100);
        if (gv) gv.textContent = g.value + "%";
      }
      if (sn) sn.checked = !!state.snapX;
      const sp2 = $("snapp");
      if (sp2) sp2.checked = !!state.snapPair;
    }
    cdv.textContent = c.dragBtnOpacity + "%";
    ccol.value = c.color;
    ccolv.textContent = c.color === "light" ? "白色" : "黑色";
    es.value = state.engine;
    vv.textContent = state.videoVolume + "%";
    vol.value = state.videoVolume;
  }

  function applyAll() {
    applyCSS();
    applyPositions();
    syncSlidersUI();
    autoSave();
  }

  /* ═══════════════════════════ Slider Handlers ═══════════════════════════ */
  function onSS(e) {
    const s = state.searchBar;
    s.show = sbTog.checked;
    s.width = +sw.value;
    s.height = +sh.value;
    s.radius = +sr.value;
    if (e && (e.target === sx || e.target === sy)) {
      s.posX = +sx.value;
      s.posY = +sy.value;
    }
    {
      const el = $("ssc");
      if (el) {
        s.scale = +el.value / 100;
      }
    }
    s.opacityDef = +sod.value;
    s.opacityHover = +soh.value;
    s.dragBtnOpacity = +sd.value;
    applyAll();
  }
  function onCS(e) {
    const c = state.clock;
    c.show = ct.checked;
    {
      const e1 = $("clk-sec"),
        e2 = $("clk-date"),
        e3 = $("clk-lunar");
      if (e1) c.showSeconds = e1.checked;
      if (e2) c.showDate = e2.checked;
      if (e3) c.showLunar = e3.checked;
    }
    c.color = ccol.value;
    c.fontSize = +csz.value;
    c.opacity = +co.value;
    c.fontWeight = +cfw.value;
    if (e && (e.target === cx || e.target === cy)) {
      c.posX = +cx.value;
      c.posY = +cy.value;
    }
    {
      const el = $("csc");
      if (el) {
        c.scale = +el.value / 100;
      }
    }
    c.dragBtnOpacity = +cd.value;
    if (e && (e.target === $("clk-sec") || e.target === $("clk-date") || e.target === $("clk-lunar"))) {
      startTick();
    }
    applyAll();
  }

  sbTog.addEventListener("change", onSS);
  sw.addEventListener("input", onSS);
  sh.addEventListener("input", onSS);
  sr.addEventListener("input", onSS);
  sx.addEventListener("input", onSS);
  sy.addEventListener("input", onSS);
  sod.addEventListener("input", onSS);
  soh.addEventListener("input", onSS);
  sd.addEventListener("input", onSS);
  ct.addEventListener("change", onCS);
  // 新增的三个开关也走同一条 onCS 通路
  ["clk-sec", "clk-date", "clk-lunar"].forEach((id) => {
    const el = $(id);
    if (el) el.addEventListener("change", onCS);
  });
  ccol.addEventListener("change", onCS);
  csz.addEventListener("input", onCS);
  co.addEventListener("input", onCS);
  cfw.addEventListener("input", onCS);
  cx.addEventListener("input", onCS);
  cy.addEventListener("input", onCS);
  cd.addEventListener("input", onCS);
  es.addEventListener("change", () => {
    state.engine = es.value;
    autoSave();
  });
  vol.addEventListener("input", () => {
    state.videoVolume = +vol.value;
    vv.textContent = vol.value + "%";
    if (_cv) activateAudio(_cv);
    autoSave();
  });
  // 还原默认的唯一入口：全部还原与单项还原共用这里的取值规则
  function resetSearchBarToDefault() {
    Object.assign(state.searchBar, DEF.searchBar);
    state.searchBar.posX = DEF.searchBar.posX;
    state.searchBar.posY = computeSearchBarPosY();
  }
  function resetClockToDefault() {
    Object.assign(state.clock, DEF.clock);
    state.clock.posX = DEF.clock.posX;
    state.clock.posY = computeClockPosY();
  }
  rSb.addEventListener("click", () => {
    resetSearchBarToDefault();
    applyAll();
    toast("搜索栏已还原");
  });
  rClk.addEventListener("click", () => {
    resetClockToDefault();
    startTick(); // 三个开关被重置为关，副行立即消失，定时器频率也跟着回 10s
    applyAll();
    toast("时间已还原");
  });

  /* ═══════════════════════════ Panel Toggle ═══════════════════════════ */
  function op() {
    pn.classList.add("open");
    ov.classList.add("show");
    gear.setAttribute("aria-expanded", "true");
  }
  function cp() {
    pn.classList.remove("open");
    ov.classList.remove("show");
    gear.setAttribute("aria-expanded", "false");
  }
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && pn.classList.contains("open")) {
      cp();
      gear.focus({ preventScroll: true });
    }
  });
  document.addEventListener("click", (e) => {
    if (!pn.classList.contains("open")) return;
    if (e.target.closest("#settings-panel") || e.target.closest("#gear-btn")) return;
    cp();
  });
  gear.addEventListener("click", () =>
    pn.classList.contains("open") ? cp() : op(),
  );
  // overlay 已 pointer-events:none（不吃指针），关闭由 document 点面板外 + Esc 负责，
  // 这里不再给 overlay 挂 click（挂了也永远不会触发）
  function setCollapsed(t, collapsed) {
    t.classList.toggle("closed", collapsed);
    if (collapsed) {
      t.setAttribute("aria-hidden", "true");
      t.setAttribute("inert", "");
    } else {
      t.removeAttribute("aria-hidden");
      t.removeAttribute("inert");
    }
  }
  document
    .querySelectorAll(".collapse-body.closed")
    .forEach((t) => setCollapsed(t, true));
  document.querySelectorAll(".collapse-header").forEach((h) => {
    const tid = h.dataset.target;
    if (tid) {
      h.setAttribute("aria-controls", tid);
      h.setAttribute(
        "aria-expanded",
        String(!document.getElementById(tid).classList.contains("closed")),
      );
    }
    h.addEventListener("click", () => {
      if (h.dataset.busy === "1") return;
      h.dataset.busy = "1";
      setTimeout(() => {
        delete h.dataset.busy;
      }, 320);
      const t = document.getElementById(h.dataset.target);
      if (!t) return;
      h.querySelector(".arrow").classList.toggle("open");
      if (t.classList.contains("closed")) {
        t.style.maxHeight = t.scrollHeight + "px";
        setCollapsed(t, false);
        h.setAttribute("aria-expanded", "true");
      } else {
        t.style.maxHeight = "0";
        t.addEventListener("transitionend", () => setCollapsed(t, true), {
          once: true,
        });
        h.setAttribute("aria-expanded", "false");
      }
    });
  });

  /* ═══════════════════════════ Search ═══════════════════════════ */
  si.addEventListener("keydown", (e) => {
    // 中文输入法上屏的那一下也是 Enter（isComposing / keyCode 229），不能当成搜索
    if (e.isComposing || e.keyCode === 229) return;
    if (e.key !== "Enter") return;
    const q = si.value.trim();
    if (!q) return;
    window.open(getSearchUrl(es.value, q), "_blank");
    si.value = "";
  });

  /* ── 点谁谁到上层：被按下的组件提到另一个之上（方案 A，只解决"点得到的那层"） ── */
  document.addEventListener(
    "pointerdown",
    (e) => {
      const hit = e.target.closest ? e.target.closest("#clock, #search-bar") : null;
      if (!hit || hit === clk) {
        if (clk) clk.style.zIndex = "6";
        if (sb) sb.style.zIndex = "5";
        return;
      }
      clk.style.zIndex = "5";
      sb.style.zIndex = "6";
    },
    true,
  );

  /* ═══════════════════════════ Drag ═══════════════════════════ */
  let _drag = null;
  function dragSize(p) {
    if (p === clk)
      return { w: clk.offsetWidth, h: clk.offsetHeight, k: state.clock.scale };
    return {
      w: state.searchBar.width,
      h: state.searchBar.height,
      k: state.searchBar.scale,
    };
  }
  document.querySelectorAll(".drag-btn").forEach((btn) => {
    const p = btn.parentElement;
    btn.addEventListener("pointerdown", (e) => {
      if (e.button !== undefined && e.button !== 0) return;
      const r = p.getBoundingClientRect();
      _drag = {
        p: p,
        btn: btn,
        pid: e.pointerId,
        lx: e.clientX,
        ly: e.clientY,
        vx: r.left + r.width / 2,
        vy: r.top + r.height / 2,
        px: e.clientX,
        py: e.clientY,
      };
      if (btn.setPointerCapture)
        try {
          btn.setPointerCapture(e.pointerId);
        } catch (err) {}
      p.classList.add("dragging");
      e.preventDefault();
    });
  });
  document.addEventListener("pointermove", (e) => {
    if (!_drag || e.pointerId !== _drag.pid) return;
    _drag.lx = e.clientX;
    _drag.ly = e.clientY;
    const t = viewT(),
      d = state.design,
      p = _drag.p;
    const vx = snapCenter(_drag.vx + (e.clientX - _drag.px), p),
      vy = _drag.vy + (e.clientY - _drag.py);
    const pX = ((vx - t.ox) / t.s / d.w) * 100,
      pY = ((vy - t.oy) / t.s / d.h) * 100;
    const z = dragSize(p),
      q = designPx(pX, pY, z.w, z.h, z.k);
    setPos(p, q.x, q.y, q.k);
  });
  function endDrag(e) {
    if (!_drag) return;
    if (e && e.pointerId !== _drag.pid) return;
    const t = viewT(),
      d = state.design,
      p = _drag.p;
    const px = e && e.clientX != null ? e.clientX : _drag.lx;
    const py = e && e.clientY != null ? e.clientY : _drag.ly;
    const vx = snapCenter(_drag.vx + (px - _drag.px), p),
      vy = _drag.vy + (py - _drag.py);
    const pX = ((vx - t.ox) / t.s / d.w) * 100,
      pY = ((vy - t.oy) / t.s / d.h) * 100;
    const z = dragSize(p),
      c = clampPct(z.w, z.h, pX, pY, z.k);
    if (p === clk) {
      state.clock.posX = c.pX;
      state.clock.posY = c.pY;
    } else {
      state.searchBar.posX = c.pX;
      state.searchBar.posY = c.pY;
    }
    setGuide(false);
    p.classList.remove("dragging");
    _drag = null;
    syncSlidersUI();
    applyAll();
    saveNow();
  }
  document.addEventListener("pointerup", endDrag);
  document.addEventListener("pointercancel", endDrag);

  /* ═══════════════════════════ Background Storage ═══════════════════════════ */
  let _dbP = null;
  function odb() {
    if (_dbP) return _dbP;
    _dbP = new Promise((res, rej) => {
      const r = indexedDB.open("ntp-bg-store", 2);
      r.onupgradeneeded = (e) => {
        const d = e.target.result;
        const tx = e.target.transaction;
        if (!d.objectStoreNames.contains("bgs"))
          d.createObjectStore("bgs", { keyPath: "id" });
        // 旧 store 必须"先搬运再删除"，直接 delete 等于把用户已保存的背景全清掉
        if (d.objectStoreNames.contains("backgrounds")) {
          const legacy = tx.objectStore("backgrounds");
          const target = tx.objectStore("bgs");
          legacy.openCursor().onsuccess = (ev) => {
            const cur = ev.target.result;
            if (cur) {
              const v = cur.value || {};
              target.put({
                id: v.id || cur.key,
                name: v.name || "未命名背景",
                type: v.type || "image",
                data: v.data != null ? v.data : v,
                at: v.at || Date.now(),
              });
              cur.continue();
              return;
            }
            try {
              d.deleteObjectStore("backgrounds");
            } catch (_) {}
          };
        }
      };
      r.onsuccess = () => {
        const db = r.result;
        db.onversionchange = () => {
          db.close();
          _dbP = null;
        };
        res(db);
      };
      r.onerror = () => {
        _dbP = null;
        rej(r.error);
      };
      r.onblocked = () => {
        _dbP = null;
      };
    });
    return _dbP;
  }
  async function bgP(id, n, t, b) {
    const db = await odb(),
      tx = db.transaction("bgs", "readwrite");
    tx.objectStore("bgs").put({
      id,
      name: n,
      type: t,
      data: b,
      at: Date.now(),
    });
    await new Promise((r) => (tx.oncomplete = r));
  }
  async function bgG(id) {
    const db = await odb();
    return new Promise((res, rej) => {
      const r = db.transaction("bgs", "readonly").objectStore("bgs").get(id);
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
  }
  async function bgD(id) {
    const db = await odb(),
      tx = db.transaction("bgs", "readwrite");
    tx.objectStore("bgs").delete(id);
    await new Promise((r) => (tx.oncomplete = r));
  }
  // IndexedDB 操作的兜底包装
  async function safeBgGet(id) {
    try {
      return await bgG(id);
    } catch {
      return null;
    }
  }
  async function safeBgDel(id) {
    try {
      await bgD(id);
    } catch {}
  }

  function gBM() {
    try {
      return JSON.parse(localStorage.getItem("ntp_bg_meta") || "[]");
    } catch {
      return [];
    }
  }
  function sBM(m) {
    localStorage.setItem("ntp_bg_meta", JSON.stringify(m));
  }
  function gAB() {
    return localStorage.getItem("ntp_active_bg") || null;
  }
  function sAB(id) {
    if (id) localStorage.setItem("ntp_active_bg", id);
    else localStorage.removeItem("ntp_active_bg");
  }

  function buildBgLst() {
    for (const u of _thumbBlobUrls) URL.revokeObjectURL(u);
    _thumbBlobUrls = [];
    const meta = gBM().sort((a, b) => b.at - a.at),
      aid = gAB();
    if (!meta.length) {
      bgLst.innerHTML = '<div class="bg-empty">暂无已保存背景</div>';
      return;
    }
    bgLst.innerHTML = "";
    for (const m of meta) {
      const el = document.createElement("div");
      el.className = "bg-item" + (m.id === aid ? " active" : "");
      el.dataset.bgId = m.id;
      const th = document.createElement("div");
      th.className = "bg-thumb" + (m.type === "video" ? " vt" : "");
      if (m.type === "video") th.textContent = "🎬";
      else
        safeBgGet(m.id)
          .then((e) => {
            if (e && e.data) {
              const u = getMediaUrl(e.data);
              if (isBlobData(e.data)) _thumbBlobUrls.push(u);
              th.style.backgroundImage = "url(" + u + ")";
            }
          })
          .catch(() => {});
      const nm = document.createElement("span");
      nm.className = "bg-name";
      nm.textContent = m.name;
      const dl = document.createElement("button");
      dl.className = "bg-del";
      dl.textContent = "×";
      dl.addEventListener("click", async (e) => {
        e.stopPropagation();
        await safeBgDel(m.id);
        const m2 = gBM().filter((x) => x.id !== m.id);
        sBM(m2);
        if (gAB() === m.id) rBgF();
        buildBgLst();
        toast("已删除: " + m.name);
      });
      el.appendChild(th);
      el.appendChild(nm);
      el.appendChild(dl);
      el.addEventListener("click", () => {
        aBg(m.id);
        toast("已切换: " + m.name);
      });
      bgLst.appendChild(el);
    }
  }
  function uBgA(id) {
    bgLst
      .querySelectorAll(".bg-item")
      .forEach((e) => e.classList.toggle("active", e.dataset.bgId === id));
  }
  async function aBg(id) {
    if (_bgBlobUrl) {
      URL.revokeObjectURL(_bgBlobUrl);
      _bgBlobUrl = null;
    }
    if (!id) {
      rBgF();
      sAB(null);
      uBgA(null);
      return;
    }
    bgL.style.display = "none";
    bgL.style.backgroundImage = "";
    bgL.classList.remove("uploaded");
    const e = await safeBgGet(id);
    if (!e) {
      rBgF();
      sAB(null);
      uBgA(null);
      return;
    }
    sAB(id);
    uBgA(id);
    if (_cv) {
      _cv.remove();
      _cv = null;
    }
    const url = getMediaUrl(e.data);
    if (isBlobData(e.data)) _bgBlobUrl = url;
    if (e.type === "video") {
      _cv = document.createElement("video");
      _cv.id = "cv";
      _cv.src = url;
      const reduceMotion =
        window.matchMedia &&
        window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      _cv.autoplay = !reduceMotion;
      _cv.loop = true;
      _cv.muted = true;
      _cv.playsInline = true;
      if (reduceMotion) {
        // 系统要求减少动效：只留首帧，不进播放循环
        _cv.preload = "metadata";
      } else if (state.videoVolume > 0) {
        _cv.muted = false;
        _cv.volume = state.videoVolume / 100;
        _cv.play().catch(() => {
          _cv.muted = true;
        });
      } else {
        _cv.play().catch(() => {});
      }
      _cv.disablePictureInPicture = true;
      _cv.setAttribute(
        "controlslist",
        "nodownload nofullscreen noremoteplayback",
      );
      _cv.style.cssText =
        "position:fixed;inset:0;z-index:1;width:100%;height:100%;object-fit:cover;";
      bgL.after(_cv);
    } else {
      bgL.style.display = "";
      bgL.style.backgroundImage = "url(" + url + ")";
      bgL.classList.add("uploaded");
    }
  }
  async function cImg(f, mP) {
    try {
      const i = await new Promise((y, n) => {
        const I = new Image();
        I.onload = () => y(I);
        I.onerror = n;
        I.src = URL.createObjectURL(f);
      });
      if (i.width * i.height <= mP) {
        URL.revokeObjectURL(i.src);
        return null;
      }
      const s = Math.sqrt(mP / (i.width * i.height)),
        c = document.createElement("canvas");
      c.width = Math.round(i.width * s);
      c.height = Math.round(i.height * s);
      c.getContext("2d").drawImage(i, 0, 0, c.width, c.height);
      URL.revokeObjectURL(i.src);
      return new Promise((r) => c.toBlob(r, "image/jpeg", 0.85));
    } catch {
      return null;
    }
  }
  function getMediaUrl(d) {
    return typeof d === "string" ? d : URL.createObjectURL(d);
  }
  function isBlobData(d) {
    return typeof d !== "string";
  }

  function rBgF() {
    if (_bgBlobUrl) {
      URL.revokeObjectURL(_bgBlobUrl);
      _bgBlobUrl = null;
    }
    if (_cv) {
      _cv.remove();
      _cv = null;
    }
    bgL.style.display = "";
    bgL.style.backgroundImage = "";
    bgL.classList.remove("uploaded");
    bgUp.value = "";
    sAB(null);
    uBgA(null);
  }

  /* ═══════════════════════════ Background Upload ═══════════════════════════ */
  bgUp.addEventListener("change", async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    const meta = gBM();
    if (meta.some((x) => x.name === f.name)) {
      toast("已有同名背景: " + f.name);
      e.target.value = "";
      return;
    }
    let t = f.type.startsWith("video/") ? "video" : "image",
      blobToStore = f;
    if (t === "image") {
      const cp = await cImg(f, 1920 * 1080);
      if (cp) {
        blobToStore = cp;
        toast(
          "图片已压缩 (" +
            Math.round(f.size / 1024) +
            "KB→" +
            Math.round(cp.size / 1024) +
            "KB)",
        );
      }
    }
    const id =
      "bg_" + Date.now() + "_" + Math.random().toString(36).slice(2, 6);
    try {
      await bgP(id, f.name, t, blobToStore);
      meta.push({ id, name: f.name, type: t, at: Date.now() });
      sBM(meta);
      await aBg(id);
      buildBgLst();
      toast("背景已保存: " + f.name);
      cp();
    } catch (e) {
      toast("保存失败，请重试");
    }
  });
  rBg.addEventListener("click", () => {
    state.videoVolume = 100;
    vol.value = 100;
    vv.textContent = "100%";
    rBgF();
    autoSave();
    toast("背景已还原");
  });
  (async () => {
    const a = gAB();
    if (a) await aBg(a);
    buildBgLst();
  })();

  /* ═══════════════════════════ Clock Tick ═══════════════════════════ */
  const clkTimeEl = ci.querySelector(".clk-time");
  const clkSubEl = ci.querySelector(".clk-sub");
  let _tkTimer = null;

  // 农历：用 dateStyle long 的 formatToParts 才能拿到「廿一」这种汉字日期，
  // month/day 的 numeric 形式会给阿拉伯数字（十月21日）。
  function lunarText(d) {
    try {
      const parts = new Intl.DateTimeFormat("zh-CN-u-ca-chinese", {
        dateStyle: "long",
      }).formatToParts(d);
      const get = (t) => (parts.find((p) => p.type === t) || {}).value || "";
      const yearName = get("yearName");
      const month = get("month");
      const day = get("day");
      if (!month || !day) return "";
      return (yearName ? yearName + "年" : "") + month + day;
    } catch (e) {
      return "";
    }
  }

  function tk() {
    const c = state.clock;
    const d = new Date();
    const opts = { hour: "2-digit", minute: "2-digit", hour12: false };
    if (c.showSeconds) opts.second = "2-digit";
    clkTimeEl.textContent = d.toLocaleTimeString("zh-CN", opts);
    const parts = [];
    if (c.showDate) {
      parts.push(
        d.getMonth() + 1 + "月" + d.getDate() + "日 " +
          d.toLocaleDateString("zh-CN", { weekday: "long" }),
      );
    }
    if (c.showLunar) {
      const L = lunarText(d);
      if (L) parts.push("农历" + L);
    }
    clkSubEl.textContent = parts.join(" · ");
    clkSubEl.style.display = parts.length ? "" : "none";
  }

  function startTick() {
    clearInterval(_tkTimer);
    tk();
    // 有秒才需要每秒刷新，否则 10 秒一次足够（省电、少一次重排）
    _tkTimer = setInterval(tk, state.clock.showSeconds ? 1000 : 10000);
  }
  startTick();

  /* ═══════════════════════════ Templates ═══════════════════════════ */
  function gTP() {
    try {
      return JSON.parse(localStorage.getItem("ntp_templates") || "[]");
    } catch {
      return [];
    }
  }
  function sTP(t) {
    localStorage.setItem("ntp_templates", JSON.stringify(t));
  }
  function sSt() {
    return {
      layoutRev: state.layoutRev,
      design: { ...state.design },
      globalScale: state.globalScale,
      snapX: state.snapX,
      snapPair: state.snapPair,
      volDef100: state.volDef100,
      searchBar: { ...state.searchBar },
      clock: { ...state.clock },
      engine: state.engine,
      backgroundId: gAB(),
      videoVolume: state.videoVolume,
    };
  }
  // 脏标记：只有真的改过才在 pagehide 落盘，避免「测试台清空存档后被上一页写回」
  function saveNow() {
    clearTimeout(_as);
    try {
      localStorage.setItem("ntp_state", JSON.stringify(sSt()));
    } catch (e) {}
    _dirty = false;
  }
  // 说明：pagehide/visibilitychange 自动落盘会让"外部先写好存档再导航"的场景被旧状态覆盖
  // （测试台用 localStorage 直接种数据就会踩到），所以这里只保留函数、不自动挂载。
  function flushSave() {
    clearTimeout(_as);
    if (_dirty) saveNow();
  }
  function autoSave() {
    _dirty = true;
    clearTimeout(_as);
    _as = setTimeout(saveNow, 150); // 500ms 时关标签会丢，收窄窗口
  }
  function aTP(tpl) {
    Object.assign(state.searchBar, tpl.searchBar);
    Object.assign(state.clock, tpl.clock);
    if (tpl.videoVolume !== undefined) {
      state.videoVolume = tpl.videoVolume;
      vol.value = tpl.videoVolume;
      vv.textContent = tpl.videoVolume + "%";
    }
    applyAll();
    if (tpl.backgroundId) aBg(tpl.backgroundId);
    else rBgF();
    autoSave();
    toast("已切换: " + tpl.name);
  }
  function bTP() {
    const tpls = gTP();
    if (!tpls.length) {
      tplLst.innerHTML = '<div class="tpl-empty">暂无模板</div>';
      return;
    }
    tplLst.innerHTML = tpls
      .map(
        (t, i) =>
          '<div class="tpl-item" data-idx="' +
          i +
          '"><span class="tpl-name">' +
          eH(t.name) +
          '</span><button class="tpl-del" data-idx="' +
          i +
          '">×</button></div>',
      )
      .join("");
    tplLst.querySelectorAll(".tpl-item").forEach((el) => {
      el.addEventListener("click", (e) => {
        if (e.target.closest(".tpl-del")) return;
        const t = gTP(),
          i = +el.dataset.idx;
        if (t[i]) aTP(t[i]);
      });
    });
    tplLst.querySelectorAll(".tpl-del").forEach((b) => {
      b.addEventListener("click", (e) => {
        e.stopPropagation();
        const t = gTP(),
          i = +b.dataset.idx;
        if (t[i]) {
          t.splice(i, 1);
          sTP(t);
          bTP();
          toast("已删除");
        }
      });
    });
  }
  tplSv.addEventListener("click", () => {
    const n = tplN.value.trim();
    if (!n) {
      toast("请输入模板名称");
      return;
    }
    const tpls = gTP();
    const d = {
      name: n,
      searchBar: { ...state.searchBar },
      clock: { ...state.clock },
      backgroundId: gAB(),
      videoVolume: state.videoVolume,
    };
    const ex = tpls.findIndex((t) => t.name === n);
    if (ex >= 0) {
      tpls[ex] = d;
      toast("已覆盖: " + n);
    } else {
      tpls.push(d);
      toast("已保存: " + n);
    }
    sTP(tpls);
    tplN.value = "";
    bTP();
  });
  tplN.addEventListener("keydown", (e) => {
    if (e.key === "Enter") tplSv.click();
  });
  function eH(s) {
    const d = document.createElement("div");
    d.textContent = s;
    return d.innerHTML;
  }

  /* ═══════════════════════════ Toast ═══════════════════════════ */
  let tt;
  function toast(m) {
    ht.textContent = m;
    ht.classList.add("show");
    clearTimeout(tt);
    tt = setTimeout(() => ht.classList.remove("show"), 2000);
  }

  /* ═══════════════════════════ Init ═══════════════════════════ */
  applyAll();
  bTP();
  setTimeout(() => toast("⚪ 底部圆钮拖拽 · ⚙ 齿轮设置"), 1500);

  /* ═══════════════════════════ Window Events ═══════════════════════════ */
  addEventListener("resize", () => {
    // resize 只重排，不落库：窗口/显示器变化不该改写用户保存的布局
    applyCSS();
    applyPositions();
    syncSlidersUI();
  });
  document.addEventListener("visibilitychange", () => {
    if (!_cv) return;
    if (document.hidden) {
      _cv.muted = true;
    } else if (state.videoVolume > 0) {
      _cv.muted = false;
      _cv.volume = state.videoVolume / 100;
      _cv.play().catch(() => {});
    }
  });
  function activateAudio(v) {
    if (state.videoVolume > 0) {
      v.muted = false;
      v.volume = state.videoVolume / 100;
      v.play().catch(() => {});
    } else {
      v.muted = true;
    }
  }
  document.addEventListener(
    "pointerdown",
    () => {
      if (_cv) activateAudio(_cv);
    },
    { once: true },
  );

  (function () {
    const g = $("gsc"),
      sn = $("snapx"),
      sp = $("snapp"),
      a = $("ssc"),
      b = $("csc");
    if (g)
      g.addEventListener("input", () => {
        state.globalScale = +g.value / 100;
        syncSlidersUI();
        applyAll();
      });
    if (sn)
      sn.addEventListener("change", () => {
        state.snapX = sn.checked;
        autoSave();
      });
    if (sp)
      sp.addEventListener("change", () => {
        state.snapPair = sp.checked;
        autoSave();
      });
    if (a)
      a.addEventListener("input", () => {
        state.searchBar.scale = +a.value / 100;
        applyAll();
      });
    if (b)
      b.addEventListener("input", () => {
        state.clock.scale = +b.value / 100;
        applyAll();
      });
  })();

  const REFRESH_SVG =
    '<svg viewBox="0 0 24 24" width="9" height="9" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.5 12a8.5 8.5 0 1 0 2.6-6.1"/><path d="M3.5 4.2v4.6h4.6"/></svg>';
  /* 单项还原：给每个可调项注入 ↺ 按钮 */
  (function () {
    const MAP = {
      sc: {
        宽度: "searchBar.width",
        高度: "searchBar.height",
        圆角: "searchBar.radius",
        整体大小: "searchBar.scale",
        水平位置: "searchBar.posX",
        垂直位置: "searchBar.posY",
        默认透明度: "searchBar.opacityDef",
        悬停透明度: "searchBar.opacityHover",
        拖拽钮常显透明度: "searchBar.dragBtnOpacity",
      },
      cc: {
        字体颜色: "clock.color",
        字号: "clock.fontSize",
        透明度: "clock.opacity",
        字重: "clock.fontWeight",
        整体大小: "clock.scale",
        水平位置: "clock.posX",
        垂直位置: "clock.posY",
        拖拽钮常显透明度: "clock.dragBtnOpacity",
      },
      misc: { 全局缩放系数: "globalScale" },
    };
    const DEFV = { globalScale: 1 };
    function getDef(path) {
      const p = path.split(".");
      return p.length === 1 ? DEFV[p[0]] : DEF[p[0]][p[1]];
    }
    function setPath(path, v) {
      const p = path.split(".");
      if (p.length === 1) state[p[0]] = v;
      else state[p[0]][p[1]] = v;
    }
    Object.keys(MAP).forEach(function (sec) {
      const body = document.getElementById(sec);
      if (!body) return;
      body.querySelectorAll(".setting-row").forEach(function (row) {
        const lab = row.querySelector(".row-header label");
        if (!lab) return;
        const path = MAP[sec][lab.textContent.trim()];
        if (!path) return;
        const hd = row.querySelector(".row-header");
        if (!hd || hd.querySelector(".reset-one")) return;
        const b = document.createElement("button");
        b.className = "reset-one";
        b.type = "button";
        b.title = "还原该项默认值";
        b.innerHTML = REFRESH_SVG;
        b.addEventListener("click", function (ev) {
          ev.preventDefault();
          ev.stopPropagation();
          let v = getDef(path);
          // 垂直位置和全部还原保持一致：用复合块公式算，而不是 DEF 里的 50/40
          if (path === "clock.posY") v = computeClockPosY();
          else if (path === "searchBar.posY") v = computeSearchBarPosY();
          setPath(path, v);
          if (path === "clock.showSeconds") startTick();
          applyAll();
          syncSlidersUI();
          saveNow();
        });
        const wrap = document.createElement("span");
        wrap.className = "lab-wrap";
        lab.parentNode.insertBefore(wrap, lab);
        wrap.appendChild(lab);
        wrap.appendChild(b);
      });
    });
  })();
  (function () {
    ["reset-search", "reset-clock"].forEach(function (id) {
      var b = document.getElementById(id);
      if (b) b.innerHTML = REFRESH_SVG + " 还原全部默认";
    });
    var rb = document.getElementById("reset-bg");
    if (rb) rb.innerHTML = REFRESH_SVG + " 还原默认背景";
  })();
})();