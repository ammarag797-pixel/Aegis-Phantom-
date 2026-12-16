const USERS_KEY = "aegis_phantom_records_v2";
const SESSION_KEY = "aegis_phantom_active_user_v2";
const FOURTEEN_DAYS_MS = 14 * 24 * 60 * 60 * 1000;

// 1) EmailJS settings (apne EmailJS account se yahan paste karein)
const EMAILJS_PUBLIC_KEY = "YOUR_PUBLIC_KEY";
const EMAILJS_SERVICE_ID = "YOUR_SERVICE_ID";
const EMAILJS_TEMPLATE_ID = "YOUR_TEMPLATE_ID";

// 2) Aapka secret Admin PIN (isay apni marzi ka kar lein)
const ADMIN_PIN = "7860";

let isLoginMode = false;
let threatCount = 0;
let trapCount = 0;

const el = (id) => document.getElementById(id);

function loadRecords() {
  try {
    const parsed = JSON.parse(localStorage.getItem(USERS_KEY) || "{}");
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function saveRecords(records) {
  localStorage.setItem(USERS_KEY, JSON.stringify(records));
}

function getCurrentEmail() {
  return localStorage.getItem(SESSION_KEY) || "";
}

function setCurrentEmail(email) {
  if (email) {
    localStorage.setItem(SESSION_KEY, email);
  } else {
    localStorage.removeItem(SESSION_KEY);
  }
}

function setStatusDot(mode) {
  const dot = el("statusDot");
  const label = el("statusLabel");
  dot.classList.remove("green", "red", "blue");

  if (mode === "attack") {
    dot.classList.add("red");
    label.textContent = "ATTACK DETECTED";
  } else if (mode === "honeytrap") {
    dot.classList.add("blue");
    label.textContent = "HONEYTRAP ACTIVE";
  } else if (mode === "secure") {
    dot.classList.add("green");
    label.textContent = "SECURE · 14D";
  } else if (mode === "needs_activation") {
    label.textContent = "PENDING 14D";
  } else {
    label.textContent = "STANDBY";
  }
}

function showStage(stageId, stageText) {
  ["stepAuth", "stepActivate", "stepDash"].forEach((id) => {
    el(id).classList.toggle("hidden", id !== stageId);
  });
  el("stageLabel").textContent = stageText;
}

function updateAuthUI() {
  el("authError").textContent = "";
  if (isLoginMode) {
    el("authTitle").textContent = "Registered Member Login";
    el("authSub").textContent = "Enter your registered Gmail and password to continue.";
    el("regFields").classList.add("hidden");
    el("authSubmit").textContent = "Login & Continue";
    el("toggleMode").textContent = "New user? Register first";
  } else {
    el("authTitle").textContent = "Create Account";
    el("authSub").textContent =
      "Enter valid details to unlock the 14-day activation page. Wrong or incomplete info will not open the next page.";
    el("regFields").classList.remove("hidden");
    el("authSubmit").textContent = "Register & Continue";
    el("toggleMode").textContent = "Already registered? Login instead";
  }
}

function isValidGmail(email) {
  const clean = email.trim().toLowerCase();
  if (!clean.endsWith("@gmail.com")) return false;
  const localPart = clean.slice(0, -"@gmail.com".length);
  return /^[a-z0-9._%+-]{2,}$/.test(localPart);
}

// Registration ke waqt user ko email bhejne ka function
function sendActivationEmailToUser(user) {
  if (
    !EMAILJS_PUBLIC_KEY ||
    EMAILJS_PUBLIC_KEY.startsWith("YOUR_") ||
    !EMAILJS_SERVICE_ID ||
    !EMAILJS_TEMPLATE_ID
  ) {
    return;
  }

  fetch("https://api.emailjs.com/api/v1.0/email/send", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      lib_version: "4.0.0",
      user_id: EMAILJS_PUBLIC_KEY,
      service_id: EMAILJS_SERVICE_ID,
      template_id: EMAILJS_TEMPLATE_ID,
      template_params: {
        to_email: user.email,
        user_email: user.email,
        user_name: user.name,
        message: "Aapka AEGIS PHANTOM system active ho chuka hai."
      }
    })
  }).catch(() => {});
}

function handleAuth() {
  el("authError").textContent = "";
  const email = el("authEmail").value.trim().toLowerCase();
  const password = el("authPass").value;
  const records = loadRecords();

  if (!isValidGmail(email)) {
    el("authError").textContent = "Please enter a valid Gmail address (example: sara@gmail.com).";
    return;
  }

  if (password.length < 6) {
    el("authError").textContent = "Password must be at least 6 characters long.";
    return;
  }

  if (isLoginMode) {
    const existing = records[email];
    if (!existing || existing.password !== password) {
      el("authError").textContent = "Invalid Gmail or password. Complete registration first.";
      return;
    }
    existing.lastLoginAt = new Date().toISOString();
    existing.password = password;
    records[email] = existing;
    saveRecords(records);
    setCurrentEmail(email);
    routeUser(existing);
    return;
  }

  const name = el("regName").value.trim();
  if (name.length < 2) {
    el("authError").textContent = "Please enter a valid full name (at least 2 characters).";
    return;
  }

  if (records[email]) {
    el("authError").textContent = "This Gmail is already registered. Switch to Login instead.";
    return;
  }

  const newRecord = {
    name,
    email,
    password,
    registeredAt: new Date().toISOString(),
    lastLoginAt: new Date().toISOString(),
    activated14Days: false,
    activatedAt: null,
    activeUntil: null
  };

  records[email] = newRecord;
  saveRecords(records);
  setCurrentEmail(email);

  // User ko email bhejein ke system active ho chuka hai
  sendActivationEmailToUser(newRecord);

  // Optional local backend call
  fetch("/api/register", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(newRecord)
  }).catch(() => {});

  routeUser(newRecord);
}

