import { buildProfileNotice } from "./build-profile-notice.js";

const token = new URLSearchParams(location.search).get("token") ?? "";
const headers = { "content-type": "application/json", "x-gamebase-token": token };

const form = document.querySelector("#builder");
const featuresElement = document.querySelector("#features");
const summaryElement = document.querySelector("#selection-summary");
const reviewButton = document.querySelector("#review-button");
const formError = document.querySelector("#form-error");
const reviewDialog = document.querySelector("#review-dialog");
const reviewContent = document.querySelector("#review-content");
const generateButton = document.querySelector("#generate-button");
const generateError = document.querySelector("#generate-error");
const successDialog = document.querySelector("#success-dialog");
const successPath = document.querySelector("#success-path");
const successError = document.querySelector("#success-error");
const openCreatedButton = document.querySelector("#open-created");
const copyPathButton = document.querySelector("#copy-path");
const browseButton = document.querySelector("#browse-target");
const buildToast = document.querySelector("#build-toast");
const buildToastTitle = document.querySelector("#build-toast-title");
const buildToastMessage = document.querySelector("#build-toast-message");

let catalog;
let selection;
let reviewed;
let requestSequence = 0;
let toastTimer;

async function api(path, options = {}) {
  const response = await fetch(path, { ...options, headers: { ...headers, ...options.headers } });
  const body = await response.json();
  if (!response.ok) throw new Error(body.error ?? "The builder request failed.");
  return body;
}

function selectedFeatures() {
  return [...form.querySelectorAll('input[name="featureId"]:checked')]
    .filter((input) => !input.closest(".feature").classList.contains("is-automatic"))
    .map((input) => input.value);
}

function escapeHtml(value) {
  const element = document.createElement("span");
  element.textContent = String(value);
  return element.innerHTML;
}

function renderCatalog() {
  featuresElement.innerHTML = catalog.groups.map((group) => {
    const features = catalog.features.filter((feature) => feature.group === group.id);
    return `<section class="feature-group">
      <h3>${escapeHtml(group.label)}</h3>
      <p>${escapeHtml(group.description)}</p>
      <div class="feature-list">
        ${features.map((feature) => `<label class="feature" data-feature="${feature.id}">
          <input type="checkbox" name="featureId" value="${feature.id}" ${feature.id === "arcade.foundation" ? "checked" : ""} />
          <span><strong>${escapeHtml(feature.label)}</strong><small>${escapeHtml(feature.summary)}</small><span class="automatic-note" hidden>Added automatically</span></span>
        </label>`).join("")}
      </div>
    </section>`;
  }).join("");
}

function renderSelection() {
  const automatic = new Set(selection.automaticFeatures.map((feature) => feature.id));
  const direct = new Set(selection.requestedFeatures.map((feature) => feature.id));
  for (const card of featuresElement.querySelectorAll(".feature")) {
    const id = card.dataset.feature;
    const input = card.querySelector("input");
    card.classList.toggle("is-automatic", automatic.has(id));
    card.querySelector(".automatic-note").hidden = !automatic.has(id);
    input.disabled = automatic.has(id);
    input.checked = direct.has(id) || automatic.has(id);
  }

  const requested = selection.requestedFeatures.length > 0
    ? selection.requestedFeatures.map((feature) => `<li>${escapeHtml(feature.label)}</li>`).join("")
    : "<li>No optional capabilities yet.</li>";
  const added = selection.automaticFeatures.length > 0
    ? selection.automaticFeatures.map((feature) => `<li>${escapeHtml(feature.label)} <span class="muted">for ${escapeHtml(feature.requiredBy.join(", "))}</span></li>`).join("")
    : "<li>Nothing extra.</li>";
  const packages = selection.packages.length > 0
    ? selection.packages.map((pkg) => `<li><code>${escapeHtml(pkg.name)}</code> · ${escapeHtml(pkg.role)}</li>`).join("")
    : "<li>No GameBase packages.</li>";
  const caveats = selection.caveats.length > 0
    ? selection.caveats.map((item) => `<li class="caveat ${item.level}"><strong>${escapeHtml(item.level)} · ${escapeHtml(item.kind)}</strong>${escapeHtml(item.text)}</li>`).join("")
    : "<li>No caveats for this selection.</li>";
  const conflicts = selection.conflicts.map((item) => `<li class="conflict">${escapeHtml(item.message)}</li>`).join("");

  summaryElement.innerHTML = `
    <div class="summary-block"><p class="summary-label">Build setup · automatic</p><p class="build-choice"><strong>${escapeHtml(selection.shell.label)}</strong><span>${escapeHtml(selection.shell.reason)}</span></p></div>
    <div class="summary-block"><p class="summary-label">Your demos · ${selection.demos.length}</p><ul class="summary-list">${requested}</ul></div>
    <div class="summary-block"><p class="summary-label">Added automatically</p><ul class="summary-list">${added}</ul></div>
    <div class="summary-block"><p class="summary-label">Packages</p><ul class="summary-list">${packages}</ul></div>
    <div class="summary-block"><p class="summary-label">Caveats</p><ul class="summary-list">${caveats}${conflicts}</ul></div>`;
  reviewButton.disabled = !selection.canGenerate;
}

