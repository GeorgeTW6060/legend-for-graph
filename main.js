const { Plugin, PluginSettingTab, Setting, getAllTags, setIcon } = require("obsidian");

const DEFAULT_SETTINGS = {
  position: "bottom-left",
  showRings: true,
  ringGap: 0.14,
  dimStrength: 0.72,
  glowIntensity: 1.6,
  hoverPreview: true,
  showEditIcon: true,
};

function rgbIntToHex(rgb) {
  if (typeof rgb !== "number") return "#888888";
  return "#" + (rgb & 0xffffff).toString(16).padStart(6, "0");
}

function lightenHex(hex, amount) {
  if (amount <= 0) return hex;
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

function getConcentricLayout(r, count, gapRatio) {
  const effectiveGap = r < 2.5 ? 0 : gapRatio;
  const band = r / (count + (count - 1) * effectiveGap);
  const gap = band * effectiveGap;
  const rings = [];

  for (let i = 1; i < count; i++) {
    const inner = i * (band + gap);
    rings.push({
      radius: inner + band / 2,
      width: band,
    });
  }

  return { centerR: band, rings };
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
    r: Math.max(0.5, baseR * scale),
  };
}

function drawHighlightedLabel(ctx, node, pos, textColor, fontFamily, bgSolid) {
  const label =
    node.text?.text ||
    (typeof node.getDisplayText === "function"
      ? node.getDisplayText()
      : node.id.split("/").pop().replace(/\.md$/i, ""));
  if (!label) return;

  ctx.save();
  ctx.textAlign = "center";
  ctx.lineJoin = "round";
  ctx.miterLimit = 2;

  const drawText = (x, y) => {
    if (bgSolid) {
      ctx.strokeStyle = bgSolid;
      ctx.lineWidth = 3;
      ctx.strokeText(label, x, y);
    }
    ctx.fillStyle = textColor;
    ctx.fillText(label, x, y);
  };

  if (node.text && node.text.visible && typeof node.text.getBounds === "function") {
    try {
      const b = node.text.getBounds();
      if (b && b.width > 0 && b.height > 4 && b.height < 60) {
        const styleSize = parseFloat(node.text.style?.fontSize);
        const scaleA =
          typeof node.text.worldTransform?.a === "number" &&
          node.text.worldTransform.a > 0
            ? node.text.worldTransform.a
            : 1;
        const fontSize =
          Number.isFinite(styleSize) && styleSize > 0
            ? Math.max(10, Math.min(24, styleSize * scaleA))
            : Math.max(10, Math.min(20, Math.round(b.height * 0.82)));
        ctx.font = `${fontSize}px ${fontFamily}`;
        ctx.textBaseline = "middle";
        drawText(b.x + b.width / 2, b.y + b.height / 2);
        ctx.restore();
        return;
      }
    } catch {
      // Fallback below
    }
  }

  ctx.font = `12px ${fontFamily}`;
  ctx.textBaseline = "top";
  drawText(pos.x, pos.y + pos.r + 6);
  ctx.restore();
}

