/**
 * Tactile SVG Rotary Dial Component
 * Supports mouse drag, touch drag (Pointer Events), direct arc click, −/+ step buttons,
 * keyboard accessibility, and smooth animated recall sweeps.
 */

const SVG_NS = "http://www.w3.org/2000/svg";
const CX = 61;
const CY = 59;
const ARC_RADIUS = 45;
const START_ANGLE = -135; // degrees, 0° = 12 o'clock
const SWEEP_ANGLE = 270;

function polarToCartesian(cx, cy, r, angleDeg) {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  return {
    x: cx + r * Math.cos(rad),
    y: cy + r * Math.sin(rad),
  };
}

function describeArc(cx, cy, r, startDeg, endDeg) {
  const clampedEnd = Math.max(startDeg + 0.01, endDeg);
  const start = polarToCartesian(cx, cy, r, clampedEnd);
  const end = polarToCartesian(cx, cy, r, startDeg);
  const largeArc = clampedEnd - startDeg > 180 ? 1 : 0;
  return `M ${start.x.toFixed(2)} ${start.y.toFixed(2)} A ${r} ${r} 0 ${largeArc} 0 ${end.x.toFixed(2)} ${end.y.toFixed(2)}`;
}

function createSvgEl(tag, attrs = {}) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    el.setAttribute(k, String(v));
  }
  return el;
}

function getAnchorStateLabel(cfg, value) {
  const ratio = (value - cfg.min) / (cfg.max - cfg.min);
  if (ratio <= 0.28) return cfg.leftAnchor;
  if (ratio >= 0.72) return cfg.rightAnchor;
  return cfg.midAnchor;
}

function injectSharedDefs(container) {
  if (container.querySelector("#tuner-dial-defs")) return;
  const defsSvg = createSvgEl("svg", {
    id: "tuner-dial-defs",
    width: 0,
    height: 0,
    "aria-hidden": "true",
    style: "position:absolute;pointer-events:none;",
  });
  const defs = createSvgEl("defs");

  const rimGrad = createSvgEl("radialGradient", { id: "knobRimGrad", cx: "32%", cy: "26%", r: "78%" });
  rimGrad.appendChild(createSvgEl("stop", { offset: "0%", "stop-color": "#45433d" }));
  rimGrad.appendChild(createSvgEl("stop", { offset: "58%", "stop-color": "#262522" }));
  rimGrad.appendChild(createSvgEl("stop", { offset: "100%", "stop-color": "#161614" }));

  const faceGrad = createSvgEl("radialGradient", { id: "knobFaceGrad", cx: "38%", cy: "30%", r: "75%" });
  faceGrad.appendChild(createSvgEl("stop", { offset: "0%", "stop-color": "#2d2c28" }));
  faceGrad.appendChild(createSvgEl("stop", { offset: "100%", "stop-color": "#181816" }));

  defs.appendChild(rimGrad);
  defs.appendChild(faceGrad);
  defsSvg.appendChild(defs);
  container.appendChild(defsSvg);
}

