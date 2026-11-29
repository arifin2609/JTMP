import { initializeApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import {
  getFirestore,
  doc,
  getDoc,
  setDoc,
  updateDoc,
  deleteDoc,
  collection,
  getDocs,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";

// =========================================================================
// 1. TAMPAL KONFIGURASI FIREBASE ANDA DI SINI
// =========================================================================
const firebaseConfig = {
  apiKey: "AIzaSyCrkHvYbJKIMsfQZ1X_x_TctE0ZvwRxJAw",
  authDomain: "jtmp-kv-labuan.firebaseapp.com",
  projectId: "jtmp-kv-labuan",
  storageBucket: "jtmp-kv-labuan.firebasestorage.app",
  messagingSenderId: "268809588401",
  appId: "1:268809588401:web:9e3c8ad8de0dea132e9c90"
};

// Mod kawalan:
// - Di index.html (Portal Utama): guna data-lock="sistem" (kunci tab OPR & Kad Petak sahaja)
// - Di opr.html & kad-petak.html: guna data-lock="full" (kunci keseluruhan halaman)
const currentScript = document.querySelector('script[src*="firebase-auth-jtmp.js"]');
const LOCK_MODE = currentScript?.dataset?.lock || "sistem";
const PROTECTED_VIEWS = ["opr", "kadPetak"];

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);
const provider = new GoogleAuthProvider();
provider.setCustomParameters({ prompt: "select_account" });

let authState = {
  ready: false,
  user: null,
  profile: null, // { email, name, role, status }
  pendingTargetView: null
};

function esc(str) {
  return String(str || "")
    .replace(/&/g, "&amp;").replace(/</g, "&lt;")
    .replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#039;");
}

function isApprovedUser() {
  return Boolean(authState.profile && authState.profile.status === "approved");
}

function isManagementOrAdmin() {
  return isApprovedUser() && ["admin", "pengurusan"].includes(authState.profile.role);
}

// =========================================================================
// 2. BINA ANTARA MUKA LOG MASUK & PANEL KELULUSAN WHITELIST
// =========================================================================
function injectAuthUI() {
  if (document.getElementById("jtmp-auth-root")) return;

  const root = document.createElement("div");
  root.id = "jtmp-auth-root";
  root.innerHTML = `
    <!-- Butang Terapung Status Pengguna & Panel Kelulusan -->
    <div id="jtmp-auth-dock" style="position:fixed;bottom:18px;right:18px;z-index:9990;display:flex;align-items:center;gap:8px;font-family:Inter,sans-serif;">
      <button id="jtmp-btn-panel" style="display:none;padding:10px 14px;border-radius:12px;border:1px solid rgba(34,211,238,0.45);background:#0f172a;color:#22d3ee;font-size:12px;font-weight:700;cursor:pointer;box-shadow:0 10px 25px rgba(0,0,0,0.45);">
        Panel Whitelist (<span id="jtmp-pending-badge">0</span>)
      </button>
      <button id="jtmp-btn-account" style="padding:10px 14px;border-radius:12px;border:1px solid rgba(148,163,184,0.25);background:#0b1120;color:#e2e8f0;font-size:12px;font-weight:700;cursor:pointer;box-shadow:0 10px 25px rgba(0,0,0,0.45);">
        Log Masuk Staf JTMP
      </button>
    </div>

    <!-- Modal Skrin Log Masuk / Status Kelulusan -->
    <div id="jtmp-auth-modal" style="display:none;position:fixed;inset:0;z-index:9998;background:rgba(6,9,19,0.92);backdrop-filter:blur(8px);align-items:center;justify-content:center;padding:16px;font-family:Inter,sans-serif;">
      <div style="width:100%;max-width:440px;background:#0f172a;border:1px solid rgba(56,189,248,0.3);border-radius:24px;overflow:hidden;box-shadow:0 25px 60px rgba(0,0,0,0.65);color:#e2e8f0;">
        <div style="padding:24px;background:linear-gradient(135deg,#0c4a6e,#1e1b4b);text-align:center;border-bottom:1px solid rgba(148,163,184,0.15);">
          <div style="width:52px;height:52px;margin:0 auto 10px;border-radius:14px;background:rgba(6,182,212,0.18);border:1px solid rgba(34,211,238,0.45);display:flex;align-items:center;justify-content:center;font-weight:800;color:#22d3ee;">JTMP</div>
          <h2 style="margin:0;font-size:18px;font-weight:800;color:#ffffff;">Akses Terhad Sistem JTMP</h2>
          <p style="margin:4px 0 0;font-size:12px;color:#bae6fd;">Kolej Vokasional Labuan • Mod Whitelist &amp; Kelulusan Manual</p>
        </div>

        <div id="jtmp-modal-body" style="padding:24px;text-align:center;"></div>
      </div>
    </div>

    <!-- Modal Panel Kelulusan Whitelist (Admin & Pihak Pengurusan) -->
    <div id="jtmp-admin-modal" style="display:none;position:fixed;inset:0;z-index:9999;background:rgba(6,9,19,0.88);backdrop-filter:blur(8px);align-items:center;justify-content:center;padding:16px;overflow-y:auto;font-family:Inter,sans-serif;">
      <div style="width:100%;max-width:860px;background:#0f172a;border:1px solid rgba(56,189,248,0.35);border-radius:24px;overflow:hidden;box-shadow:0 25px 60px rgba(0,0,0,0.7);color:#e2e8f0;max-height:90vh;display:flex;flex-direction:column;">
        <div style="padding:18px 24px;background:#0b1120;border-bottom:1px solid #1e293b;display:flex;align-items:center;justify-content:space-between;gap:12px;">
          <div>
            <h3 style="margin:0;font-size:17px;font-weight:800;color:#ffffff;">Panel Kelulusan Whitelist &amp; Akses Pengurusan</h3>
            <p style="margin:2px 0 0;font-size:12px;color:#94a3b8;">Luluskan permohonan baharu atau pra-daftar e-mel staf/pengurusan secara manual.</p>
          </div>
          <button id="jtmp-close-admin" style="padding:8px 12px;border-radius:10px;border:none;background:#1e293b;color:#cbd5e1;font-weight:700;font-size:12px;cursor:pointer;">Tutup ✕</button>
        </div>

        <div style="padding:20px 24px;overflow-y:auto;display:flex;flex-direction:column;gap:18px;">
          <!-- Borang Pra-Daftar Whitelist -->
          <form id="jtmp-whitelist-form" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:10px;background:#0b1120;padding:14px;border-radius:16px;border:1px solid #1e293b;">
            <input id="wl-name" type="text" required placeholder="Nama Penuh Staf / Pengurusan" style="padding:10px 12px;border-radius:10px;border:1px solid #334155;background:#060913;color:#fff;font-size:12px;" />
            <input id="wl-email" type="email" required placeholder="E-mel Google / DELIMa" style="padding:10px 12px;border-radius:10px;border:1px solid #334155;background:#060913;color:#fff;font-size:12px;" />
            <select id="wl-role" style="padding:10px 12px;border-radius:10px;border:1px solid #334155;background:#060913;color:#fff;font-size:12px;">
              <option value="pensyarah">Pensyarah</option>
              <option value="penyelaras">Penyelaras</option>
              <option value="pengurusan">Pihak Pengurusan</option>
              <option value="admin">Admin (Ketua Jabatan)</option>
            </select>
            <button type="submit" style="padding:10px 14px;border-radius:10px;border:none;background:#06b6d4;color:#060913;font-weight:800;font-size:12px;cursor:pointer;">+ Tambah ke Whitelist</button>
          </form>

          <p id="jtmp-admin-msg" style="display:none;margin:0;padding:10px 14px;border-radius:10px;font-size:12px;font-weight:600;"></p>

          <!-- Senarai Pengguna & Permohonan -->
          <div style="overflow-x:auto;border:1px solid #1e293b;border-radius:16px;">
            <table style="width:100%;border-collapse:collapse;font-size:12px;text-align:left;">
              <thead style="background:#0b1120;color:#94a3b8;text-transform:uppercase;font-size:11px;">
                <tr>
                  <th style="padding:12px 14px;">Nama &amp; E-mel</th>
                  <th style="padding:12px 14px;">Peranan</th>
                  <th style="padding:12px 14px;">Status</th>
                  <th style="padding:12px 14px;text-align:right;">Tindakan</th>
                </tr>
              </thead>
              <tbody id="jtmp-users-tbody"></tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  `;
  document.body.appendChild(root);

  document.getElementById("jtmp-btn-account").addEventListener("click", () => openAuthModal(true));
  document.getElementById("jtmp-btn-panel").addEventListener("click", openAdminPanel);
  document.getElementById("jtmp-close-admin").addEventListener("click", () => {
    document.getElementById("jtmp-admin-modal").style.display = "none";
  });
  document.getElementById("jtmp-whitelist-form").addEventListener("submit", handleManualAddWhitelist);
}

// =========================================================================
// 3. LOGIK PENGESAHAN WHITELIST & KELULUSAN MANUAL
// =========================================================================
async function checkOrRegisterWhitelist(firebaseUser) {
  const email = (firebaseUser.email || "").trim().toLowerCase();
  const userRef = doc(db, "jtmp_users", email);
  const snap = await getDoc(userRef);

  if (snap.exists()) {
    return snap.data();
  }

  // Pengguna tiada dalam whitelist -> cipta permohonan 'pending' untuk kelulusan manual
  const pendingProfile = {
    email,
    name: firebaseUser.displayName || email.split("@")[0],
    role: "pensyarah",
    status: "pending",
    requestedAt: serverTimestamp()
  };
  await setDoc(userRef, pendingProfile);
  return pendingProfile;
}

function renderAuthModalContent(allowClose) {
  const body = document.getElementById("jtmp-modal-body");
  const closeBtn = allowClose && LOCK_MODE !== "full"
    ? `<button id="jtmp-close-auth-btn" style="margin-top:12px;width:100%;padding:10px;border-radius:12px;border:1px solid #334155;background:transparent;color:#94a3b8;font-size:12px;font-weight:600;cursor:pointer;">Kembali ke Portal Awam</button>`
    : "";

  if (!authState.user) {
    body.innerHTML = `
      <p style="font-size:13px;color:#cbd5e1;line-height:1.6;margin:0 0 18px;">
        Hanya pengguna dalam senarai <strong>Whitelist</strong> yang diluluskan secara manual boleh mengakses <strong>Sistem Auto OPR</strong> dan <strong>Dashboard Kad Petak</strong>.
      </p>
      <button id="jtmp-google-signin" style="width:100%;padding:12px 16px;border-radius:12px;border:none;background:#22d3ee;color:#060913;font-size:13px;font-weight:800;cursor:pointer;">
        Log Masuk dengan Akaun Google / DELIMa
      </button>
      <p id="jtmp-login-err" style="display:none;margin:12px 0 0;color:#fda4af;font-size:12px;"></p>
      ${closeBtn}
    `;
    document.getElementById("jtmp-google-signin").onclick = handleGoogleSignIn;
  } else if (authState.profile?.status === "approved") {
    body.innerHTML = `
      <div style="background:#0b1120;border:1px solid #1e293b;border-radius:14px;padding:14px;margin-bottom:16px;text-align:left;font-size:12px;">
        <p style="margin:0;font-weight:700;color:#fff;">${esc(authState.profile.name)}</p>
        <p style="margin:3px 0;color:#94a3b8;">${esc(authState.profile.email)}</p>
        <p style="margin:6px 0 0;color:#34d399;font-weight:700;">Status: DILULUSKAN • Peranan: ${esc(authState.profile.role).toUpperCase()}</p>
      </div>
      <button id="jtmp-signout-btn" style="width:100%;padding:11px;border-radius:12px;border:1px solid rgba(244,63,94,0.4);background:rgba(244,63,94,0.15);color:#fda4af;font-size:12px;font-weight:700;cursor:pointer;">
        Log Keluar Akaun
      </button>
      ${closeBtn}
    `;
    document.getElementById("jtmp-signout-btn").onclick = handleSignOut;
  } else if (authState.profile?.status === "rejected") {
    body.innerHTML = `
      <div style="padding:14px;border-radius:14px;background:rgba(244,63,94,0.12);border:1px solid rgba(244,63,94,0.35);color:#fecdd3;font-size:13px;margin-bottom:16px;">
        <strong>Akses Tidak Diluluskan</strong><br/>
        Akaun <strong>${esc(authState.user.email)}</strong> tidak dibenarkan mengakses sistem dalaman. Sila hubungi Ketua Jabatan JTMP.
      </div>
      <button id="jtmp-signout-btn" style="width:100%;padding:11px;border-radius:12px;border:none;background:#1e293b;color:#fff;font-size:12px;font-weight:700;cursor:pointer;">
        Tukar Akaun / Log Keluar
      </button>
      ${closeBtn}
    `;
    document.getElementById("jtmp-signout-btn").onclick = handleSignOut;
  } else {
    body.innerHTML = `
      <div style="padding:14px;border-radius:14px;background:rgba(245,158,11,0.12);border:1px solid rgba(245,158,11,0.35);color:#fde68a;font-size:13px;line-height:1.5;margin-bottom:16px;">
        <strong>Menunggu Kelulusan Manual</strong><br/>
        Permohonan untuk <strong>${esc(authState.user.email)}</strong> telah direkodkan. Sila maklumkan Admin atau Pihak Pengurusan untuk meluluskan akaun anda.
      </div>
      <button id="jtmp-recheck-btn" style="width:100%;padding:11px;border-radius:12px;border:none;background:#06b6d4;color:#060913;font-size:12px;font-weight:800;cursor:pointer;margin-bottom:8px;">
        Semak Status Kelulusan Semula
      </button>
      <button id="jtmp-signout-btn" style="width:100%;padding:10px;border-radius:12px;border:1px solid #334155;background:#1e293b;color:#cbd5e1;font-size:12px;font-weight:700;cursor:pointer;">
        Log Keluar
      </button>
      ${closeBtn}
    `;
    document.getElementById("jtmp-recheck-btn").onclick = async () => {
      authState.profile = await checkOrRegisterWhitelist(authState.user);
      syncUIState();
    };
    document.getElementById("jtmp-signout-btn").onclick = handleSignOut;
  }

  const closeEl = document.getElementById("jtmp-close-auth-btn");
  if (closeEl) closeEl.onclick = closeAuthModal;
}

function openAuthModal(allowClose = true) {
  renderAuthModalContent(allowClose);
  document.getElementById("jtmp-auth-modal").style.display = "flex";
}

function closeAuthModal() {
  if (LOCK_MODE === "full" && !isApprovedUser()) return;
  document.getElementById("jtmp-auth-modal").style.display = "none";
}

async function handleGoogleSignIn() {
  const errEl = document.getElementById("jtmp-login-err");
  try {
    await signInWithPopup(auth, provider);
  } catch (err) {
    if (errEl) {
      errEl.textContent = "Ralat log masuk: " + (err.code || err.message);
      errEl.style.display = "block";
    }
  }
}

async function handleSignOut() {
  await signOut(auth);
  authState.user = null;
  authState.profile = null;
  authState.pendingTargetView = null;
  if (LOCK_MODE === "sistem" && typeof window.navigateTo === "function") {
    window.navigateTo("home");
  }
  syncUIState();
}

// =========================================================================
// 4. PANEL KELULUSAN MANUAL (ADMIN & PIHAK PENGURUSAN)
// =========================================================================
function showAdminMsg(text, isError = false) {
  const el = document.getElementById("jtmp-admin-msg");
  el.textContent = text;
  el.style.display = "block";
  el.style.background = isError ? "rgba(244,63,94,0.15)" : "rgba(16,185,129,0.15)";
  el.style.color = isError ? "#fda4af" : "#6ee7b7";
}

async function refreshWhitelistTable() {
  if (!isManagementOrAdmin()) return;
  const snap = await getDocs(collection(db, "jtmp_users"));
  const list = [];
  snap.forEach(d => list.push({ id: d.id, ...d.data() }));

  // Susun 'pending' paling atas supaya senang dilihat untuk kelulusan manual
  const order = { pending: 0, approved: 1, rejected: 2 };
  list.sort((a, b) => (order[a.status] ?? 9) - (order[b.status] ?? 9));

  const pendingCount = list.filter(u => u.status === "pending").length;
  document.getElementById("jtmp-pending-badge").textContent = pendingCount;

  const isSuperAdmin = authState.profile.role === "admin";
  // Sembunyikan pilihan role 'admin' untuk pengguna Pihak Pengurusan
  const adminOpt = document.querySelector('#wl-role option[value="admin"]');
  if (adminOpt) adminOpt.hidden = !isSuperAdmin;

  const tbody = document.getElementById("jtmp-users-tbody");
  tbody.innerHTML = list.map(u => {
    const statusColors = {
      approved: "background:rgba(16,185,129,0.18);color:#34d399;",
      pending: "background:rgba(245,158,11,0.18);color:#fbbf24;",
      rejected: "background:rgba(244,63,94,0.18);color:#fb7185;"
    };
    const canModify = isSuperAdmin || u.role !== "admin";
    return `
      <tr style="border-top:1px solid #1e293b;">
        <td style="padding:12px 14px;">
          <div style="font-weight:700;color:#fff;">${esc(u.name)}</div>
          <div style="font-size:11px;color:#94a3b8;">${esc(u.email)}</div>
        </td>
        <td style="padding:12px 14px;">
          <select data-role-email="${esc(u.id)}" ${!canModify ? "disabled" : ""} style="padding:6px 8px;border-radius:8px;border:1px solid #334155;background:#060913;color:#e2e8f0;font-size:11px;">
            <option value="pensyarah" ${u.role === "pensyarah" ? "selected" : ""}>Pensyarah</option>
            <option value="penyelaras" ${u.role === "penyelaras" ? "selected" : ""}>Penyelaras</option>
            <option value="pengurusan" ${u.role === "pengurusan" ? "selected" : ""}>Pengurusan</option>
            ${isSuperAdmin || u.role === "admin" ? `<option value="admin" ${u.role === "admin" ? "selected" : ""}>Admin</option>` : ""}
          </select>
        </td>
        <td style="padding:12px 14px;">
          <span style="padding:4px 10px;border-radius:999px;font-size:10px;font-weight:800;text-transform:uppercase;${statusColors[u.status] || ""}">${esc(u.status)}</span>
        </td>
        <td style="padding:12px 14px;text-align:right;white-space:nowrap;">
          ${canModify && u.status !== "approved" ? `<button data-approve="${esc(u.id)}" style="padding:6px 10px;border-radius:8px;border:none;background:#10b981;color:#060913;font-weight:800;font-size:11px;cursor:pointer;margin-right:4px;">Lulus</button>` : ""}
          ${canModify && u.status !== "rejected" ? `<button data-reject="${esc(u.id)}" style="padding:6px 10px;border-radius:8px;border:none;background:#f59e0b;color:#060913;font-weight:800;font-size:11px;cursor:pointer;margin-right:4px;">Sekat</button>` : ""}
          ${isSuperAdmin && u.email !== authState.profile.email ? `<button data-delete="${esc(u.id)}" style="padding:6px 10px;border-radius:8px;border:none;background:#ef4444;color:#fff;font-weight:700;font-size:11px;cursor:pointer;">Padam</button>` : ""}
        </td>
      </tr>
    `;
  }).join("");

  tbody.querySelectorAll("[data-approve]").forEach(btn => {
    btn.onclick = () => updateUserAccess(btn.dataset.approve, { status: "approved", approvedBy: authState.profile.email });
  });
  tbody.querySelectorAll("[data-reject]").forEach(btn => {
    btn.onclick = () => updateUserAccess(btn.dataset.reject, { status: "rejected", approvedBy: authState.profile.email });
  });
  tbody.querySelectorAll("[data-role-email]").forEach(sel => {
    sel.onchange = () => updateUserAccess(sel.dataset.roleEmail, { role: sel.value });
  });
  tbody.querySelectorAll("[data-delete]").forEach(btn => {
    btn.onclick = async () => {
      if (!confirm(`Padam ${btn.dataset.delete} daripada senarai whitelist?`)) return;
      await deleteDoc(doc(db, "jtmp_users", btn.dataset.delete));
      showAdminMsg("Rekod pengguna telah dipadam.");
      refreshWhitelistTable();
    };
  });
}

async function updateUserAccess(emailKey, patch) {
  try {
    await updateDoc(doc(db, "jtmp_users", emailKey), { ...patch, updatedAt: serverTimestamp() });
    showAdminMsg(`Akses untuk ${emailKey} telah dikemas kini.`);
    refreshWhitelistTable();
  } catch (err) {
    showAdminMsg("Gagal mengemas kini akses: " + err.message, true);
  }
}

async function handleManualAddWhitelist(e) {
  e.preventDefault();
  const name = document.getElementById("wl-name").value.trim();
  const email = document.getElementById("wl-email").value.trim().toLowerCase();
  const role = document.getElementById("wl-role").value;
  try {
    await setDoc(doc(db, "jtmp_users", email), {
      name,
      email,
      role,
      status: "approved",
      approvedBy: authState.profile.email,
      updatedAt: serverTimestamp()
    }, { merge: true });
    e.target.reset();
    showAdminMsg(`${email} berjaya ditambah ke senarai Whitelist (${role}).`);
    refreshWhitelistTable();
  } catch (err) {
    showAdminMsg("Gagal menambah whitelist: " + err.message, true);
  }
}

async function openAdminPanel() {
  document.getElementById("jtmp-admin-modal").style.display = "flex";
  await refreshWhitelistTable();
}

// =========================================================================
// 5. KAWAL NAVIGASI SISTEM JTMP (OPR & KAD PETAK)
// =========================================================================
function syncUIState() {
  const accBtn = document.getElementById("jtmp-btn-account");
  const panelBtn = document.getElementById("jtmp-btn-panel");

  if (isApprovedUser()) {
    accBtn.textContent = `${authState.profile.name.split(" ")[0]} (${authState.profile.role.toUpperCase()})`;
    closeAuthModal();

    if (isManagementOrAdmin()) {
      panelBtn.style.display = "inline-block";
      refreshWhitelistTable();
    } else {
      panelBtn.style.display = "none";
    }

    if (authState.pendingTargetView && typeof window._originalNavigateTo === "function") {
      const target = authState.pendingTargetView;
      authState.pendingTargetView = null;
      window._originalNavigateTo(target);
    }
  } else {
    panelBtn.style.display = "none";
    accBtn.textContent = authState.user ? "Status: Menunggu Kelulusan" : "Log Masuk Staf JTMP";

    if (LOCK_MODE === "full") {
      openAuthModal(false);
    } else {
      const curHash = (window.location.hash || "").replace("#", "");
      if (PROTECTED_VIEWS.includes(curHash) || authState.pendingTargetView) {
        openAuthModal(true);
      } else if (document.getElementById("jtmp-auth-modal").style.display === "flex") {
        renderAuthModalContent(true);
      }
    }
  }
}

function wrapPortalNavigation() {
  if (LOCK_MODE !== "sistem") return;
  if (typeof window.navigateTo === "function" && !window._originalNavigateTo) {
    window._originalNavigateTo = window.navigateTo;
    window.navigateTo = function (viewName) {
      if (PROTECTED_VIEWS.includes(viewName) && !isApprovedUser()) {
        authState.pendingTargetView = viewName;
        openAuthModal(true);
        return;
      }
      window._originalNavigateTo(viewName);
    };
  }
}

// Inisialisasi apabila halaman siap dimuatkan
window.addEventListener("DOMContentLoaded", () => {
  injectAuthUI();
  wrapPortalNavigation();

  if (LOCK_MODE === "full") {
    openAuthModal(false);
  }

  onAuthStateChanged(auth, async (user) => {
    authState.ready = true;
    authState.user = user;
    if (user) {
      try {
        authState.profile = await checkOrRegisterWhitelist(user);
      } catch (err) {
        console.error("Ralat semakan Firestore:", err);
        authState.profile = null;
      }
    } else {
      authState.profile = null;
    }
    syncUIState();
  });
});