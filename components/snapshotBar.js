/**
 * Personal Snapshot Bar Component
 * Zero hardcoded presets. Strictly renders user-created local snapshots from
 * localStorage (`tuner_local_snapshots`), with save popover, recall, delete,
 * and local JSON export/import.
 */

import { dialsEqual } from "../core/constants.js";

function formatDialsPreview(dials) {
  return `Vibe ${dials.genreVibe} · Texture ${dials.texture} · ${dials.bpm} BPM · Energy ${dials.energy} · Obscurity ${dials.obscurity}`;
}

export function createSnapshotBar(callbacks) {
  const toggleBtn = document.getElementById("save-dial-toggle-btn");
  const popover = document.getElementById("save-dial-popover");
  const nameInput = document.getElementById("snapshot-name-input");
  const contextSelect = document.getElementById("snapshot-context-select");
  const cancelBtn = document.getElementById("cancel-save-dial-btn");
  const previewEl = document.getElementById("save-popover-dials-preview");
  const chipsContainer = document.getElementById("snapshot-chips");
  const countLabel = document.getElementById("snapshot-count-label");
  const exportBtn = document.getElementById("export-snapshots-btn");
  const importInput = document.getElementById("import-snapshots-input");

  let currentDialsRef = null;

  function setPopoverOpen(open) {
    popover.hidden = !open;
    toggleBtn.setAttribute("aria-expanded", String(open));
    if (open) {
      if (currentDialsRef) {
        previewEl.textContent = formatDialsPreview(currentDialsRef);
      }
      nameInput.focus();
    } else {
      nameInput.value = "";
      contextSelect.value = "Anytime";
    }
  }

  toggleBtn.addEventListener("click", () => {
    setPopoverOpen(popover.hidden);
  });

  cancelBtn.addEventListener("click", () => {
    setPopoverOpen(false);
  });

  popover.addEventListener("submit", (e) => {
    e.preventDefault();
    const name = nameInput.value.trim();
    if (!name) return;
    callbacks.onSave({
      name,
      timeContext: contextSelect.value,
    });
    setPopoverOpen(false);
  });

  exportBtn.addEventListener("click", () => {
    callbacks.onExport();
  });

  importInput.addEventListener("change", async () => {
    const file = importInput.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      callbacks.onImport(text);
    } finally {
      importInput.value = "";
    }
  });

  function render(snapshots, activeDials) {
    currentDialsRef = activeDials;
    if (!popover.hidden && activeDials) {
      previewEl.textContent = formatDialsPreview(activeDials);
    }

    countLabel.textContent =
      snapshots.length === 0
        ? "No saved moments · 100% local storage"
        : `${snapshots.length} saved locally · zero cloud sync`;

    chipsContainer.innerHTML = "";
    if (snapshots.length === 0) {
      const empty = document.createElement("p");
      empty.className = "snapshot-empty";
      empty.textContent =
        "No preset moods here by design. Turn the dials to something you like and click “+ Save My Dial”.";
      chipsContainer.appendChild(empty);
      return;
    }

    for (const snap of snapshots) {
      const chip = document.createElement("div");
      const isActive = dialsEqual(snap.dials, activeDials);
      chip.className = `snapshot-chip${isActive ? " is-active" : ""}`;
      chip.dataset.snapshotId = snap.id;

      const recallBtn = document.createElement("button");
      recallBtn.type = "button";
      recallBtn.className = "snapshot-chip-btn";
      recallBtn.title = `Recall ${snap.name} (${formatDialsPreview(snap.dials)})`;

      const nameSpan = document.createElement("span");
      nameSpan.textContent = snap.name;
      recallBtn.appendChild(nameSpan);

      if (snap.timeContext && snap.timeContext !== "Anytime") {
        const ctxSpan = document.createElement("span");
        ctxSpan.className = "snapshot-chip-ctx";
        ctxSpan.textContent = snap.timeContext;
        recallBtn.appendChild(ctxSpan);
      }

      const bpmSpan = document.createElement("span");
      bpmSpan.className = "snapshot-chip-bpm";
      bpmSpan.textContent = `${snap.dials.bpm} BPM`;
      recallBtn.appendChild(bpmSpan);

      recallBtn.addEventListener("click", () => callbacks.onRecall(snap));

      const delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "snapshot-chip-del";
      delBtn.setAttribute("aria-label", `Delete snapshot ${snap.name}`);
      delBtn.title = "Delete snapshot";
      delBtn.textContent = "×";
      delBtn.addEventListener("click", () => callbacks.onDelete(snap));

      chip.append(recallBtn, delBtn);
      chipsContainer.appendChild(chip);
    }
  }

  return { render };
}