function dismissBuildToast() {
  window.clearTimeout(toastTimer);
  buildToast.hidden = true;
}

function showBuildProfileToast(previousShell, nextShell) {
  const notice = buildProfileNotice(previousShell, nextShell);
  if (!notice) return;

  window.clearTimeout(toastTimer);
  buildToastTitle.textContent = notice.title;
  buildToastMessage.textContent = notice.message;
  buildToast.hidden = false;
  toastTimer = window.setTimeout(dismissBuildToast, 7000);
}

async function resolveCurrent() {
  const sequence = ++requestSequence;
  reviewed = undefined;
  formError.textContent = "";
  try {
    const result = await api("/api/resolve", {
      method: "POST",
      body: JSON.stringify({ featureIds: selectedFeatures() }),
    });
    if (sequence !== requestSequence) return;
    const previousShell = selection?.shell;
    selection = result;
    renderSelection();
    showBuildProfileToast(previousShell, selection.shell);
  } catch (error) {
    if (sequence !== requestSequence) return;
    reviewButton.disabled = true;
    formError.textContent = error.message;
  }
}

function list(items, render) {
  return items.length > 0 ? `<ul>${items.map(render).join("")}</ul>` : '<p class="muted">None.</p>';
}

function renderReview(plan) {
  reviewContent.innerHTML = `<p class="path">${escapeHtml(plan.targetDir)}</p>
    <div class="review-grid">
      <section class="review-box wide"><h3>Build setup · automatic</h3><p><strong>${escapeHtml(plan.shell.label)}</strong><br /><span class="muted">${escapeHtml(plan.shell.reason)}</span></p></section>
      <section class="review-box"><h3>Requested demos</h3>${list(plan.requestedFeatures, (item) => `<li>${escapeHtml(item.label)}</li>`)}</section>
      <section class="review-box"><h3>Added automatically</h3>${list(plan.automaticFeatures, (item) => `<li>${escapeHtml(item.label)}</li>`)}</section>
      <section class="review-box"><h3>Dependencies</h3>${list([...plan.packages, ...plan.externalDependencies], (item) => `<li><code>${escapeHtml(item.name)}</code> ${escapeHtml(item.role ?? "runtime")}</li>`)}</section>
      <section class="review-box"><h3>Generated demos</h3>${list(plan.demos, (item) => `<li><code>demos/${escapeHtml(item.id)}</code></li>`)}</section>
      <section class="review-box wide"><h3>Caveats you are accepting</h3>${list(plan.caveats, (item) => `<li><strong>${escapeHtml(item.level)}:</strong> ${escapeHtml(item.text)}</li>`)}</section>
      <section class="review-box wide"><h3>Files</h3><p class="muted">${plan.files.length} files will be created through a temporary folder. Existing non-empty folders are refused; dependencies are not installed automatically.</p></section>
    </div>`;
}

