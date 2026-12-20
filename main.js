const { Plugin, getAllTags } = require("obsidian");

function rgbIntToHex(rgb) {
  if (typeof rgb !== "number") return "#888888";
  return "#" + (rgb & 0xffffff).toString(16).padStart(6, "0");
}

function lightenHex(hex, amount) {
  const clean = hex.replace("#", "");
  const r = parseInt(clean.slice(0, 2), 16) || 136;
  const g = parseInt(clean.slice(2, 4), 16) || 136;
  const b = parseInt(clean.slice(4, 6), 16) || 136;
  const nr = Math.min(255, Math.round(r + (255 - r) * amount));
  const ng = Math.min(255, Math.round(g + (255 - g) * amount));
  const nb = Math.min(255, Math.round(b + (255 - b) * amount));
  return `rgb(${nr}, ${ng}, ${nb})`;
}

function getOpaqueBgRgb(el) {
  let curr = el;
  while (curr && curr !== document.documentElement) {
    const bg = getComputedStyle(curr).backgroundColor;
    const m = bg && bg.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/);
    if (m) {
      const a = m[4] !== undefined ? parseFloat(m[4]) : 1;
      if (a > 0.5) return [parseInt(m[1], 10), parseInt(m[2], 10), parseInt(m[3], 10)];
    }
    curr = curr.parentElement;
  }
  return [30, 30, 30];
}

function tokenizeQuery(query) {
  const regex = /(?:-)?(?:\[[^\]]+\]|(?:tag|path|file):(?:"[^"]*"|\S+)|"[^"]*"|\S+)/g;
  return query.match(regex) || [];
}