export function mountRotaryDials(container, dialConfigs, initialValues, onChange) {
  injectSharedDefs(container);
  const controllers = {};

  for (const cfg of dialConfigs) {
    let currentValue = initialValues[cfg.id];
    let animFrame = null;

    const bay = document.createElement("div");
    bay.className = "dial-bay";
    bay.dataset.dialId = cfg.id;

    const topRow = document.createElement("div");
    topRow.className = "dial-top-row";
    topRow.innerHTML = `
      <span class="dial-code">${cfg.code}</span>
      <span class="dial-weight" title="Scoring formula weight">${Math.round(cfg.weight * 100)}% WT</span>
    `;

    const label = document.createElement("div");
    label.className = "dial-label";
    label.id = `dial-label-${cfg.id}`;
    label.textContent = cfg.label;

    const svgWrap = document.createElement("div");
    svgWrap.className = "dial-svg-wrap";
    svgWrap.id = `dial-${cfg.id}`;
    svgWrap.tabIndex = 0;
    svgWrap.setAttribute("role", "slider");
    svgWrap.setAttribute("aria-labelledby", label.id);
    svgWrap.setAttribute("aria-valuemin", String(cfg.min));
    svgWrap.setAttribute("aria-valuemax", String(cfg.max));
    svgWrap.setAttribute("aria-valuenow", String(currentValue));
    svgWrap.title = `Drag vertically or use arrow keys to adjust ${cfg.label} (hold Shift for fine control)`;

    const svg = createSvgEl("svg", {
      class: "dial-svg",
      viewBox: "0 0 122 112",
      "aria-hidden": "true",
    });

    // Etched tick marks around the perimeter
    const tickCount = 12;
    for (let i = 0; i <= tickCount; i += 1) {
      const ratio = i / tickCount;
      const angle = START_ANGLE + ratio * SWEEP_ANGLE;
      const isMajor = i === 0 || i === 6 || i === 12;
      const inner = polarToCartesian(CX, CY, isMajor ? 51 : 52.5, angle);
      const outer = polarToCartesian(CX, CY, isMajor ? 57 : 55.5, angle);
      svg.appendChild(
        createSvgEl("line", {
          x1: inner.x.toFixed(2),
          y1: inner.y.toFixed(2),
          x2: outer.x.toFixed(2),
          y2: outer.y.toFixed(2),
          class: `dial-tick${isMajor ? " is-major" : ""}`,
        })
      );
    }

    // Background arc + active tungsten amber arc
    svg.appendChild(
      createSvgEl("path", {
        class: "dial-track-bg",
        d: describeArc(CX, CY, ARC_RADIUS, START_ANGLE, START_ANGLE + SWEEP_ANGLE),
      })
    );

    const activeArc = createSvgEl("path", {
      class: "dial-track-active",
      d: describeArc(CX, CY, ARC_RADIUS, START_ANGLE, START_ANGLE + 1),
    });
    svg.appendChild(activeArc);

    // Knob shadow & machined cap
    svg.appendChild(createSvgEl("circle", { cx: CX, cy: CY + 4, r: 32, class: "dial-knob-shadow" }));
    svg.appendChild(createSvgEl("circle", { cx: CX, cy: CY, r: 31, class: "dial-knob-outer" }));
    svg.appendChild(createSvgEl("circle", { cx: CX, cy: CY, r: 25, class: "dial-knob-face" }));

    // Rotating pointer group
    const pointerGroup = createSvgEl("g", { class: "dial-pointer-group" });
    pointerGroup.appendChild(
      createSvgEl("line", {
        x1: CX,
        y1: CY - 10,
        x2: CX,
        y2: CY - 24,
        class: "dial-pointer",
      })
    );
    pointerGroup.appendChild(
      createSvgEl("circle", {
        cx: CX,
        cy: CY - 28.5,
        r: 1.9,
        class: "dial-pointer-dot",
      })
    );
    svg.appendChild(pointerGroup);
    svgWrap.appendChild(svg);

    // Step buttons + tabular readout
    const readoutRow = document.createElement("div");
    readoutRow.className = "dial-readout-row";

    const decBtn = document.createElement("button");
    decBtn.type = "button";
    decBtn.className = "dial-step-btn";
    decBtn.id = `dial-${cfg.id}-dec`;
    decBtn.setAttribute("aria-label", `Decrease ${cfg.label}`);
    decBtn.textContent = "−";

    const valueEl = document.createElement("span");
    valueEl.className = "dial-value";
    valueEl.id = `dial-${cfg.id}-value`;

    const incBtn = document.createElement("button");
    incBtn.type = "button";
    incBtn.className = "dial-step-btn";
    incBtn.id = `dial-${cfg.id}-inc`;
    incBtn.setAttribute("aria-label", `Increase ${cfg.label}`);
    incBtn.textContent = "+";

    readoutRow.append(decBtn, valueEl, incBtn);

    const stateEl = document.createElement("div");
    stateEl.className = "dial-anchor-state";

    const anchors = document.createElement("div");
    anchors.className = "dial-anchors";
    anchors.innerHTML = `<span>${cfg.leftAnchor}</span><span>${cfg.rightAnchor}</span>`;

    bay.append(topRow, label, svgWrap, readoutRow, stateEl, anchors);
    container.appendChild(bay);

    function clampValue(val) {
      return Math.max(cfg.min, Math.min(cfg.max, Math.round(val)));
    }

    function renderValue(val) {
      const ratio = (val - cfg.min) / (cfg.max - cfg.min);
      const angle = START_ANGLE + ratio * SWEEP_ANGLE;
      activeArc.setAttribute("d", describeArc(CX, CY, ARC_RADIUS, START_ANGLE, angle));
      pointerGroup.setAttribute("transform", `rotate(${angle.toFixed(2)} ${CX} ${CY})`);
      valueEl.innerHTML = cfg.unit
        ? `${val}<span class="dial-unit">${cfg.unit}</span>`
        : `${val}`;
      stateEl.textContent = getAnchorStateLabel(cfg, val);
      svgWrap.setAttribute("aria-valuenow", String(val));
      svgWrap.setAttribute("aria-valuetext", cfg.unit ? `${val} ${cfg.unit}` : `${val} (${stateEl.textContent})`);
    }

    function setValue(next, emit = true) {
      if (animFrame) {
        cancelAnimationFrame(animFrame);
        animFrame = null;
      }
      const clamped = clampValue(next);
      if (clamped === currentValue) return;
      currentValue = clamped;
      renderValue(currentValue);
      if (emit) onChange(cfg.id, currentValue);
    }

    function setValueAnimated(target) {
      if (animFrame) cancelAnimationFrame(animFrame);
      const goal = clampValue(target);
      const start = currentValue;
      if (goal === start) {
        renderValue(goal);
        return;
      }
      const duration = 260;
      const startTime = performance.now();

      function tick(now) {
        const t = Math.min(1, (now - startTime) / duration);
        // Smooth cubic ease-out
        const eased = 1 - Math.pow(1 - t, 3);
        const interpolated = start + (goal - start) * eased;
        currentValue = Math.round(interpolated);
        renderValue(currentValue);
        if (t < 1) {
          animFrame = requestAnimationFrame(tick);
        } else {
          currentValue = goal;
          renderValue(goal);
          animFrame = null;
        }
      }
      animFrame = requestAnimationFrame(tick);
    }

    // Pointer Events: unified mouse + touch vertical drag
    let isDragging = false;
    let startY = 0;
    let startVal = 0;

    svgWrap.addEventListener("pointerdown", (e) => {
      if (e.button !== 0 && e.pointerType === "mouse") return;
      e.preventDefault();
      svgWrap.focus();
      isDragging = true;
      startY = e.clientY;
      startVal = currentValue;
      bay.classList.add("is-dragging");
      svgWrap.setPointerCapture(e.pointerId);
    });

    svgWrap.addEventListener("pointermove", (e) => {
      if (!isDragging) return;
      const dy = startY - e.clientY; // drag up = increase
      const sensitivity = e.shiftKey ? 340 : 150;
      const range = cfg.max - cfg.min;
      const next = startVal + (dy / sensitivity) * range;
      setValue(next, true);
    });

    const endDrag = (e) => {
      if (!isDragging) return;
      isDragging = false;
      bay.classList.remove("is-dragging");
      if (e.pointerId !== undefined && svgWrap.hasPointerCapture(e.pointerId)) {
        svgWrap.releasePointerCapture(e.pointerId);
      }
    };

    svgWrap.addEventListener("pointerup", endDrag);
    svgWrap.addEventListener("pointercancel", endDrag);

    // Double-click knob resets single dial to midpoint
    svgWrap.addEventListener("dblclick", () => {
      const mid = Math.round((cfg.min + cfg.max) / 2);
      setValue(mid, true);
    });

    // Step buttons (− / +)
    decBtn.addEventListener("click", (e) => {
      setValue(currentValue - (e.shiftKey ? cfg.coarseStep : cfg.step), true);
    });
    incBtn.addEventListener("click", (e) => {
      setValue(currentValue + (e.shiftKey ? cfg.coarseStep : cfg.step), true);
    });

    // Keyboard support
    svgWrap.addEventListener("keydown", (e) => {
      const step = e.shiftKey ? cfg.coarseStep : cfg.step;
      switch (e.key) {
        case "ArrowUp":
        case "ArrowRight":
          e.preventDefault();
          setValue(currentValue + step, true);
          break;
        case "ArrowDown":
        case "ArrowLeft":
          e.preventDefault();
          setValue(currentValue - step, true);
          break;
        case "PageUp":
          e.preventDefault();
          setValue(currentValue + cfg.coarseStep * 2, true);
          break;
        case "PageDown":
          e.preventDefault();
          setValue(currentValue - cfg.coarseStep * 2, true);
          break;
        case "Home":
          e.preventDefault();
          setValue(cfg.min, true);
          break;
        case "End":
          e.preventDefault();
          setValue(cfg.max, true);
          break;
        default:
          break;
      }
    });

    renderValue(currentValue);
    controllers[cfg.id] = {
      setValue: (val) => setValue(val, false),
      setValueAnimated,
      getValue: () => currentValue,
    };
  }

  return {
    syncAll(dials, animated = false) {
      for (const cfg of dialConfigs) {
        const ctrl = controllers[cfg.id];
        if (!ctrl) continue;
        if (animated) ctrl.setValueAnimated(dials[cfg.id]);
        else ctrl.setValue(dials[cfg.id]);
      }
    },
  };
}