form.addEventListener("change", resolveCurrent);
form.addEventListener("submit", async (event) => {
  event.preventDefault();
  formError.textContent = "";
  reviewButton.disabled = true;
  try {
    reviewed = await api("/api/plan", {
      method: "POST",
      body: JSON.stringify({
        targetDir: form.elements.targetDir.value,
        displayName: form.elements.displayName.value,
        featureIds: selectedFeatures(),
      }),
    });
    renderReview(reviewed.plan);
    reviewDialog.showModal();
  } catch (error) {
    formError.textContent = error.message;
  } finally {
    reviewButton.disabled = !selection?.canGenerate;
  }
});

document.querySelector("#close-review").addEventListener("click", () => reviewDialog.close());
document.querySelector("#back-button").addEventListener("click", () => reviewDialog.close());
document.querySelector("#close-build-toast").addEventListener("click", dismissBuildToast);
document.querySelector("#close-success").addEventListener("click", () => successDialog.close());
document.querySelector("#return-to-settings").addEventListener("click", () => successDialog.close());
successDialog.addEventListener("close", () => {
  reviewed = undefined;
  generateButton.disabled = false;
  generateButton.textContent = "Create project";
  reviewButton.focus();
  // Dismissing the success message is what ends the one-shot run; the server
  // stays up until then so the folder buttons keep working.
  api("/api/done", { method: "POST", body: "{}" }).catch(() => {});
});
window.addEventListener("pagehide", () => {
  // A closed tab cannot send headers, so the done beacon carries the token.
  if (successDialog.open) navigator.sendBeacon?.(`/api/done?token=${encodeURIComponent(token)}`, "{}");
});

openCreatedButton.addEventListener("click", async () => {
  successError.textContent = "";
  openCreatedButton.disabled = true;
  openCreatedButton.textContent = "Opening…";
  try {
    await api("/api/open-created", { method: "POST", body: "{}" });
  } catch (error) {
    successError.textContent = error.message;
  } finally {
    openCreatedButton.disabled = false;
    openCreatedButton.textContent = "Open destination folder";
  }
});

copyPathButton.addEventListener("click", async () => {
  successError.textContent = "";
  try {
    await navigator.clipboard.writeText(successPath.textContent);
    copyPathButton.textContent = "Copied ✓";
  } catch {
    // Clipboard permission refused: leave the path selected so a plain
    // Ctrl+C still finishes the job.
    const range = document.createRange();
    range.selectNodeContents(successPath);
    const selected = window.getSelection();
    selected.removeAllRanges();
    selected.addRange(range);
    copyPathButton.textContent = "Press Ctrl+C";
  }
  window.setTimeout(() => { copyPathButton.textContent = "Copy path"; }, 1800);
});
browseButton.addEventListener("click", async () => {
  formError.textContent = "";
  browseButton.disabled = true;
  browseButton.textContent = "Opening…";
  try {
    const result = await api("/api/browse", {
      method: "POST",
      body: JSON.stringify({ initialDir: form.elements.targetDir.value }),
    });
    if (!result.cancelled && result.path) form.elements.targetDir.value = result.path;
  } catch (error) {
    formError.textContent = error.message;
  } finally {
    browseButton.disabled = false;
    browseButton.textContent = "Browse…";
  }
});
generateButton.addEventListener("click", async () => {
  if (!reviewed) return;
  generateError.textContent = "";
  generateButton.disabled = true;
  generateButton.textContent = "Creating…";
  try {
    const { result } = await api("/api/generate", { method: "POST", body: JSON.stringify({ reviewId: reviewed.reviewId }) });
    reviewDialog.close();
    document.querySelector("#success-title").textContent = `${result.name} is ready.`;
    successPath.textContent = result.targetDir;
    successError.textContent = "";
    successDialog.showModal();
  } catch (error) {
    generateError.textContent = error.message;
    generateButton.disabled = false;
    generateButton.textContent = "Create project";
  }
});

try {
  catalog = await api("/api/catalog");
  renderCatalog();
  await resolveCurrent();
} catch (error) {
  featuresElement.innerHTML = `<p class="error">${escapeHtml(error.message)}</p>`;
  formError.textContent = "Restart the builder and use the new local link.";
}
