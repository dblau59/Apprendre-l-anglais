const STORAGE_KEY = "england_go_state_v1";
const WORKER_URL = "https://england-go-ai.d-blau59.workers.dev";

const DEFAULT_SURVIVAL_KIT = [
  { en: "Sorry, could you speak a bit slower, please?", fr: "Désolé, pouvez-vous parler un peu plus lentement ?" },
  { en: "Could I have a coffee, please?", fr: "Je pourrais avoir un café, s'il vous plaît ?" },
  { en: "Excuse me, where is the nearest tube station?", fr: "Excusez-moi, où est la station de métro la plus proche ?" },
  { en: "How much is this?", fr: "Combien ça coûte ?" }
];

const state = loadState();

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return JSON.parse(raw);
  } catch (e) {
    console.warn("Lecture localStorage impossible :", e);
  }
  return {
    xp: 0,
    streak: 1,
    cefrLevel: "A1",
    words: [...DEFAULT_SURVIVAL_KIT],
    testHistory: [],
    chat: []
  };
}

function saveState() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  renderDashboard();
}

// --- Navigation par onglets ---
document.querySelectorAll(".nav-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".nav-btn").forEach((b) => b.classList.remove("active"));
    document.querySelectorAll(".tab-panel").forEach((p) => p.classList.remove("active"));
    btn.classList.add("active");
    document.getElementById(`tab-${btn.dataset.tab}`).classList.add("active");
  });
});

// --- Synthèse vocale britannique (en-GB) ---
function speakGB(text, rate = 0.9) {
  if (!("speechSynthesis" in window)) return;
  window.speechSynthesis.cancel();
  const utter = new SpeechSynthesisUtterance(text);
  utter.lang = "en-GB";
  utter.rate = rate;
  window.speechSynthesis.speak(utter);
}

// --- Rendu Dashboard ---
function renderDashboard() {
  document.getElementById("stat-level").textContent = state.cefrLevel;
  document.getElementById("stat-xp").textContent = state.xp;
  document.getElementById("stat-streak").textContent = `${state.streak} jour${state.streak > 1 ? "s" : ""}`;
  document.getElementById("stat-words").textContent = state.words.length;

  document.querySelectorAll("#cefr-steps span").forEach((el) => {
    el.classList.toggle("active", el.dataset.lvl === state.cefrLevel);
  });

  renderHistory();
  renderKitAndNotebook();
}

// --- Kit de survie & Carnet ---
function renderKitAndNotebook() {
  const kitEl = document.getElementById("kit-list");
  kitEl.innerHTML = DEFAULT_SURVIVAL_KIT.map(
    (item) => `
      <div class="card">
        <strong>${item.en}</strong>
        <p class="subtitle" style="margin:0.35rem 0 0.6rem">${item.fr}</p>
        <button class="btn secondary" onclick="window.__speak('${item.en.replace(/'/g, "\\'")}', 0.9)">Écouter</button>
        <button class="btn secondary" onclick="window.__speak('${item.en.replace(/'/g, "\\'")}', 0.7)">Lent</button>
      </div>`
  ).join("");

  const nbEl = document.getElementById("notebook-list");
  nbEl.innerHTML = state.words.map(
    (w, i) => `
      <div class="card">
        <strong>${w.en}</strong>
        <p class="subtitle" style="margin:0.35rem 0 0.6rem">${w.fr}</p>
        <button class="btn secondary" onclick="window.__speak('${w.en.replace(/'/g, "\\'")}', 0.9)">Écouter</button>
        <button class="btn secondary" onclick="window.__deleteWord(${i})">Suppr.</button>
      </div>`
  ).join("");
}

window.__speak = speakGB;
window.__deleteWord = (idx) => {
  state.words.splice(idx, 1);
  saveState();
};

document.getElementById("word-form").addEventListener("submit", (e) => {
  e.preventDefault();
  const en = document.getElementById("word-en").value.trim();
  const fr = document.getElementById("word-fr").value.trim();
  if (!en || !fr) return;
  state.words.unshift({ en, fr });
  state.xp += 5;
  e.target.reset();
  saveState();
});

// --- Chat Jeu de rôle IA (Cloudflare Worker + Gemini) ---
const chatBox = document.getElementById("chat-box");