class LegendForGraphSettingTab extends PluginSettingTab {
  constructor(app, plugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  display() {
    const { containerEl } = this;
    containerEl.empty();

    const s = this.plugin.data.settings;

    new Setting(containerEl).setName("Appearance").setHeading();

    new Setting(containerEl)
      .setName("Legend position")
      .setDesc("Choose which corner of Graph View displays the legend.")
      .addDropdown((dropdown) =>
        dropdown
          .addOption("bottom-left", "Bottom left")
          .addOption("bottom-right", "Bottom right")
          .addOption("top-left", "Top left")
          .addOption("top-right", "Top right")
          .setValue(s.position)
          .onChange(async (value) => {
            s.position = value;
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName("Concentric rings for multi-group nodes")
      .setDesc("Draw nested rings inside nodes that match more than one color group.")
      .addToggle((toggle) =>
        toggle.setValue(s.showRings).onChange(async (value) => {
          s.showRings = value;
          await this.plugin.saveSettings();
        })
      );

    new Setting(containerEl)
      .setName("Ring gap")
      .setDesc("Spacing between concentric rings (set to 0 for touching rings).")
      .addSlider((slider) =>
        slider
          .setLimits(0, 0.35, 0.01)
          .setValue(s.ringGap)
          .setDynamicTooltip()
          .onChange(async (value) => {
            s.ringGap = value;
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName("Dim strength")
      .setDesc("How strongly unrelated nodes fade when filtering from the legend.")
      .addSlider((slider) =>
        slider
          .setLimits(0.3, 0.9, 0.02)
          .setValue(s.dimStrength)
          .setDynamicTooltip()
          .onChange(async (value) => {
            s.dimStrength = value;
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName("Glow intensity")
      .setDesc("Highlight glow strength on active nodes and rings (set to 0 for no glow).")
      .addSlider((slider) =>
        slider
          .setLimits(0, 2.5, 0.1)
          .setValue(s.glowIntensity)
          .setDynamicTooltip()
          .onChange(async (value) => {
            s.glowIntensity = value;
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl).setName("Behavior").setHeading();

    new Setting(containerEl)
      .setName("Hover preview")
      .setDesc("Temporarily highlight matching nodes when hovering over a legend item.")
      .addToggle((toggle) =>
        toggle.setValue(s.hoverPreview).onChange(async (value) => {
          s.hoverPreview = value;
          await this.plugin.saveSettings();
        })
      );

    new Setting(containerEl)
      .setName("Show rename icon on hover")
      .setDesc("Display a pencil button when hovering a legend row. Right-click also renames.")
      .addToggle((toggle) =>
        toggle.setValue(s.showEditIcon).onChange(async (value) => {
          s.showEditIcon = value;
          await this.plugin.saveSettings();
        })
      );

    new Setting(containerEl)
      .setName("Reset custom labels")
      .setDesc("Clear all renamed legend labels and restore the original graph queries.")
      .addButton((button) =>
        button
          .setButtonText("Reset labels")
          .setWarning()
          .onClick(async () => {
            this.plugin.data.labels = {};
            await this.plugin.saveSettings();
          })
      );
  }
}

module.exports = class LegendForGraphPlugin extends Plugin {
  async onload() {
    const loaded = (await this.loadData()) || {};
    this.data = {
      labels: loaded.labels || {},
      settings: Object.assign({}, DEFAULT_SETTINGS, loaded.settings || {}),
    };
    this.viewStates = new Map();

    this.addSettingTab(new LegendForGraphSettingTab(this.app, this));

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

  async saveSettings() {
    await this.saveData(this.data);
    for (const [, state] of this.viewStates) {
      if (!this.data.settings.hoverPreview) {
        state.hoveredQuery = null;
      }
      this.renderLegend(state);
    }
  }

  cleanupViewState(state) {
    if (state.rafId) cancelAnimationFrame(state.rafId);
    if (state.observer) state.observer.disconnect();
    if (state.layoutObserver) state.layoutObserver.disconnect();
    if (state.resizeObserver) state.resizeObserver.disconnect();
    if (state.overlay) state.overlay.remove();
    if (state.legendEl) state.legendEl.remove();
    if (state.container) state.container.classList.remove("cgl-view-content");
  }

  updateLegendPosition(state) {
    const { container, legendEl } = state;
    const pos = this.data.settings.position;

    if (pos !== "top-right" && pos !== "bottom-right") {
      legendEl.style.right = "";
      legendEl.style.maxWidth = "";
      return;
    }

    const cRect = container.getBoundingClientRect();
    if (cRect.width <= 0) return;

    const controls = state.view.containerEl.querySelector(".graph-controls");
    let rightPx = pos === "top-right" ? 52 : 16;

    if (controls) {
      const gRect = controls.getBoundingClientRect();
      const isCollapsed =
        controls.classList.contains("is-close") ||
        (gRect.width < 80 && gRect.height < 80);

      if (!isCollapsed && gRect.width > 0) {
        const panelFromRight = Math.max(0, cRect.right - gRect.left);
        const legendRect = legendEl.getBoundingClientRect();
        const legendH = legendRect.height > 0 ? legendRect.height : 40;
        const overlapsVertically =
          pos === "top-right"
            ? gRect.top < cRect.top + 48 + legendH
            : gRect.bottom > cRect.bottom - 16 - legendH;

        if (overlapsVertically) {
          rightPx = Math.round(panelFromRight + 12);
        }
      }
    }

    const availableWidth = Math.floor(cRect.width - rightPx - 16);
    if (availableWidth > 80) {
      legendEl.style.right = `${rightPx}px`;
      legendEl.style.maxWidth = `${Math.min(240, availableWidth)}px`;
    } else {
      legendEl.style.right = pos === "top-right" ? "52px" : "16px";
      legendEl.style.maxWidth = "";
    }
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
        container.classList.add("cgl-view-content");

        const controls = view.containerEl.querySelector(".graph-controls");
        let insertBeforeEl = controls;
        while (insertBeforeEl && insertBeforeEl.parentElement !== container) {
          insertBeforeEl = insertBeforeEl.parentElement;
        }

        const overlay = document.createElement("canvas");
        overlay.className = "cgl-overlay";
        if (insertBeforeEl) {
          container.insertBefore(overlay, insertBeforeEl);
        } else {
          container.appendChild(overlay);
        }

        const legendEl = container.createDiv({
          cls: `cgl-legend cgl-pos-${this.data.settings.position}`,
        });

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
          layoutObserver: null,
          resizeObserver: null,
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

        if (typeof ResizeObserver === "function") {
          const resizeObserver = new ResizeObserver(() => this.updateLegendPosition(state));
          resizeObserver.observe(container);
          if (controls) resizeObserver.observe(controls);
          state.resizeObserver = resizeObserver;
        }

        if (controls) {
          let timer;
          const scheduleRender = () => {
            clearTimeout(timer);
            timer = setTimeout(() => this.updateView(state), 120);
          };
          this.registerDomEvent(controls, "input", scheduleRender);
          this.registerDomEvent(controls, "change", scheduleRender);
          this.registerDomEvent(controls, "click", scheduleRender);
          this.registerDomEvent(controls, "transitionend", () =>
            this.updateLegendPosition(state)
          );

          const observer = new MutationObserver(scheduleRender);
          observer.observe(controls, { childList: true, subtree: true });
          state.observer = observer;

          const layoutObserver = new MutationObserver(() =>
            this.updateLegendPosition(state)
          );
          layoutObserver.observe(controls, {
            attributes: true,
            attributeFilter: ["class", "style"],
          });
          state.layoutObserver = layoutObserver;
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
    const settings = this.data.settings;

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
        const hitR = Math.max(pos.r + 4, 8);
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

    const previewQuery = settings.hoverPreview ? state.hoveredQuery : null;
    let activeFilterQueries = null;
    if (state.activeQueries.size > 0 || previewQuery) {
      activeFilterQueries = new Set(state.activeQueries);
      if (previewQuery) {
        activeFilterQueries.add(previewQuery);
      }
    }

    const isLegendFiltered = Boolean(activeFilterQueries);
    const [bgR, bgG, bgB] = getOpaqueBgRgb(container);
    const bgSolid = `rgb(${bgR}, ${bgG}, ${bgB})`;

    const glowScale = settings.glowIntensity;
    const brightenAmount = glowScale > 0 ? Math.min(0.24, 0.08 + glowScale * 0.06) : 0;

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

    // PASS 1: Draw multi-group nodes as concentric rings strictly inside pos.r
    if (settings.showRings) {
      for (const node of renderer.nodes) {
        const matched = state.nodeMatches.get(node.id) || [];
        if (matched.length <= 1) continue;

        const pos = positions.get(node.id);
        if (!pos || pos.r <= 0) continue;

        const layout = getConcentricLayout(pos.r, matched.length, settings.ringGap);
        let baseAlpha = 1;
        if (!isLegendFiltered && hoveredNodeId) {
          baseAlpha = nativeFocusedIds.has(node.id) ? 1 : 0.22;
        }

        ctx.save();
        ctx.fillStyle = bgSolid;
        ctx.beginPath();
        ctx.arc(pos.x, pos.y, pos.r + 0.5, 0, Math.PI * 2);
        ctx.fill();

        ctx.globalAlpha = baseAlpha;

        ctx.fillStyle = matched[0].hex;
        ctx.beginPath();
        ctx.arc(pos.x, pos.y, layout.centerR, 0, Math.PI * 2);
        ctx.fill();

        for (let i = 1; i < matched.length; i++) {
          const ring = layout.rings[i - 1];
          ctx.beginPath();
          ctx.lineWidth = ring.width;
          ctx.strokeStyle = matched[i].hex;
          ctx.arc(pos.x, pos.y, ring.radius, 0, Math.PI * 2);
          ctx.stroke();
        }
        ctx.restore();
      }
    }

    // Native hover glow when no legend filter is active
    if (!isLegendFiltered) {
      if (hoveredNodeId && glowScale > 0) {
        const node = renderer.nodes.find((n) => n.id === hoveredNodeId);
        const pos = node ? positions.get(node.id) : null;
        if (node && pos && pos.r > 0) {
          const matched = state.nodeMatches.get(node.id) || [];
          const glowBlur = Math.min(16, pos.r * glowScale);

          if (settings.showRings && matched.length > 1) {
            const layout = getConcentricLayout(pos.r, matched.length, settings.ringGap);
            ctx.save();
            ctx.shadowColor = matched[0].hex;
            ctx.shadowBlur = glowBlur;
            ctx.fillStyle = lightenHex(matched[0].hex, brightenAmount);
            ctx.beginPath();
            ctx.arc(pos.x, pos.y, layout.centerR, 0, Math.PI * 2);
            ctx.fill();

            for (let i = 1; i < matched.length; i++) {
              const ring = layout.rings[i - 1];
              ctx.shadowColor = matched[i].hex;
              ctx.shadowBlur = glowBlur;
              ctx.lineWidth = ring.width;
              ctx.strokeStyle = lightenHex(matched[i].hex, brightenAmount);
              ctx.beginPath();
              ctx.arc(pos.x, pos.y, ring.radius, 0, Math.PI * 2);
              ctx.stroke();
            }
            ctx.restore();
          } else {
            const hex = matched.length > 0 ? matched[0].hex : "#cccccc";
            ctx.save();
            ctx.shadowColor = hex;
            ctx.shadowBlur = glowBlur;
            ctx.fillStyle = lightenHex(hex, brightenAmount);
            ctx.beginPath();
            ctx.arc(pos.x, pos.y, pos.r * 1.04, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
          }
        }
      }
      return;
    }

    // PASS 2: Theme-matched dimming veil
    ctx.save();
    ctx.fillStyle = `rgba(${bgR}, ${bgG}, ${bgB}, ${settings.dimStrength})`;
    ctx.fillRect(0, 0, width, height);
    ctx.restore();

    // PASS 3: Redraw only active glowing center dots and/or active rings
    const bodyStyle = getComputedStyle(document.body);
    const textColor = bodyStyle.getPropertyValue("--text-normal").trim() || "#dcddde";
    const fontFamily = bodyStyle.fontFamily || "sans-serif";

    for (const node of renderer.nodes) {
      const matched = state.nodeMatches.get(node.id) || [];
      if (matched.length === 0) continue;

      const hasAnyActive = matched.some((g) => activeFilterQueries.has(g.query));
      if (!hasAnyActive) continue;

      const pos = positions.get(node.id);
      if (!pos || pos.r <= 0) continue;

      const glowBlur = glowScale > 0 ? Math.min(18, pos.r * glowScale * 1.1) : 0;

      if (!settings.showRings || matched.length === 1) {
        const group = matched[0];
        ctx.save();
        if (glowBlur > 0) {
          ctx.shadowColor = group.hex;
          ctx.shadowBlur = glowBlur;
        }
        ctx.fillStyle = lightenHex(group.hex, brightenAmount);
        ctx.beginPath();
        ctx.arc(pos.x, pos.y, pos.r * (glowScale > 0 ? 1.04 : 1), 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      } else {
        const layout = getConcentricLayout(pos.r, matched.length, settings.ringGap);

        if (activeFilterQueries.has(matched[0].query)) {
          ctx.save();
          if (glowBlur > 0) {
            ctx.shadowColor = matched[0].hex;
            ctx.shadowBlur = glowBlur;
          }
          ctx.fillStyle = lightenHex(matched[0].hex, brightenAmount);
          ctx.beginPath();
          ctx.arc(pos.x, pos.y, layout.centerR, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }

        for (let i = 1; i < matched.length; i++) {
          const group = matched[i];
          if (!activeFilterQueries.has(group.query)) continue;

          const ring = layout.rings[i - 1];
          ctx.save();
          if (glowBlur > 0) {
            ctx.shadowColor = group.hex;
            ctx.shadowBlur = glowBlur;
          }
          ctx.lineWidth = ring.width * (glowScale > 0 ? 1.06 : 1);
          ctx.strokeStyle = lightenHex(group.hex, brightenAmount);
          ctx.beginPath();
          ctx.arc(pos.x, pos.y, ring.radius, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
        }
      }

      drawHighlightedLabel(ctx, node, pos, textColor, fontFamily, bgSolid);
    }
  }

  renderLegend(state) {
    const { legendEl, groups, activeQueries } = state;
    const settings = this.data.settings;

    legendEl.className = `cgl-legend cgl-pos-${settings.position}`;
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

      let editBtn = null;
      if (settings.showEditIcon) {
        editBtn = row.createSpan({
          cls: "cgl-edit",
          attr: { "aria-label": "Rename" },
        });
        setIcon(editBtn, "pencil");
      }

      const startRename = () => {
        const input = document.createElement("input");
        input.type = "text";
        input.className = "cgl-input";
        input.value = displayName;

        let finished = false;
        const commit = async () => {
          if (finished) return;
          finished = true;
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
          if (ev.key === "Escape") {
            finished = true;
            this.renderLegend(state);
          }
        });
        input.addEventListener("blur", commit);
        input.addEventListener("click", (ev) => ev.stopPropagation());

        row.replaceChild(input, label);
        if (editBtn) editBtn.style.display = "none";
        input.focus();
        input.select();
      };

      row.addEventListener("mouseenter", () => {
        if (this.data.settings.hoverPreview) {
          state.hoveredQuery = group.query;
        }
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

      if (editBtn) {
        editBtn.addEventListener("click", (e) => {
          e.stopPropagation();
          startRename();
        });
      }
    });

    this.syncLegendHoverHighlights(state);
    this.updateLegendPosition(state);
  }
};