function matchSingleTerm(term, filePath, fileName, tags, frontmatter) {
  let negated = false;
  let t = term.trim();
  if (t.startsWith("-")) {
    negated = true;
    t = t.slice(1);
  }

  let matched = false;
  const lower = t.toLowerCase();

  if (lower.startsWith("tag:")) {
    let target = t.slice(4).replace(/^["']|["']$/g, "").toLowerCase();
    if (!target.startsWith("#")) target = "#" + target;
    matched = tags.some((tag) => tag === target || tag.startsWith(target + "/"));
  } else if (lower.startsWith("path:")) {
    const target = t.slice(5).replace(/^["']|["']$/g, "").toLowerCase();
    matched = filePath.toLowerCase().includes(target);
  } else if (lower.startsWith("file:")) {
    const target = t.slice(5).replace(/^["']|["']$/g, "").toLowerCase();
    matched = fileName.toLowerCase().includes(target);
  } else if (t.startsWith("[") && t.endsWith("]")) {
    const inner = t.slice(1, -1);
    const colonIdx = inner.indexOf(":");
    if (colonIdx !== -1 && frontmatter) {
      const key = inner.slice(0, colonIdx).trim().replace(/^["']|["']$/g, "").toLowerCase();
      const val = inner.slice(colonIdx + 1).trim().replace(/^["']|["']$/g, "").toLowerCase();

      for (const [fmKey, fmVal] of Object.entries(frontmatter)) {
        if (fmKey.toLowerCase() === key && fmVal != null) {
          if (Array.isArray(fmVal)) {
            matched = fmVal.some((v) => String(v).toLowerCase().includes(val));
          } else {
            matched = String(fmVal).toLowerCase().includes(val);
          }
          break;
        }
      }
    }
  } else {
    const target = t.replace(/^["']|["']$/g, "").toLowerCase();
    matched = filePath.toLowerCase().includes(target);
  }

  return negated ? !matched : matched;
}

function collectTags(cache) {
  const tagSet = new Set();
  if (cache) {
    (getAllTags(cache) || []).forEach((t) => tagSet.add(t.toLowerCase()));
    const fmTags = cache.frontmatter?.tags ?? cache.frontmatter?.tag;
    if (Array.isArray(fmTags)) {
      fmTags.forEach((t) => {
        if (typeof t === "string" && t.trim()) {
          const clean = t.trim().toLowerCase();
          tagSet.add(clean.startsWith("#") ? clean : "#" + clean);
        }
      });
    } else if (typeof fmTags === "string" && fmTags.trim()) {
      fmTags.split(/[\s,]+/).forEach((t) => {
        if (t.trim()) {
          const clean = t.trim().toLowerCase();
          tagSet.add(clean.startsWith("#") ? clean : "#" + clean);
        }
      });
    }
  }
  return [...tagSet];
}

function matchesGroupQuery(app, nodeId, query) {
  const file = app.vault.getAbstractFileByPath(nodeId);
  const cache = file ? app.metadataCache.getFileCache(file) : null;
  const tags = collectTags(cache);
  const frontmatter = cache?.frontmatter || null;
  const fileName = nodeId.split("/").pop().replace(/\.md$/i, "");

  const orBranches = query.split(/\s+OR\s+/);
  return orBranches.some((branch) => {
    const terms = tokenizeQuery(branch);
    if (terms.length === 0) return false;
    return terms.every((term) =>
      matchSingleTerm(term, nodeId, fileName, tags, frontmatter)
    );
  });
}

function getNodeScreenPos(node, renderer) {
  if (node.circle && typeof node.circle.getBounds === "function") {
    try {
      const b = node.circle.getBounds();
      if (b && b.width > 0 && b.width < 400 && Number.isFinite(b.x) && Number.isFinite(b.y)) {
        return {
          x: b.x + b.width / 2,
          y: b.y + b.height / 2,
          r: b.width / 2,
        };
      }
    } catch {
      // Fall through to world-coordinate math
    }
  }

  const scale = typeof renderer?.scale === "number" ? renderer.scale : 1;
  const panX = typeof renderer?.panX === "number" ? renderer.panX : 0;
  const panY = typeof renderer?.panY === "number" ? renderer.panY : 0;
  const baseR = typeof node.getSize === "function" ? node.getSize() : 6;

  return {
    x: node.x * scale + panX,
    y: node.y * scale + panY,
    r: Math.max(2, baseR * scale),
  };
}

function drawHighlightedLabel(ctx, node, pos, outerR, textColor, fontFamily) {
  const label =
    node.text?.text ||
    (typeof node.getDisplayText === "function"
      ? node.getDisplayText()
      : node.id.split("/").pop().replace(/\.md$/i, ""));
  if (!label) return;

  ctx.save();
  ctx.fillStyle = textColor;
  ctx.textAlign = "center";

  if (node.text && node.text.visible && typeof node.text.getBounds === "function") {
    try {
      const b = node.text.getBounds();
      if (b && b.width > 0 && b.height > 4 && b.height < 60) {
        const fontSize = Math.max(10, Math.min(20, Math.round(b.height * 0.78)));
        ctx.font = `${fontSize}px ${fontFamily}`;
        ctx.textBaseline = "middle";
        ctx.fillText(label, b.x + b.width / 2, b.y + b.height / 2);
        ctx.restore();
        return;
      }
    } catch {
      // Fallback below
    }
  }

  ctx.font = `12px ${fontFamily}`;
  ctx.textBaseline = "top";
  ctx.fillText(label, pos.x, pos.y + outerR + 6);
  ctx.restore();
}

module.exports = class LegendForGraphPlugin extends Plugin {
  async onload() {
    this.data = (await this.loadData()) || { labels: {} };
    this.viewStates = new Map();

    this.registerEvent(
      this.app.workspace.on("layout-change", () => this.attachToGraphs())
    );
    this.registerEvent(
      this.app.metadataCache.on("changed", () => this.refreshAllMatches())
    );

    this.app.workspace.onLayoutReady(() => this.attachToGraphs());
  }

  onunload() {
    for (const [, state] of this.viewStates) {
      this.cleanupViewState(state);
    }
    this.viewStates.clear();
    document.querySelectorAll(".cgl-legend, .cgl-overlay").forEach((el) => el.remove());
  }

  cleanupViewState(state) {
    if (state.rafId) cancelAnimationFrame(state.rafId);
    if (state.observer) state.observer.disconnect();
    if (state.overlay) state.overlay.remove();
    if (state.legendEl) state.legendEl.remove();
  }

  attachToGraphs() {
    const leaves = [
      ...this.app.workspace.getLeavesOfType("graph"),
      ...this.app.workspace.getLeavesOfType("localgraph"),
    ];

    const activeViews = new Set(leaves.map((l) => l.view));
    for (const [view, state] of this.viewStates) {
      if (!activeViews.has(view)) {
        this.cleanupViewState(state);
        this.viewStates.delete(view);
      }
    }

    leaves.forEach((leaf) => {
      const view = leaf.view;
      const container = view.containerEl.querySelector(".view-content");
      if (!container) return;

      let state = this.viewStates.get(view);
      if (!state) {
        const overlay = container.createEl("canvas", { cls: "cgl-overlay" });
        const legendEl = container.createDiv({ cls: "cgl-legend" });

        state = {
          view,
          container,
          overlay,
          ctx: overlay.getContext("2d"),
          legendEl,
          activeQueries: new Set(),
          hoveredQuery: null,
          hoveredNodeId: null,
          lastHoveredNodeId: null,
          pointer: null,
          groups: [],
          nodeMatches: new Map(),
          observer: null,
          rafId: null,
          rowEls: new Map(),
        };
        this.viewStates.set(view, state);

        this.registerDomEvent(container, "mousemove", (e) => {
          if (e.target.closest(".cgl-legend") || e.target.closest(".graph-controls")) {
            state.pointer = null;
            return;
          }
          const rect = container.getBoundingClientRect();
          state.pointer = { x: e.clientX - rect.left, y: e.clientY - rect.top };
        });
        this.registerDomEvent(container, "mouseleave", () => {
          state.pointer = null;
        });

        const controls = view.containerEl.querySelector(".graph-controls");
        if (controls) {
          let timer;
          const scheduleRender = () => {
            clearTimeout(timer);
            timer = setTimeout(() => this.updateView(state), 120);
          };
          this.registerDomEvent(controls, "input", scheduleRender);
          this.registerDomEvent(controls, "change", scheduleRender);
          this.registerDomEvent(controls, "click", scheduleRender);

          const observer = new MutationObserver(scheduleRender);
          observer.observe(controls, { childList: true, subtree: true });
          state.observer = observer;
        }

        this.startLoop(state);
      }

      this.updateView(state);
    });
  }

  async getColorGroups(view) {
    const liveGroups = view?.dataEngine?.options?.colorGroups;
    if (Array.isArray(liveGroups)) return liveGroups;

    try {
      const raw = await this.app.vault.adapter.read(
        `${this.app.vault.configDir}/graph.json`
      );
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed.colorGroups) ? parsed.colorGroups : [];
    } catch {
      return [];
    }
  }

  async updateView(state) {
    const rawGroups = await this.getColorGroups(state.view);
    state.groups = rawGroups
      .filter((g) => g && g.query && g.query.trim().length > 0)
      .map((g) => ({
        query: g.query.trim(),
        rgb: typeof g.color?.rgb === "number" ? g.color.rgb & 0xffffff : 0x888888,
        hex: rgbIntToHex(g.color?.rgb),
      }));

    const validQueries = new Set(state.groups.map((g) => g.query));
    for (const q of [...state.activeQueries]) {
      if (!validQueries.has(q)) state.activeQueries.delete(q);
    }
    if (state.hoveredQuery && !validQueries.has(state.hoveredQuery)) {
      state.hoveredQuery = null;
    }

    this.computeNodeMatches(state);
    this.renderLegend(state);
  }

  refreshAllMatches() {
    for (const [, state] of this.viewStates) {
      this.computeNodeMatches(state);
    }
  }

  computeNodeMatches(state) {
    state.nodeMatches.clear();
    const nodes = state.view?.renderer?.nodes;
    if (!Array.isArray(nodes)) return;

    for (const node of nodes) {
      const matched = [];
      for (const group of state.groups) {
        if (matchesGroupQuery(this.app, node.id, group.query)) {
          matched.push(group);
        }
      }
      if (matched.length > 0) {
        state.nodeMatches.set(node.id, matched);
      }
    }
  }

  startLoop(state) {
    const tick = () => {
      if (!this.viewStates.has(state.view)) return;
      this.drawFrame(state);
      state.rafId = requestAnimationFrame(tick);
    };
    state.rafId = requestAnimationFrame(tick);
  }

  syncLegendHoverHighlights(state) {
    const matchedQueries = new Set();
    if (state.hoveredNodeId) {
      const matched = state.nodeMatches.get(state.hoveredNodeId) || [];
      matched.forEach((g) => matchedQueries.add(g.query));
    }

    for (const [query, rowEl] of state.rowEls) {
      rowEl.classList.toggle("is-node-hovered", matchedQueries.has(query));
    }
  }

  drawFrame(state) {
    const { container, overlay, ctx } = state;
    const renderer = state.view?.renderer;

    const width = container.clientWidth;
    const height = container.clientHeight;
    const dpr = window.devicePixelRatio || 1;
    if (width === 0 || height === 0) return;

    const targetW = Math.round(width * dpr);
    const targetH = Math.round(height * dpr);
    if (overlay.width !== targetW || overlay.height !== targetH) {
      overlay.width = targetW;
      overlay.height = targetH;
    }

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    if (!renderer || !Array.isArray(renderer.nodes) || renderer.nodes.length === 0) return;

    if (state.nodeMatches.size === 0 && state.groups.length > 0) {
      this.computeNodeMatches(state);
    }

    const positions = new Map();
    for (const node of renderer.nodes) {
      positions.set(node.id, getNodeScreenPos(node, renderer));
    }

    let hoveredNodeId = renderer.hoveredNode?.id || null;
    if (!hoveredNodeId && state.pointer) {
      let bestDist = Infinity;
      for (const node of renderer.nodes) {
        const pos = positions.get(node.id);
        if (!pos) continue;
        const dx = state.pointer.x - pos.x;
        const dy = state.pointer.y - pos.y;
        const dist = Math.hypot(dx, dy);
        const hitR = Math.max(pos.r + 6, 12);
        if (dist <= hitR && dist < bestDist) {
          bestDist = dist;
          hoveredNodeId = node.id;
        }
      }
    }

    state.hoveredNodeId = hoveredNodeId;
    if (state.hoveredNodeId !== state.lastHoveredNodeId) {
      state.lastHoveredNodeId = state.hoveredNodeId;
      this.syncLegendHoverHighlights(state);
    }

    let activeFilterQueries = null;
    if (state.hoveredQuery) {
      activeFilterQueries = new Set([state.hoveredQuery]);
    } else if (state.activeQueries.size > 0) {
      activeFilterQueries = state.activeQueries;
    }

    const isLegendFiltered = Boolean(activeFilterQueries);

    const nativeFocusedIds = new Set();
    if (!isLegendFiltered && hoveredNodeId) {
      nativeFocusedIds.add(hoveredNodeId);
      if (Array.isArray(renderer.links)) {
        for (const link of renderer.links) {
          if (link.source?.id === hoveredNodeId && link.target?.id) {
            nativeFocusedIds.add(link.target.id);
          } else if (link.target?.id === hoveredNodeId && link.source?.id) {
            nativeFocusedIds.add(link.source.id);
          }
        }
      }
    }

    // PASS 1: Draw all concentric rings before the dimming veil
    for (const node of renderer.nodes) {
      const matched = state.nodeMatches.get(node.id) || [];
      if (matched.length <= 1) continue;

      const pos = positions.get(node.id);
      if (!pos) continue;

      const ringWidth = Math.max(2.2, Math.min(3.4, pos.r * 0.34));
      const gap = Math.max(1.6, pos.r * 0.24);

      let baseAlpha = 1;
      if (!isLegendFiltered && hoveredNodeId) {
        baseAlpha = nativeFocusedIds.has(node.id) ? 1 : 0.22;
      }

      ctx.save();
      ctx.globalAlpha = baseAlpha;
      ctx.lineWidth = ringWidth;

      for (let i = 1; i < matched.length; i++) {
        const group = matched[i];
        const ringIndex = i - 1;
        const ringRadius =
          pos.r + gap + ringWidth / 2 + ringIndex * (ringWidth + gap);

        ctx.beginPath();
        ctx.strokeStyle = group.hex;
        ctx.arc(pos.x, pos.y, ringRadius, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    }

    if (!isLegendFiltered) {
      if (hoveredNodeId) {
        const node = renderer.nodes.find((n) => n.id === hoveredNodeId);
        const pos = node ? positions.get(node.id) : null;
        if (node && pos) {
          const matched = state.nodeMatches.get(node.id) || [];
          const hex = matched.length > 0 ? matched[0].hex : "#cccccc";

          ctx.save();
          ctx.shadowColor = hex;
          ctx.shadowBlur = Math.max(10, pos.r * 2);
          ctx.fillStyle = lightenHex(hex, 0.16);
          ctx.beginPath();
          ctx.arc(pos.x, pos.y, pos.r * 1.05, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
      }
      return;
    }

    // PASS 2: Theme-matched dimming veil over unrelated nodes, links, and rings
    const [bgR, bgG, bgB] = getOpaqueBgRgb(container);
    ctx.save();
    ctx.fillStyle = `rgba(${bgR}, ${bgG}, ${bgB}, 0.72)`;
    ctx.fillRect(0, 0, width, height);
    ctx.restore();

    // PASS 3: Redraw only the active glowing center balls and/or active rings
    const bodyStyle = getComputedStyle(document.body);
    const textColor = bodyStyle.getPropertyValue("--text-normal").trim() || "#dcddde";
    const fontFamily = bodyStyle.fontFamily || "sans-serif";

    for (const node of renderer.nodes) {
      const matched = state.nodeMatches.get(node.id) || [];
      if (matched.length === 0) continue;

      const hasAnyActive = matched.some((g) => activeFilterQueries.has(g.query));
      if (!hasAnyActive) continue;

      const pos = positions.get(node.id);
      if (!pos) continue;

      const ringWidth = Math.max(2.2, Math.min(3.4, pos.r * 0.34));
      const gap = Math.max(1.6, pos.r * 0.24);
      const outerR =
        matched.length > 1
          ? pos.r + gap + ringWidth + (matched.length - 2) * (ringWidth + gap)
          : pos.r;

      const centerGroup = matched[0];
      if (activeFilterQueries.has(centerGroup.query)) {
        ctx.save();
        ctx.shadowColor = centerGroup.hex;
        ctx.shadowBlur = Math.max(11, pos.r * 2.2);
        ctx.fillStyle = lightenHex(centerGroup.hex, 0.18);
        ctx.beginPath();
        ctx.arc(pos.x, pos.y, pos.r * 1.06, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      for (let i = 1; i < matched.length; i++) {
        const group = matched[i];
        if (!activeFilterQueries.has(group.query)) continue;

        const ringIndex = i - 1;
        const ringRadius =
          pos.r + gap + ringWidth / 2 + ringIndex * (ringWidth + gap);

        ctx.save();
        ctx.shadowColor = group.hex;
        ctx.shadowBlur = Math.max(10, pos.r * 2.0);
        ctx.lineWidth = ringWidth * 1.12;
        ctx.strokeStyle = lightenHex(group.hex, 0.18);
        ctx.beginPath();
        ctx.arc(pos.x, pos.y, ringRadius, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      drawHighlightedLabel(ctx, node, pos, outerR, textColor, fontFamily);
    }
  }

  renderLegend(state) {
    const { legendEl, groups, activeQueries } = state;
    legendEl.empty();
    state.rowEls.clear();

    if (groups.length === 0) {
      legendEl.style.display = "none";
      return;
    }
    legendEl.style.display = "block";

    const list = legendEl.createDiv({ cls: "cgl-list" });

    groups.forEach((group) => {
      const displayName = this.data.labels[group.query] || group.query;
      const isActive = activeQueries.has(group.query);

      const row = list.createDiv({
        cls: "cgl-row" + (isActive ? " is-active" : ""),
        attr: {
          title: `Click to lock highlight • Hover to preview • Right-click to rename\n${group.query}`,
        },
      });
      state.rowEls.set(group.query, row);

      const dot = row.createSpan({ cls: "cgl-dot" });
      dot.style.backgroundColor = group.hex;

      const label = row.createSpan({ cls: "cgl-label", text: displayName });

      const editBtn = row.createSpan({
        cls: "cgl-edit",
        text: "✎",
        attr: { title: "Rename" },
      });

      const startRename = () => {
        const input = document.createElement("input");
        input.type = "text";
        input.className = "cgl-input";
        input.value = displayName;

        const commit = async () => {
          const val = input.value.trim();
          if (val && val !== group.query) {
            this.data.labels[group.query] = val;
          } else {
            delete this.data.labels[group.query];
          }
          await this.saveData(this.data);
          this.renderLegend(state);
        };

        input.addEventListener("keydown", (ev) => {
          if (ev.key === "Enter") commit();
          if (ev.key === "Escape") this.renderLegend(state);
        });
        input.addEventListener("blur", commit);
        input.addEventListener("click", (ev) => ev.stopPropagation());

        row.replaceChild(input, label);
        editBtn.style.display = "none";
        input.focus();
        input.select();
      };

      row.addEventListener("mouseenter", () => {
        state.hoveredQuery = group.query;
      });
      row.addEventListener("mouseleave", () => {
        if (state.hoveredQuery === group.query) {
          state.hoveredQuery = null;
        }
      });

      row.addEventListener("click", () => {
        if (activeQueries.has(group.query)) {
          activeQueries.delete(group.query);
        } else {
          activeQueries.add(group.query);
        }
        this.renderLegend(state);
      });

      row.addEventListener("contextmenu", (e) => {
        e.preventDefault();
        startRename();
      });
      editBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        startRename();
      });
    });

    this.syncLegendHoverHighlights(state);
  }
};