function addChatMsg(role, text) {
  const div = document.createElement("div");
  div.className = `msg ${role}`;
  div.textContent = text;
  chatBox.appendChild(div);
  chatBox.scrollTop = chatBox.scrollHeight;
}

async function askCoachAI(message) {
  const res = await fetch(WORKER_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      message,
      scenario: document.getElementById("scenario-select").value,
      level: state.cefrLevel,
    }),
  });

  if (!res.ok) {
    throw new Error(`Erreur serveur (${res.status})`);
  }

  const data = await res.json();
  return data.reply;
}

document.getElementById("btn-new-chat").addEventListener("click", () => {
  chatBox.innerHTML = "";
  const scenario = document.getElementById("scenario-select").value;
  const starters = {
    pub: "Hello! Welcome to the pub. What can I get you today?",
    station: "Good afternoon! Where are you travelling to?",
    shop: "Hi there! Can I help you find anything?",
    hotel: "Welcome! Do you have a reservation?"
  };
  const firstMsg = starters[scenario] || starters.pub;
  addChatMsg("ai", firstMsg);
  speakGB(firstMsg);
});

document.getElementById("chat-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const input = document.getElementById("chat-input");
  const submitBtn = e.target.querySelector('button[type="submit"]');
  const text = input.value.trim();
  if (!text) return;

  input.value = "";
  addChatMsg("user", text);

  // Évite les doubles clics sur mobile pendant la réponse
  submitBtn.disabled = true;
  submitBtn.textContent = "...";

  try {
    const reply = await askCoachAI(text);
    addChatMsg("ai", reply);
    state.xp += 10;
    saveState();

    // Lit la réponse à voix haute (mode britannique)
    speakGB(reply);
  } catch (err) {
    console.error(err);
    addChatMsg(
      "ai",
      "Oups, impossible de joindre le coach IA pour le moment. Vérifie ta connexion ou ta clé GEMINI_API_KEY sur Cloudflare."
    );
  } finally {
    submitBtn.disabled = false;
    submitBtn.textContent = "Envoyer";
  }
});

// --- Micro (Web Speech API) ---
document.getElementById("btn-mic").addEventListener("click", () => {
  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SpeechRecognition) {
    alert("Reconnaissance vocale non prise en charge sur ce navigateur.");
    return;
  }
  const rec = new SpeechRecognition();
  rec.lang = "en-GB";
  rec.onresult = (ev) => {
    document.getElementById("chat-input").value = ev.results[0][0].transcript;
  };
  rec.start();
});

// --- Tests de niveau ---
function renderHistory() {
  const ul = document.getElementById("test-history");
  if (!state.testHistory.length) {
    ul.innerHTML = "<li>Aucun test effectué pour l'instant.</li>";
    return;
  }
  ul.innerHTML = state.testHistory
    .map((t) => `<li>${t.date} — Score : ${t.score}/${t.total} — Niveau estimé : <strong>${t.level}</strong></li>`)
    .join("");
}

document.getElementById("btn-start-test").addEventListener("click", () => {
  const container = document.getElementById("test-container");
  const total = Number(document.getElementById("test-length").value);
  container.classList.remove("hidden");
  container.innerHTML = `
    <p><strong>Exemple de question (${total} questions) :</strong></p>
    <p>Quelle phrase est la plus polie pour commander au pub ?</p>
    <div class="toolbar">
      <button class="btn secondary" id="ans-bad">I want a beer.</button>
      <button class="btn primary" id="ans-good">Could I have a pint, please?</button>
    </div>
  `;

  const finish = (score) => {
    const level = score >= total ? "A2" : "A1";
    state.cefrLevel = level;
    state.xp += score * 10;
    state.testHistory.unshift({
      date: new Date().toLocaleDateString("fr-FR"),
      score,
      total,
      level
    });
    saveState();
    container.innerHTML = `<p>Terminé ! Niveau estimé : <strong>${level}</strong> (+${score * 10} XP)</p>`;
  };

  document.getElementById("ans-bad").onclick = () => finish(0);
  document.getElementById("ans-good").onclick = () => finish(total);
});

// Initialisation
renderDashboard();
renderDashboard();