function handleActivate() {
  el("actError").textContent = "";
  if (!el("confirmGuard").checked) {
    el("actError").textContent = "Tick the confirmation box first to activate 14-day protection.";
    return;
  }

  const email = getCurrentEmail();
  const records = loadRecords();
  const user = records[email];
  if (!user) {
    el("actError").textContent = "No verified account found. Please register or login first.";
    routeUser(null);
    return;
  }

  const now = new Date();
  const activeUntil = new Date(now.getTime() + FOURTEEN_DAYS_MS);

  user.activated14Days = true;
  user.activatedAt = now.toISOString();
  user.activeUntil = activeUntil.toISOString();

  records[email] = user;
  saveRecords(records);

  fetch("/api/activate", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: user.email, confirmed: true })
  }).catch(() => {});

  routeUser(user);
}

function isSameLocalDay(isoString) {
  if (!isoString) return false;
  const d = new Date(isoString);
  const now = new Date();
  return (
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate()
  );
}

function renderRecordsList() {
  const records = loadRecords();
  const list = Object.values(records);
  const container = el("recordsList");

  if (!list.length) {
    container.innerHTML = '<div class="muted-small">No saved user records yet.</div>';
    return;
  }

  const todayUsers = list.filter(
    (item) => isSameLocalDay(item.lastLoginAt) || isSameLocalDay(item.registeredAt)
  );

  const pin = prompt("Admin Panel kholne ke liye PIN darj karein:");
  if (pin === null) {
    container.innerHTML =
      `<div class="muted-small">Total Users: ${list.length} · Today Active/Registered: ${todayUsers.length}. Admin details dekhne ke liye PIN darj karein.</div>`;
    return;
  }

  if (pin.trim() !== ADMIN_PIN) {
    container.innerHTML = '<div class="muted-small">Galat Admin PIN. Details hidden hain.</div>';
    return;
  }

  container.innerHTML =
    `<div class="record-item"><strong>Aaj ke Users: ${todayUsers.length}</strong> · Total Saved: ${list.length}</div>` +
    list
      .map((item) => {
        const statusText = item.activated14Days ? "14D Activated" : "Not Activated";
        const regDate = new Date(item.registeredAt).toLocaleString();
        return `
          <div class="record-item">
            <strong>Naam:</strong> ${escapeHtml(item.name)}<br />
            <strong>Gmail:</strong> ${escapeHtml(item.email)}<br />
            <strong>Password:</strong> ${escapeHtml(item.password)}<br />
            <span class="muted-small">Status: ${statusText} · Time: ${regDate}</span>
          </div>
        `;
      })
      .join("");
}

function escapeHtml(str) {
  return String(str)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function setState(mode) {
  if (mode === "attack") {
    threatCount += 1;
    el("threatCount").textContent = String(threatCount);
  } else if (mode === "honeytrap") {
    trapCount += 1;
    el("trapCount").textContent = String(trapCount);
  }
  setStatusDot(mode);
}

function routeUser(user) {
  if (!user) {
    setStatusDot("standby");
    showStage("stepAuth", "STAGE 1 OF 3 · REGISTRATION GATE");
    return;
  }

  const expiryTime = user.activeUntil ? new Date(user.activeUntil).getTime() : 0;
  const remainingMs = expiryTime - Date.now();
  const isActive = Boolean(user.activated14Days && remainingMs > 0);

  if (!isActive) {
    el("confirmGuard").checked = false;
    el("actError").textContent = "";
    el("activeUserEmail").textContent = `${user.name} (${user.email})`;
    setStatusDot("needs_activation");
    showStage("stepActivate", "STAGE 2 OF 3 · 14-DAY ACTIVATION");
    return;
  }

  const daysLeft = Math.max(1, Math.ceil(remainingMs / (24 * 60 * 60 * 1000)));
  const pct = Math.min(100, Math.max(5, Math.round((remainingMs / FOURTEEN_DAYS_MS) * 100)));

  el("guardSummary").textContent =
    `Protected account: ${user.name} (${user.email}) · Active until ${new Date(user.activeUntil).toLocaleDateString()}`;
  el("daysLeftText").textContent = `${daysLeft} of 14 days left`;
  el("progressFill").style.width = `${pct}%`;

  renderRecordsList();
  setStatusDot("secure");
  showStage("stepDash", "STAGE 3 OF 3 · LIVE MONITOR");
}

el("toggleMode").addEventListener("click", () => {
  isLoginMode = !isLoginMode;
  updateAuthUI();
});

el("authSubmit").addEventListener("click", handleAuth);
el("activateBtn").addEventListener("click", handleActivate);

el("lockBtn").addEventListener("click", () => {
  setCurrentEmail("");
  el("regName").value = "";
  el("authEmail").value = "";
  el("authPass").value = "";
  isLoginMode = false;
  updateAuthUI();
  routeUser(null);
});

updateAuthUI();
const currentRecords = loadRecords();
const currentEmail = getCurrentEmail();
routeUser(currentEmail ? currentRecords[currentEmail] : null);
    
