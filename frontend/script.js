/* ═══════════════════════════════════════════════════════
   TaskFlow — script.js
   Handles: auth guard, task CRUD, filters, UI updates
   ═══════════════════════════════════════════════════════ */

const API = "";          // same origin; change to "http://localhost:3000" if needed
let allTasks      = [];
let currentFilter = "all";
let editingTaskId = null;
let searchTimer   = null;

// ─── Auth Guard ─────────────────────────────────────────
const token = localStorage.getItem("token");
const user  = JSON.parse(localStorage.getItem("user") || "null");

if (!token || !user) {
  window.location.href = "login.html";
}

// ─── Init ────────────────────────────────────────────────
document.addEventListener("DOMContentLoaded", () => {
  // Populate sidebar user info
  document.getElementById("userName").textContent  = user.username;
  document.getElementById("userEmail").textContent = user.email;
  document.getElementById("userAvatar").textContent = user.username[0].toUpperCase();

  loadTasks();
  loadStats();
});

// ─── API Helper ──────────────────────────────────────────
async function apiFetch(path, options = {}) {
  const res = await fetch(`${API}${path}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
      ...(options.headers || {}),
    },
  });

  if (res.status === 401) {
    logout();
    return null;
  }

  return res;
}

// ─── Load Tasks ──────────────────────────────────────────
async function loadTasks(status = "", priority = "", search = "") {
  const params = new URLSearchParams();
  if (status   && status   !== "all") params.set("status",   status);
  if (priority && priority !== "")    params.set("priority", priority);
  if (search)                         params.set("search",   search);

  showLoadingState();

  try {
    const res  = await apiFetch(`/api/tasks?${params}`);
    if (!res) return;
    const data = await res.json();

    if (!res.ok) { showToast(data.message || "Failed to load tasks", "error"); return; }

    allTasks = data;
    renderTasks(data);
    updateBadges(data);
  } catch {
    showToast("Network error. Could not load tasks.", "error");
    renderEmpty("Connection problem — check the server and reload.");
  }
}

async function loadStats() {
  try {
    const res  = await apiFetch("/api/tasks/stats");
    if (!res) return;
    const data = await res.json();
    if (!res.ok) return;

    document.getElementById("stat-pending").textContent  = data.pending  || 0;
    document.getElementById("stat-progress").textContent = data["in-progress"] || 0;
    document.getElementById("stat-done").textContent     = data.completed || 0;

    const total = (data.pending || 0) + (data["in-progress"] || 0) + (data.completed || 0);
    document.getElementById("pageSubtitle").textContent =
      `${total} task${total !== 1 ? "s" : ""} total`;
  } catch { /* non-critical */ }
}

// ─── Render ──────────────────────────────────────────────
function renderTasks(tasks) {
  const container = document.getElementById("tasksContainer");

  if (!tasks.length) {
    renderEmpty(
      currentFilter === "all"
        ? "No tasks yet — create one to get started."
        : `No ${currentFilter} tasks found.`
    );
    return;
  }

  container.innerHTML = tasks.map(task => taskCardHTML(task)).join("");
}

function taskCardHTML(task) {
  const statusClass = `tag tag-status-${task.status}`;
  const prioClass   = `tag tag-priority-${task.priority}`;
  const isCompleted = task.status === "completed";
  const due = task.due_date
    ? `<span class="task-due">📅 ${formatDate(task.due_date)}</span>`
    : "";

  return `
    <div class="task-card ${isCompleted ? "completed" : ""}" id="task-${task.id}">
      <div class="task-check" onclick="toggleComplete(${task.id}, '${task.status}')"
           title="${isCompleted ? "Mark pending" : "Mark complete"}">
        ${isCompleted ? "✓" : ""}
      </div>
      <div class="task-body">
        <div class="task-title">${escHtml(task.title)}</div>
        ${task.description
          ? `<div class="task-desc">${escHtml(task.description)}</div>`
          : ""}
        <div class="task-meta">
          <span class="${statusClass}">${formatStatus(task.status)}</span>
          <span class="${prioClass}">${capitalise(task.priority)}</span>
          ${due}
        </div>
      </div>
      <div class="task-actions">
        <button class="btn btn-icon" title="Edit"   onclick="openEditModal(${task.id})">✏️</button>
        <button class="btn btn-danger"title="Delete" onclick="deleteTask(${task.id})">🗑</button>
      </div>
    </div>`;
}

function renderEmpty(message) {
  document.getElementById("tasksContainer").innerHTML = `
    <div class="empty-state">
      <div class="empty-icon">📭</div>
      <h3>No tasks here</h3>
      <p>${message}</p>
    </div>`;
}

function showLoadingState() {
  document.getElementById("tasksContainer").innerHTML = `
    <div class="empty-state">
      <div class="empty-icon"><span class="spinner" style="width:36px;height:36px;border-width:3px"></span></div>
      <h3 style="margin-top:16px">Loading…</h3>
    </div>`;
}

// ─── Filters ─────────────────────────────────────────────
function filterTasks(filter, el) {
  currentFilter = filter;

  // Update active nav item
  document.querySelectorAll(".nav-item").forEach(n => n.classList.remove("active"));
  el.classList.add("active");

  const titles = {
    all: "All Tasks", pending: "Pending Tasks",
    "in-progress": "In Progress", completed: "Completed Tasks",
  };
  document.getElementById("pageTitle").textContent = titles[filter] || "Tasks";

  applyFilters();
}

function applyFilters() {
  const priority = document.getElementById("priorityFilter").value;
  const search   = document.getElementById("searchInput").value.trim();
  loadTasks(currentFilter, priority, search);
}

function handleSearch() {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(applyFilters, 350);
}

// ─── Toggle Complete ──────────────────────────────────────
async function toggleComplete(id, currentStatus) {
  const newStatus = currentStatus === "completed" ? "pending" : "completed";
  try {
    const res = await apiFetch(`/api/tasks/${id}`, {
      method: "PUT",
      body: JSON.stringify({ status: newStatus }),
    });
    if (!res) return;
    const data = await res.json();
    if (!res.ok) { showToast(data.message || "Update failed", "error"); return; }

    showToast(
      newStatus === "completed" ? "Task marked complete ✓" : "Task moved back to pending",
      "success"
    );
    applyFilters();
    loadStats();
  } catch {
    showToast("Network error", "error");
  }
}

// ─── Delete ───────────────────────────────────────────────
async function deleteTask(id) {
  if (!confirm("Delete this task? This cannot be undone.")) return;

  try {
    const res = await apiFetch(`/api/tasks/${id}`, { method: "DELETE" });
    if (!res) return;
    const data = await res.json();
    if (!res.ok) { showToast(data.message || "Delete failed", "error"); return; }

    // Animate out
    const card = document.getElementById(`task-${id}`);
    if (card) {
      card.style.transition = "opacity 0.2s, transform 0.2s";
      card.style.opacity    = "0";
      card.style.transform  = "translateX(20px)";
      setTimeout(() => { applyFilters(); loadStats(); }, 220);
    } else {
      applyFilters();
      loadStats();
    }

    showToast("Task deleted", "success");
  } catch {
    showToast("Network error", "error");
  }
}

// ─── Modal (Create) ───────────────────────────────────────
function openModal() {
  editingTaskId = null;
  document.getElementById("modalTitle").textContent = "New task";
  document.getElementById("saveBtn").textContent    = "Save task";
  clearModalForm();
  document.getElementById("modalOverlay").classList.add("open");
  setTimeout(() => document.getElementById("taskTitle").focus(), 100);
}

function openEditModal(id) {
  const task = allTasks.find(t => t.id === id);
  if (!task) return;

  editingTaskId = id;
  document.getElementById("modalTitle").textContent = "Edit task";
  document.getElementById("saveBtn").textContent    = "Save changes";

  document.getElementById("taskTitle").value    = task.title;
  document.getElementById("taskDesc").value     = task.description || "";
  document.getElementById("taskStatus").value   = task.status;
  document.getElementById("taskPriority").value = task.priority;
  document.getElementById("taskDue").value      = task.due_date
    ? task.due_date.substring(0, 10)
    : "";

  clearModalAlert();
  document.getElementById("modalOverlay").classList.add("open");
  setTimeout(() => document.getElementById("taskTitle").focus(), 100);
}

function closeModal() {
  document.getElementById("modalOverlay").classList.remove("open");
  clearModalForm();
  editingTaskId = null;
}

// Close on backdrop click
document.getElementById("modalOverlay").addEventListener("click", function (e) {
  if (e.target === this) closeModal();
});

// ─── Save Task ────────────────────────────────────────────
async function saveTask() {
  const title    = document.getElementById("taskTitle").value.trim();
  const desc     = document.getElementById("taskDesc").value.trim();
  const status   = document.getElementById("taskStatus").value;
  const priority = document.getElementById("taskPriority").value;
  const due_date = document.getElementById("taskDue").value || null;
  const saveBtn  = document.getElementById("saveBtn");

  clearModalAlert();

  if (!title) { showModalAlert("Title is required."); return; }

  saveBtn.disabled = true;
  saveBtn.innerHTML = '<span class="spinner"></span>';

  const payload = { title, description: desc, status, priority, due_date };
  const isEdit  = editingTaskId !== null;

  try {
    const res = await apiFetch(
      isEdit ? `/api/tasks/${editingTaskId}` : "/api/tasks",
      { method: isEdit ? "PUT" : "POST", body: JSON.stringify(payload) }
    );
    if (!res) return;
    const data = await res.json();

    if (!res.ok) { showModalAlert(data.message || "Save failed."); return; }

    closeModal();
    showToast(isEdit ? "Task updated ✓" : "Task created ✓", "success");
    applyFilters();
    loadStats();
  } catch {
    showModalAlert("Network error — could not save.");
  } finally {
    saveBtn.disabled = false;
    saveBtn.textContent = isEdit ? "Save changes" : "Save task";
  }
}

// ─── Auth ─────────────────────────────────────────────────
function logout() {
  localStorage.removeItem("token");
  localStorage.removeItem("user");
  window.location.href = "login.html";
}

// ─── Badges ──────────────────────────────────────────────
function updateBadges(tasks) {
  const count = s => tasks.filter(t => t.status === s).length;
  document.getElementById("badge-all").textContent      = tasks.length;
  document.getElementById("badge-pending").textContent  = count("pending");
  document.getElementById("badge-progress").textContent = count("in-progress");
  document.getElementById("badge-done").textContent     = count("completed");
}

// ─── Toast ────────────────────────────────────────────────
function showToast(message, type = "success") {
  const container = document.getElementById("toastContainer");
  const toast = document.createElement("div");
  toast.className = `toast ${type}`;
  toast.innerHTML = `<span>${type === "success" ? "✅" : "❌"}</span> ${escHtml(message)}`;
  container.appendChild(toast);
  setTimeout(() => {
    toast.style.opacity   = "0";
    toast.style.transform = "translateX(20px)";
    toast.style.transition = "opacity 0.3s, transform 0.3s";
    setTimeout(() => toast.remove(), 320);
  }, 3000);
}

// ─── Modal Alerts ─────────────────────────────────────────
function showModalAlert(msg) {
  const el = document.getElementById("modalAlert");
  el.textContent = msg;
  el.classList.add("show");
}

function clearModalAlert() {
  const el = document.getElementById("modalAlert");
  el.textContent = "";
  el.classList.remove("show");
}

function clearModalForm() {
  ["taskTitle","taskDesc","taskDue"].forEach(id => (document.getElementById(id).value = ""));
  document.getElementById("taskStatus").value   = "pending";
  document.getElementById("taskPriority").value = "medium";
  clearModalAlert();
}

// ─── Keyboard shortcuts ───────────────────────────────────
document.addEventListener("keydown", e => {
  if (e.key === "Escape") closeModal();
  if (e.key === "Enter" && document.getElementById("modalOverlay").classList.contains("open")) {
    saveTask();
  }
});

// ─── Helpers ─────────────────────────────────────────────
function escHtml(str) {
  return String(str)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;")
    .replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function capitalise(s) { return s ? s[0].toUpperCase() + s.slice(1) : s; }

function formatStatus(s) {
  return { pending: "Pending", "in-progress": "In Progress", completed: "Completed" }[s] || s;
}

function formatDate(dateStr) {
  if (!dateStr) return "";
  const d = new Date(dateStr);
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}
