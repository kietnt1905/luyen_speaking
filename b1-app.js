(() => {
  const B1 = window.B1_DATA;
  if (!B1) return;

  const STORAGE_KEY = "kiet_b1_platform_v1";
  const pad2 = (n) => (n < 10 ? `0${n}` : String(n));
  const escapeHtml = (s) =>
    String(s ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");

  function loadStore() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) return JSON.parse(raw);
    } catch (_) {}
    return {};
  }

  const saved = loadStore();
  const appState = {
    mode: ["exam", "reading", "listening", "writing", "speaking"].includes(saved.mode)
      ? saved.mode
      : "exam",
    // Study states
    readingTest: clamp(saved.readingTest || 1, 1, 10),
    readingPart: clamp(saved.readingPart || 1, 1, 5),
    readingAnswers: saved.readingAnswers || {}, // key: `r-${t}-${p}-${q}`
    readingChecked: {}, // key: `r-${t}-${p}` -> boolean
    readingShowKey: false,

    listeningTest: clamp(saved.listeningTest || 1, 1, 10),
    listeningPart: clamp(saved.listeningPart || 1, 1, 4),
    listeningAnswers: saved.listeningAnswers || {}, // key: `l-${t}-${p}-${q}`
    listeningChecked: {}, // key: `l-${t}-${p}` -> boolean
    listeningShowKey: false,
    listeningRate: clamp(Number(saved.listeningRate) || 1, 0.7, 1.5),

    writingSubtab: saved.writingSubtab === "part2" ? "part2" : "part1",
    writingFilter: "all", // all | todo | done
    writingShowAllKeys: false,
    writingUserInputs: saved.writingUserInputs || {}, // id -> text
    writingChecked: saved.writingChecked || {}, // id -> "ok" | "bad"
    writingLetterTest: clamp(saved.writingLetterTest || 1, 1, 10),
    writingLetterShowSample: false,
    writingLetterDrafts: saved.writingLetterDrafts || {},

    examHistory: Array.isArray(saved.examHistory) ? saved.examHistory : [],
    activeExam: null, // live or submitted mixed-part exam object
  };

  function clamp(v, min, max) {
    return Math.min(Math.max(v, min), max);
  }

  function saveStore() {
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          mode: appState.mode,
          readingTest: appState.readingTest,
          readingPart: appState.readingPart,
          readingAnswers: appState.readingAnswers,
          listeningTest: appState.listeningTest,
          listeningPart: appState.listeningPart,
          listeningAnswers: appState.listeningAnswers,
          listeningRate: appState.listeningRate,
          writingSubtab: appState.writingSubtab,
          writingUserInputs: appState.writingUserInputs,
          writingChecked: appState.writingChecked,
          writingLetterTest: appState.writingLetterTest,
          writingLetterDrafts: appState.writingLetterDrafts,
          examHistory: appState.examHistory.slice(0, 20),
        })
      );
    } catch (_) {}
  }

  // DOM
  const modeNav = document.getElementById("modeNav");
  const topicStrip = document.getElementById("topicStrip");
  const topicListBtn = document.getElementById("topicListBtn");
  const viewSpeaking = document.getElementById("view-speaking");
  const viewB1 = document.getElementById("view-b1");

  // Shared B1 Listening Audio Element
  const b1Audio = new Audio();
  b1Audio.preload = "auto";
  let currentAudioSrc = "";
  let examTimerInterval = null;

  function stopB1Audio() {
    b1Audio.pause();
  }

  function formatTime(sec) {
    if (!Number.isFinite(sec) || sec < 0) return "0:00";
    const t = Math.floor(sec);
    const m = Math.floor(t / 60);
    const s = t % 60;
    return `${m}:${s < 10 ? "0" : ""}${s}`;
  }

  function formatCountdown(sec) {
    const t = Math.max(0, Math.floor(sec));
    const h = Math.floor(t / 3600);
    const m = Math.floor((t % 3600) / 60);
    const s = t % 60;
    if (h > 0) return `${h}:${pad2(m)}:${pad2(s)}`;
    return `${pad2(m)}:${pad2(s)}`;
  }

  function countWords(str) {
    const cleaned = String(str || "").trim();
    if (!cleaned) return 0;
    return cleaned.split(/\s+/).filter(Boolean).length;
  }

  function getTestById(id) {
    return B1.tests.find((t) => t.id === id) || B1.tests[0];
  }

  // ============================================================
  // SMART ANSWER MATCHERS (Listening Part 3 & Writing Part 1)
  // ============================================================
  function normBasic(s) {
    return String(s || "")
      .toLowerCase()
      .replace(/[’‘`]/g, "'")
      .replace(/&/g, " and ")
      .replace(/£/g, " pounds ")
      .replace(/(\d+):(\d+)/g, "$1.$2")
      .replace(/\ba\.m\.?/g, "am")
      .replace(/\bp\.m\.?/g, "pm")
      .replace(/[^a-z0-9.@]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  // Expand optional parenthesized phrases e.g. "(small) (Norman) church" -> all valid combinations
  function expandOptionalParens(pattern) {
    const parts = [];
    const regex = /\(([^)]+)\)/g;
    let last = 0;
    let m;
    while ((m = regex.exec(pattern)) !== null) {
      if (m.index > last) parts.push([pattern.slice(last, m.index)]);
      parts.push(["", m[1]]);
      last = regex.lastIndex;
    }
    if (last < pattern.length) parts.push([pattern.slice(last)]);

    let combos = [""];
    for (const opts of parts) {
      const next = [];
      for (const prefix of combos) {
        for (const o of opts) next.push(prefix + " " + o);
      }
      combos = next;
    }
    return combos;
  }

  function checkListeningNoteAnswer(userRaw, keyRaw) {
    const u = normBasic(userRaw);
    if (!u) return false;
    const uCompact = u.replace(/\s+/g, "");

    const variants = String(keyRaw || "")
      .split("/")
      .flatMap((v) => expandOptionalParens(v));

    for (const v of variants) {
      const nv = normBasic(v);
      if (!nv) continue;
      if (u === nv || uCompact === nv.replace(/\s+/g, "")) return true;
      // Also allow numeric equivalence like "6.95" matching "pounds 6.95"
      const nvNoPound = nv.replace(/\bpounds?\b/g, "").trim();
      const uNoPound = u.replace(/\bpounds?\b/g, "").trim();
      if (nvNoPound && uNoPound && uNoPound === nvNoPound) return true;
    }
    return false;
  }

  function normWriting(s) {
    return String(s || "")
      .toLowerCase()
      .replace(/[’‘`]/g, "'")
      .replace(/café/g, "cafe")
      .replace(/\bpractise\b/g, "practice")
      .replace(/\bwon't\b/g, "will not")
      .replace(/\bhaven't\b/g, "have not")
      .replace(/\bhasn't\b/g, "has not")
      .replace(/\bhadn't\b/g, "had not")
      .replace(/\bdidn't\b/g, "did not")
      .replace(/\bdon't\b/g, "do not")
      .replace(/\bdoesn't\b/g, "does not")
      .replace(/\baren't\b/g, "are not")
      .replace(/\bisn't\b/g, "is not")
      .replace(/\bwouldn't\b/g, "would not")
      .replace(/\bcouldn't\b/g, "could not")
      .replace(/\bi've\b/g, "i have")
      .replace(/\byou'd\b/g, "you had")
      .replace(/\bit's\b/g, "it is")
      .replace(/[^a-z0-9\s]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function checkWritingPart1Answer(userInput, item) {
    const raw = String(userInput || "").trim();
    if (!raw) return false;

    const uFull = normWriting(raw);
    const starterNorm = normWriting(item.starter);
    const combined = uFull.startsWith(starterNorm)
      ? uFull
      : normWriting(`${item.starter} ${raw}`);

    return item.answers.some((ans) => {
      const aNorm = normWriting(ans);
      return uFull === aNorm || combined === aNorm;
    });
  }

  // ============================================================
  // FULLSCREEN IMAGE LIGHTBOX
  // ============================================================
  const lightbox = document.getElementById("imgLightbox");
  const lightboxImg = document.getElementById("lightboxImg");
  const lightboxCaption = document.getElementById("lightboxCaption");
  const lbZoomLabel = document.getElementById("lbZoomLabel");
  let lbZoom = 100;

  function applyLbZoom() {
    lbZoom = clamp(lbZoom, 100, 260);
    lbZoomLabel.textContent = `${lbZoom}%`;
    lightboxImg.style.width = `${lbZoom}%`;
  }

  function openLightbox(src, caption) {
    lightboxImg.src = src;
    lightboxCaption.textContent = caption || "Trang sách";
    lbZoom = 100;
    applyLbZoom();
    lightbox.hidden = false;
  }

  function closeLightbox() {
    lightbox.hidden = true;
  }

  document.getElementById("lbZoomIn").addEventListener("click", () => {
    lbZoom += 30;
    applyLbZoom();
  });
  document.getElementById("lbZoomOut").addEventListener("click", () => {
    lbZoom -= 30;
    applyLbZoom();
  });
  document.getElementById("lbClose").addEventListener("click", closeLightbox);
  lightbox.addEventListener("click", (e) => {
    if (e.target === lightbox) closeLightbox();
  });
  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !lightbox.hidden) closeLightbox();
  });

  // ============================================================
  // AUDIO PLAYER WIDGET HELPER (for Listening Study & Mock Exam)
  // ============================================================
  function renderAudioBarHtml(src, label) {
    const rates = [0.75, 0.85, 1, 1.15, 1.25];
    return `
      <div class="b1-audio-bar" data-audio-src="${escapeHtml(src)}">
        <div class="b1-audio-top">
          <button type="button" class="b1-play-circle" data-action="b1-play" aria-label="Phát / Tạm dừng">
            <svg viewBox="0 0 24 24" fill="currentColor"><path d="M8.5 5.5v13l10.5-6.5-10.5-6.5z"/></svg>
          </button>
          <div class="b1-audio-meta">
            <div class="b1-audio-title">
              <span>${escapeHtml(label)}</span>
              <span class="b1-audio-time"><span data-el="b1-cur">0:00</span> / <span data-el="b1-dur">0:00</span></span>
            </div>
            <input type="range" class="seek-slider" data-el="b1-seek" min="0" max="100" step="0.2" value="0" aria-label="Thanh tua audio nghe" />
          </div>
        </div>
        <div class="b1-audio-bottom">
          <div class="b1-seek-btns">
            <button type="button" class="mini-btn" data-action="b1-rw">−5s</button>
            <button type="button" class="mini-btn" data-action="b1-fw">+5s</button>
            <button type="button" class="mini-btn" data-action="b1-restart">Nghe lại</button>
          </div>
          <div class="b1-speed-btns">
            ${rates
              .map(
                (r) =>
                  `<button type="button" class="mini-btn ${Math.abs(r - appState.listeningRate) < 0.01 ? "active" : ""}" data-action="b1-rate" data-rate="${r}">${r}×</button>`
              )
              .join("")}
          </div>
        </div>
      </div>
    `;
  }

  function bindAudioBar(container) {
    const bar = container.querySelector(".b1-audio-bar");
    if (!bar) return;
    const src = bar.dataset.audioSrc;

    if (currentAudioSrc !== src) {
      b1Audio.pause();
      b1Audio.src = src;
      b1Audio.load();
      currentAudioSrc = src;
    }
    b1Audio.playbackRate = appState.listeningRate;

    const playBtn = bar.querySelector('[data-action="b1-play"]');
    const curEl = bar.querySelector('[data-el="b1-cur"]');
    const durEl = bar.querySelector('[data-el="b1-dur"]');
    const seekEl = bar.querySelector('[data-el="b1-seek"]');

    const playSvg = `<svg viewBox="0 0 24 24" fill="currentColor"><path d="M8.5 5.5v13l10.5-6.5-10.5-6.5z"/></svg>`;
    const pauseSvg = `<svg viewBox="0 0 24 24" fill="currentColor"><rect x="6.5" y="5" width="3.8" height="14" rx="1"/><rect x="13.7" y="5" width="3.8" height="14" rx="1"/></svg>`;

    function syncUI() {
      if (!document.body.contains(bar)) return;
      playBtn.innerHTML = b1Audio.paused ? playSvg : pauseSvg;
      const dur = Number.isFinite(b1Audio.duration) ? b1Audio.duration : 0;
      const cur = b1Audio.currentTime || 0;
      if (dur > 0) {
        seekEl.max = String(dur);
        durEl.textContent = formatTime(dur);
      }
      seekEl.value = String(cur);
      curEl.textContent = formatTime(cur);
    }

    b1Audio.onloadedmetadata = syncUI;
    b1Audio.ontimeupdate = syncUI;
    b1Audio.onplay = syncUI;
    b1Audio.onpause = syncUI;
    b1Audio.onended = syncUI;
    syncUI();

    playBtn.addEventListener("click", () => {
      if (b1Audio.paused) {
        b1Audio.playbackRate = appState.listeningRate;
        b1Audio.play().catch(() => {});
      } else {
        b1Audio.pause();
      }
    });

    seekEl.addEventListener("input", () => {
      curEl.textContent = formatTime(Number(seekEl.value));
    });
    seekEl.addEventListener("change", () => {
      b1Audio.currentTime = Number(seekEl.value);
    });

    bar.querySelector('[data-action="b1-rw"]').addEventListener("click", () => {
      b1Audio.currentTime = Math.max(0, b1Audio.currentTime - 5);
    });
    bar.querySelector('[data-action="b1-fw"]').addEventListener("click", () => {
      const d = Number.isFinite(b1Audio.duration) ? b1Audio.duration : b1Audio.currentTime + 5;
      b1Audio.currentTime = Math.min(d, b1Audio.currentTime + 5);
    });
    bar.querySelector('[data-action="b1-restart"]').addEventListener("click", () => {
      b1Audio.currentTime = 0;
      b1Audio.playbackRate = appState.listeningRate;
      b1Audio.play().catch(() => {});
    });

    bar.querySelectorAll('[data-action="b1-rate"]').forEach((btn) => {
      btn.addEventListener("click", () => {
        appState.listeningRate = Number(btn.dataset.rate);
        b1Audio.playbackRate = appState.listeningRate;
        saveStore();
        bar.querySelectorAll('[data-action="b1-rate"]').forEach((b) => {
          b.classList.toggle("active", b === btn);
        });
      });
    });
  }

  // ============================================================
  // SHARED PART RENDERER (Pages + Interactive Answer Sheet)
  // ============================================================
  function buildQuestionListHtml({ skill, partMeta, keys, getAnswer, showResult, showKey, inputPrefix }) {
    const rows = [];
    for (let i = 0; i < keys.length; i++) {
      const qNum = partMeta.startQ + i;
      const key = keys[i];
      const userVal = getAnswer(qNum) || "";
      let isCorrect = false;
      if (partMeta.type === "text") {
        isCorrect = checkListeningNoteAnswer(userVal, key);
      } else {
        isCorrect = userVal === key;
      }

      const rowClass = showResult ? (isCorrect ? "is-correct" : "is-wrong") : "";
      const keyBadge =
        showResult || showKey
          ? `<span class="q-key-badge">${showResult ? (isCorrect ? "✓ Đúng" : `✕ Đáp án: ${escapeHtml(key)}`) : `Đáp án: ${escapeHtml(key)}`}</span>`
          : "";

      if (partMeta.type === "text") {
        rows.push(`
          <div class="q-row ${rowClass}">
            <div class="q-row-top">
              <span class="q-num">Câu ${qNum}</span>
              ${keyBadge}
            </div>
            <input
              type="text"
              class="q-text-input"
              data-q-input="${inputPrefix}-${qNum}"
              data-q-num="${qNum}"
              value="${escapeHtml(userVal)}"
              placeholder="Nhập từ nghe được..."
              autocomplete="off"
              autocapitalize="off"
              spellcheck="false"
            />
          </div>
        `);
      } else {
        const optsHtml = partMeta.options
          .map((opt) => {
            const label = partMeta.optionLabels?.[opt] || opt;
            let cls = "opt-btn";
            if (showResult) {
              if (opt === key) cls += " correct-choice";
              else if (opt === userVal && userVal !== key) cls += " wrong-choice";
            } else if (showKey && opt === key) {
              cls += " correct-choice";
            } else if (opt === userVal) {
              cls += " selected";
            }
            return `<button type="button" class="${cls}" data-q-opt="${inputPrefix}-${qNum}" data-q-num="${qNum}" data-val="${escapeHtml(opt)}">${escapeHtml(label)}</button>`;
          })
          .join("");

        rows.push(`
          <div class="q-row ${rowClass}">
            <div class="q-row-top">
              <span class="q-num">Câu ${qNum}</span>
              ${keyBadge}
            </div>
            <div class="q-options">${optsHtml}</div>
          </div>
        `);
      }
    }
    return rows.join("");
  }

  function renderPagesHtml(pages, captionPrefix) {
    return pages
      .map(
        (src, idx) => `
      <div class="page-frame" data-lightbox-src="${escapeHtml(src)}" data-lightbox-cap="${escapeHtml(captionPrefix + (pages.length > 1 ? ` (Trang ${idx + 1}/${pages.length})` : ""))}">
        <img src="${escapeHtml(src)}" alt="${escapeHtml(captionPrefix)}" loading="lazy" />
        <span class="page-zoom-badge">Chạm để phóng to</span>
      </div>
    `
      )
      .join("");
  }

  function bindLightboxFrames(container) {
    container.querySelectorAll("[data-lightbox-src]").forEach((el) => {
      el.addEventListener("click", () => {
        openLightbox(el.dataset.lightboxSrc, el.dataset.lightboxCap);
      });
    });
  }

  // ============================================================
  // 1. READING STUDY MODE (Test 1–10 × Part 1–5)
  // ============================================================
  function renderReadingStudy() {
    stopB1Audio();
    const test = getTestById(appState.readingTest);
    const partMeta = B1.meta.readingParts.find((p) => p.part === appState.readingPart);
    const keys = test.reading[partMeta.part];
    const pages = test.readingPages[partMeta.part];
    const checkKey = `r-${test.id}-${partMeta.part}`;
    const isChecked = Boolean(appState.readingChecked[checkKey]);

    const getAns = (q) => appState.readingAnswers[`r-${test.id}-${partMeta.part}-${q}`] || "";
    const correctCount = keys.reduce((acc, k, idx) => acc + (getAns(partMeta.startQ + idx) === k ? 1 : 0), 0);

    viewB1.innerHTML = `
      <section class="b1-head">
        <span class="b1-eyebrow">Paper 2 · Reading (10 Tests · 35 câu/test)</span>
        <h2 class="b1-title">Luyện Đọc Hiểu B1</h2>
        <p class="b1-desc">Chọn Test và Part để học trực tiếp trên trang sách gốc. Chạm vào trang sách để phóng to đọc rõ trên điện thoại.</p>
      </section>

      <div class="selector-group">
        <div class="pill-strip" aria-label="Chọn Test Đọc">
          ${B1.tests
            .map(
              (t) =>
                `<button type="button" class="sel-pill ${t.id === test.id ? "active" : ""}" data-r-test="${t.id}">Test ${pad2(t.id)}</button>`
            )
            .join("")}
        </div>
        <div class="pill-strip" aria-label="Chọn Part Đọc">
          ${B1.meta.readingParts
            .map(
              (p) =>
                `<button type="button" class="sel-pill ${p.part === partMeta.part ? "active" : ""}" data-r-part="${p.part}">${p.name} (${p.startQ}–${p.endQ})</button>`
            )
            .join("")}
        </div>
      </div>

      <div class="b1-workspace">
        <div class="pages-col">
          ${renderPagesHtml(pages, `Test ${test.id} · Reading ${partMeta.name}`)}
        </div>

        <aside class="answer-panel">
          <div class="answer-panel-head">
            <div>
              <h3>Test ${pad2(test.id)} · Reading ${partMeta.name}</h3>
              <p class="answer-panel-sub">${partMeta.desc}</p>
            </div>
            ${isChecked ? `<span class="score-chip">${correctCount}/${keys.length} đúng</span>` : ""}
          </div>

          <div class="q-list">
            ${buildQuestionListHtml({
              skill: "reading",
              partMeta,
              keys,
              getAnswer: getAns,
              showResult: isChecked,
              showKey: appState.readingShowKey,
              inputPrefix: `r-${test.id}-${partMeta.part}`,
            })}
          </div>

          <div class="panel-actions">
            <button type="button" class="btn-primary" id="rCheckBtn">${isChecked ? "Chấm lại" : "Chấm Part này"}</button>
            <button type="button" class="btn-outline ${appState.readingShowKey ? "active" : ""}" id="rShowKeyBtn">${appState.readingShowKey ? "Ẩn đáp án" : "Xem đáp án"}</button>
            <button type="button" class="btn-outline" id="rResetBtn">Làm lại</button>
          </div>
        </aside>
      </div>
    `;

    bindLightboxFrames(viewB1);

    viewB1.querySelectorAll("[data-r-test]").forEach((btn) => {
      btn.addEventListener("click", () => {
        appState.readingTest = Number(btn.dataset.rTest);
        saveStore();
        renderReadingStudy();
      });
    });

    viewB1.querySelectorAll("[data-r-part]").forEach((btn) => {
      btn.addEventListener("click", () => {
        appState.readingPart = Number(btn.dataset.rPart);
        saveStore();
        renderReadingStudy();
      });
    });

    viewB1.querySelectorAll("[data-q-opt]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const qNum = Number(btn.dataset.qNum);
        appState.readingAnswers[`r-${test.id}-${partMeta.part}-${qNum}`] = btn.dataset.val;
        delete appState.readingChecked[checkKey];
        saveStore();
        renderReadingStudy();
      });
    });

    viewB1.querySelector("#rCheckBtn").addEventListener("click", () => {
      appState.readingChecked[checkKey] = true;
      renderReadingStudy();
    });
    viewB1.querySelector("#rShowKeyBtn").addEventListener("click", () => {
      appState.readingShowKey = !appState.readingShowKey;
      renderReadingStudy();
    });
    viewB1.querySelector("#rResetBtn").addEventListener("click", () => {
      for (let i = 0; i < keys.length; i++) {
        delete appState.readingAnswers[`r-${test.id}-${partMeta.part}-${partMeta.startQ + i}`];
      }
      delete appState.readingChecked[checkKey];
      appState.readingShowKey = false;
      saveStore();
      renderReadingStudy();
    });
  }

  // ============================================================
  // 2. LISTENING STUDY MODE (Test 1–10 × Part 1–4 + MP3)
  // ============================================================
  function renderListeningStudy() {
    const test = getTestById(appState.listeningTest);
    const partMeta = B1.meta.listeningParts.find((p) => p.part === appState.listeningPart);
    const keys = test.listening[partMeta.part];
    const pages = test.listeningPages[partMeta.part];
    const audioSrc = test.listeningAudio[partMeta.part];
    const checkKey = `l-${test.id}-${partMeta.part}`;
    const isChecked = Boolean(appState.listeningChecked[checkKey]);

    const getAns = (q) => appState.listeningAnswers[`l-${test.id}-${partMeta.part}-${q}`] || "";
    const correctCount = keys.reduce((acc, k, idx) => {
      const u = getAns(partMeta.startQ + idx);
      const ok = partMeta.type === "text" ? checkListeningNoteAnswer(u, k) : u === k;
      return acc + (ok ? 1 : 0);
    }, 0);

    viewB1.innerHTML = `
      <section class="b1-head">
        <span class="b1-eyebrow">Paper 1 · Listening (10 Tests · 40 file MP3 gốc)</span>
        <h2 class="b1-title">Luyện Nghe B1</h2>
        <p class="b1-desc">Nghe trực tiếp từng Part với tốc độ tùy chỉnh, xem hình/đề gốc và kiểm tra đáp án ngay lập tức.</p>
      </section>

      <div class="selector-group">
        <div class="pill-strip" aria-label="Chọn Test Nghe">
          ${B1.tests
            .map(
              (t) =>
                `<button type="button" class="sel-pill ${t.id === test.id ? "active" : ""}" data-l-test="${t.id}">Test ${pad2(t.id)}</button>`
            )
            .join("")}
        </div>
        <div class="pill-strip" aria-label="Chọn Part Nghe">
          ${B1.meta.listeningParts
            .map(
              (p) =>
                `<button type="button" class="sel-pill ${p.part === partMeta.part ? "active" : ""}" data-l-part="${p.part}">${p.name} (${p.startQ}–${p.endQ})</button>`
            )
            .join("")}
        </div>
      </div>

      <div class="b1-workspace">
        <div class="pages-col">
          ${renderAudioBarHtml(audioSrc, `Audio · Test ${pad2(test.id)} — ${partMeta.name}`)}
          ${renderPagesHtml(pages, `Test ${test.id} · Listening ${partMeta.name}`)}
        </div>

        <aside class="answer-panel">
          <div class="answer-panel-head">
            <div>
              <h3>Test ${pad2(test.id)} · Listening ${partMeta.name}</h3>
              <p class="answer-panel-sub">${partMeta.desc}</p>
            </div>
            ${isChecked ? `<span class="score-chip">${correctCount}/${keys.length} đúng</span>` : ""}
          </div>

          <div class="q-list">
            ${buildQuestionListHtml({
              skill: "listening",
              partMeta,
              keys,
              getAnswer: getAns,
              showResult: isChecked,
              showKey: appState.listeningShowKey,
              inputPrefix: `l-${test.id}-${partMeta.part}`,
            })}
          </div>

          <div class="panel-actions">
            <button type="button" class="btn-primary" id="lCheckBtn">${isChecked ? "Chấm lại" : "Chấm Part này"}</button>
            <button type="button" class="btn-outline ${appState.listeningShowKey ? "active" : ""}" id="lShowKeyBtn">${appState.listeningShowKey ? "Ẩn đáp án" : "Xem đáp án"}</button>
            <button type="button" class="btn-outline" id="lResetBtn">Làm lại</button>
          </div>
        </aside>
      </div>
    `;

    bindAudioBar(viewB1);
    bindLightboxFrames(viewB1);

    viewB1.querySelectorAll("[data-l-test]").forEach((btn) => {
      btn.addEventListener("click", () => {
        appState.listeningTest = Number(btn.dataset.lTest);
        saveStore();
        renderListeningStudy();
      });
    });

    viewB1.querySelectorAll("[data-l-part]").forEach((btn) => {
      btn.addEventListener("click", () => {
        appState.listeningPart = Number(btn.dataset.lPart);
        saveStore();
        renderListeningStudy();
      });
    });

    viewB1.querySelectorAll("[data-q-opt]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const qNum = Number(btn.dataset.qNum);
        appState.listeningAnswers[`l-${test.id}-${partMeta.part}-${qNum}`] = btn.dataset.val;
        delete appState.listeningChecked[checkKey];
        saveStore();
        renderListeningStudy();
      });
    });

    viewB1.querySelectorAll("[data-q-input]").forEach((inp) => {
      inp.addEventListener("input", () => {
        const qNum = Number(inp.dataset.qNum);
        appState.listeningAnswers[`l-${test.id}-${partMeta.part}-${qNum}`] = inp.value;
        saveStore();
      });
    });

    viewB1.querySelector("#lCheckBtn").addEventListener("click", () => {
      appState.listeningChecked[checkKey] = true;
      renderListeningStudy();
    });
    viewB1.querySelector("#lShowKeyBtn").addEventListener("click", () => {
      appState.listeningShowKey = !appState.listeningShowKey;
      renderListeningStudy();
    });
    viewB1.querySelector("#lResetBtn").addEventListener("click", () => {
      for (let i = 0; i < keys.length; i++) {
        delete appState.listeningAnswers[`l-${test.id}-${partMeta.part}-${partMeta.startQ + i}`];
      }
      delete appState.listeningChecked[checkKey];
      appState.listeningShowKey = false;
      saveStore();
      renderListeningStudy();
    });
  }

  // ============================================================
  // 3. WRITING STUDY MODE (30 Part 1 Sentences + 10 Sample Letters)
  // ============================================================
  function renderWritingStudy() {
    stopB1Audio();
    const okCount = Object.values(appState.writingChecked).filter((v) => v === "ok").length;

    const subtabHtml = `
      <section class="b1-head">
        <span class="b1-eyebrow">Paper 3 · Writing (30 câu viết lại câu + 10 lá thư mẫu)</span>
        <h2 class="b1-title">Luyện Viết B1</h2>
        <p class="b1-desc">Ôn chắc 30 câu viết lại câu trọng tâm kèm công thức ngữ pháp của thầy và 10 bài thư mẫu chuẩn 120–150 từ.</p>
      </section>

      <div class="subtab-bar">
        <button type="button" class="sel-pill ${appState.writingSubtab === "part1" ? "active" : ""}" data-w-sub="part1">Part 1 · 30 câu viết lại (${okCount}/30)</button>
        <button type="button" class="sel-pill ${appState.writingSubtab === "part2" ? "active" : ""}" data-w-sub="part2">Part 2 · 10 lá thư mẫu</button>
      </div>
    `;

    if (appState.writingSubtab === "part1") {
      const items = B1.writingPart1.filter((it) => {
        if (appState.writingFilter === "done") return appState.writingChecked[it.id] === "ok";
        if (appState.writingFilter === "todo") return appState.writingChecked[it.id] !== "ok";
        return true;
      });

      viewB1.innerHTML = `
        ${subtabHtml}
        <div class="w1-toolbar">
          <div class="pill-strip">
            <button type="button" class="sel-pill ${appState.writingFilter === "all" ? "active" : ""}" data-w-filter="all">Tất cả (30)</button>
            <button type="button" class="sel-pill ${appState.writingFilter === "todo" ? "active" : ""}" data-w-filter="todo">Chưa đúng (${30 - okCount})</button>
            <button type="button" class="sel-pill ${appState.writingFilter === "done" ? "active" : ""}" data-w-filter="done">Đã đúng (${okCount})</button>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <button type="button" class="btn-outline ${appState.writingShowAllKeys ? "active" : ""}" id="wShowAllBtn">${appState.writingShowAllKeys ? "Ẩn đáp án & công thức" : "Hiện tất cả đáp án & công thức"}</button>
            <button type="button" class="btn-outline" id="wResetAllBtn">Xóa bài làm</button>
          </div>
        </div>

        <div class="w1-list">
          ${items
            .map((item) => {
              const userText = appState.writingUserInputs[item.id] || "";
              const status = appState.writingChecked[item.id];
              const showBox = appState.writingShowAllKeys || Boolean(status);
              return `
                <div class="w1-card ${status === "ok" ? "is-correct" : status === "bad" ? "is-wrong" : ""}" data-w-card="${item.id}">
                  <div class="w1-card-head">
                    <span class="w1-num">Câu ${pad2(item.id)} / 30</span>
                    ${
                      status === "ok"
                        ? '<span class="w1-status ok">✓ Chính xác</span>'
                        : status === "bad"
                        ? '<span class="w1-status bad">✕ Chưa khớp — xem đáp án bên dưới</span>'
                        : ""
                    }
                  </div>
                  <p class="w1-orig">${escapeHtml(item.original)}</p>
                  <div class="w1-input-row">
                    <div class="w1-input-wrap">
                      <span class="w1-starter">${escapeHtml(item.starter)}</span>
                      <input
                        type="text"
                        class="w1-input"
                        data-w-input="${item.id}"
                        value="${escapeHtml(userText)}"
                        placeholder="nhập phần tiếp theo..."
                        autocomplete="off"
                      />
                    </div>
                    <button type="button" class="btn-primary" data-w-check="${item.id}">Kiểm tra</button>
                  </div>
                  ${
                    showBox
                      ? `
                    <div class="w1-answer-box">
                      ${item.answers.map((a) => `<div class="w1-answer-line">→ ${escapeHtml(a)}</div>`).join("")}
                      <div class="w1-note"><strong>Công thức:</strong> ${escapeHtml(item.note)}</div>
                    </div>
                  `
                      : ""
                  }
                </div>
              `;
            })
            .join("")}
        </div>
      `;

      bindWritingSubtabs();

      viewB1.querySelectorAll("[data-w-filter]").forEach((btn) => {
        btn.addEventListener("click", () => {
          appState.writingFilter = btn.dataset.wFilter;
          renderWritingStudy();
        });
      });

      viewB1.querySelector("#wShowAllBtn").addEventListener("click", () => {
        appState.writingShowAllKeys = !appState.writingShowAllKeys;
        renderWritingStudy();
      });

      viewB1.querySelector("#wResetAllBtn").addEventListener("click", () => {
        appState.writingUserInputs = {};
        appState.writingChecked = {};
        saveStore();
        renderWritingStudy();
      });

      viewB1.querySelectorAll("[data-w-input]").forEach((inp) => {
        const id = Number(inp.dataset.wInput);
        inp.addEventListener("input", () => {
          appState.writingUserInputs[id] = inp.value;
          saveStore();
        });
        inp.addEventListener("keydown", (e) => {
          if (e.key === "Enter") {
            const item = B1.writingPart1.find((x) => x.id === id);
            appState.writingChecked[id] = checkWritingPart1Answer(inp.value, item) ? "ok" : "bad";
            saveStore();
            renderWritingStudy();
          }
        });
      });

      viewB1.querySelectorAll("[data-w-check]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const id = Number(btn.dataset.wCheck);
          const item = B1.writingPart1.find((x) => x.id === id);
          const val = appState.writingUserInputs[id] || "";
          appState.writingChecked[id] = checkWritingPart1Answer(val, item) ? "ok" : "bad";
          saveStore();
          renderWritingStudy();
        });
      });
    } else {
      // Writing Part 2 — 10 Sample Letters
      const test = getTestById(appState.writingLetterTest);
      const draft = appState.writingLetterDrafts[test.id] || "";
      const wc = countWords(draft);
      const inRange = wc >= 120 && wc <= 150;

      viewB1.innerHTML = `
        ${subtabHtml}
        <div class="selector-group">
          <div class="pill-strip" aria-label="Chọn Lá Thư Test">
            ${B1.tests
              .map(
                (t) =>
                  `<button type="button" class="sel-pill ${t.id === test.id ? "active" : ""}" data-wl-test="${t.id}">Lá thư Test ${pad2(t.id)}</button>`
              )
              .join("")}
          </div>
        </div>

        <div class="letter-grid">
          <div class="letter-box">
            <h4>Đề bài trong sách · Test ${pad2(test.id)} (Question 7)</h4>
            ${renderPagesHtml([test.writing.promptPage], `Đề Writing Part 2 · Test ${test.id}`)}
          </div>

          <div class="letter-box">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
              <h4>Luyện viết thư (120–150 từ)</h4>
              <span class="word-counter ${inRange ? "in-range" : ""}" id="wlWordCount">${wc} từ ${inRange ? "· Đạt chuẩn!" : "(mục tiêu 120–150)"}</span>
            </div>
            <textarea
              class="letter-textarea"
              id="wlTextarea"
              placeholder="Dear ...,&#10;&#10;Viết lá thư trả lời của bạn tại đây..."
            >${escapeHtml(draft)}</textarea>

            <div style="display:flex;gap:8px;flex-wrap:wrap;">
              <button type="button" class="btn-primary" id="wlToggleSample">${appState.writingLetterShowSample ? "Ẩn lá thư mẫu" : "Xem lá thư mẫu Test " + pad2(test.id)}</button>
              <button type="button" class="btn-outline" id="wlClearDraft">Xóa nháp</button>
            </div>

            ${
              appState.writingLetterShowSample
                ? `
              <div style="margin-top:6px;">
                <h4 style="margin-bottom:8px;">Lá thư mẫu · Test ${pad2(test.id)}</h4>
                ${renderPagesHtml([test.writing.sampleLetter], `Lá thư mẫu Test ${test.id}`)}
              </div>
            `
                : ""
            }
          </div>
        </div>
      `;

      bindWritingSubtabs();
      bindLightboxFrames(viewB1);

      viewB1.querySelectorAll("[data-wl-test]").forEach((btn) => {
        btn.addEventListener("click", () => {
          appState.writingLetterTest = Number(btn.dataset.wlTest);
          saveStore();
          renderWritingStudy();
        });
      });

      const ta = viewB1.querySelector("#wlTextarea");
      const wcEl = viewB1.querySelector("#wlWordCount");
      ta.addEventListener("input", () => {
        appState.writingLetterDrafts[test.id] = ta.value;
        saveStore();
        const c = countWords(ta.value);
        const ok = c >= 120 && c <= 150;
        wcEl.textContent = `${c} từ ${ok ? "· Đạt chuẩn!" : "(mục tiêu 120–150)"}`;
        wcEl.classList.toggle("in-range", ok);
      });

      viewB1.querySelector("#wlToggleSample").addEventListener("click", () => {
        appState.writingLetterShowSample = !appState.writingLetterShowSample;
        renderWritingStudy();
      });

      viewB1.querySelector("#wlClearDraft").addEventListener("click", () => {
        delete appState.writingLetterDrafts[test.id];
        saveStore();
        renderWritingStudy();
      });
    }
  }

  function bindWritingSubtabs() {
    viewB1.querySelectorAll("[data-w-sub]").forEach((btn) => {
      btn.addEventListener("click", () => {
        appState.writingSubtab = btn.dataset.wSub;
        saveStore();
        renderWritingStudy();
      });
    });
  }

  // ============================================================
  // 4. MIXED-PART MOCK EXAM ENGINE (TRỘN ĐỀ CHUẨN VĂN HIẾN)
  // ============================================================
  function shuffle(arr) {
    const copy = arr.slice();
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  }

  function startMixedExam(examType) {
    stopB1Audio();
    clearInterval(examTimerInterval);

    const testIds = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
    const listeningMix = shuffle(testIds).slice(0, 4); // 4 distinct tests for Listening Parts 1–4
    const readingMix = shuffle(testIds).slice(0, 5); // 5 distinct tests for Reading Parts 1–5
    const writingP1Items = shuffle(B1.writingPart1).slice(0, 5); // 5 distinct sentences from 30
    const writingLetterTestId = shuffle(testIds)[0];

    const configMap = {
      listening: { title: "Thi Thử Nghe (Trộn 4 Part)", durationSec: 30 * 60, skills: ["listening"] },
      reading: { title: "Thi Thử Đọc (Trộn 5 Part)", durationSec: 60 * 60, skills: ["reading"] },
      writing: { title: "Thi Thử Viết (5 câu + 1 Thư)", durationSec: 30 * 60, skills: ["writing"] },
      full: { title: "Thi Thử Full 3 Kỹ Năng B1", durationSec: 120 * 60, skills: ["listening", "reading", "writing"] },
    };

    const cfg = configMap[examType] || configMap.full;

    appState.activeExam = {
      type: examType,
      title: cfg.title,
      skills: cfg.skills,
      activeSkill: cfg.skills[0],
      activePart: 1,
      remainingSec: cfg.durationSec,
      submitted: false,
      listeningMap: { 1: listeningMix[0], 2: listeningMix[1], 3: listeningMix[2], 4: listeningMix[3] },
      readingMap: { 1: readingMix[0], 2: readingMix[1], 3: readingMix[2], 4: readingMix[3], 5: readingMix[4] },
      writingP1Items,
      writingLetterTestId,
      answers: {
        listening: {}, // qNum (1..25) -> val
        reading: {}, // qNum (1..35) -> val
        writingP1: {}, // item.id -> val
        writingLetter: "",
      },
      result: null,
    };

    examTimerInterval = setInterval(() => {
      const ex = appState.activeExam;
      if (!ex || ex.submitted) {
        clearInterval(examTimerInterval);
        return;
      }
      ex.remainingSec = Math.max(0, ex.remainingSec - 1);
      const timerEl = document.getElementById("examTimerDisplay");
      if (timerEl) {
        timerEl.textContent = formatCountdown(ex.remainingSec);
        timerEl.classList.toggle("low", ex.remainingSec <= 300);
      }
      if (ex.remainingSec === 0) {
        submitActiveExam();
      }
    }, 1000);

    renderExamMode();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function gradeExam(ex) {
    const res = { skills: {} };

    if (ex.skills.includes("listening")) {
      let totalCorrect = 0;
      let score = 0;
      const partBreakdown = [];
      for (const p of B1.meta.listeningParts) {
        const testId = ex.listeningMap[p.part];
        const test = getTestById(testId);
        const keys = test.listening[p.part];
        let pOk = 0;
        keys.forEach((k, idx) => {
          const u = ex.answers.listening[p.startQ + idx] || "";
          const ok = p.type === "text" ? checkListeningNoteAnswer(u, k) : u === k;
          if (ok) pOk++;
        });
        totalCorrect += pOk;
        score += pOk * p.pointsPerQ;
        partBreakdown.push({ part: p.part, testId, correct: pOk, total: keys.length });
      }
      res.skills.listening = {
        label: "Nghe (Listening)",
        correct: totalCorrect,
        total: 25,
        score: Number(score.toFixed(2)),
        maxScore: 10,
        partBreakdown,
      };
    }

    if (ex.skills.includes("reading")) {
      let totalCorrect = 0;
      let score = 0;
      const partBreakdown = [];
      for (const p of B1.meta.readingParts) {
        const testId = ex.readingMap[p.part];
        const test = getTestById(testId);
        const keys = test.reading[p.part];
        let pOk = 0;
        keys.forEach((k, idx) => {
          const u = ex.answers.reading[p.startQ + idx] || "";
          if (u === k) pOk++;
        });
        totalCorrect += pOk;
        score += pOk * p.pointsPerQ;
        partBreakdown.push({ part: p.part, testId, correct: pOk, total: keys.length });
      }
      res.skills.reading = {
        label: "Đọc (Reading)",
        correct: totalCorrect,
        total: 35,
        score: Number(score.toFixed(2)),
        maxScore: 10,
        partBreakdown,
      };
    }

    if (ex.skills.includes("writing")) {
      let p1Ok = 0;
      ex.writingP1Items.forEach((item) => {
        if (checkWritingPart1Answer(ex.answers.writingP1[item.id] || "", item)) p1Ok++;
      });
      const p1Score = Number((p1Ok * 0.8).toFixed(2));
      const wc = countWords(ex.answers.writingLetter);
      res.skills.writing = {
        label: "Viết (Writing)",
        p1Correct: p1Ok,
        p1Total: 5,
        p1Score,
        letterWords: wc,
        letterTestId: ex.writingLetterTestId,
      };
    }

    return res;
  }

  function submitActiveExam() {
    const ex = appState.activeExam;
    if (!ex || ex.submitted) return;
    stopB1Audio();
    clearInterval(examTimerInterval);
    ex.submitted = true;
    ex.result = gradeExam(ex);

    // Save summary to exam history
    const scoreParts = [];
    if (ex.result.skills.listening) scoreParts.push(`Nghe ${ex.result.skills.listening.score}/10`);
    if (ex.result.skills.reading) scoreParts.push(`Đọc ${ex.result.skills.reading.score}/10`);
    if (ex.result.skills.writing) scoreParts.push(`Viết P1 ${ex.result.skills.writing.p1Score}/4`);

    const mixSummary = [];
    if (ex.skills.includes("listening")) {
      mixSummary.push("Nghe: " + [1, 2, 3, 4].map((p) => `P${p}-T${ex.listeningMap[p]}`).join(", "));
    }
    if (ex.skills.includes("reading")) {
      mixSummary.push("Đọc: " + [1, 2, 3, 4, 5].map((p) => `P${p}-T${ex.readingMap[p]}`).join(", "));
    }

    appState.examHistory.unshift({
      date: new Date().toLocaleString("vi-VN", { hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit" }),
      title: ex.title,
      scores: scoreParts.join(" · "),
      mix: mixSummary.join(" | "),
    });
    saveStore();

    renderExamMode();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function countAnsweredInExam(ex) {
    let done = 0;
    let total = 0;
    if (ex.skills.includes("listening")) {
      total += 25;
      for (let q = 1; q <= 25; q++) if (String(ex.answers.listening[q] || "").trim()) done++;
    }
    if (ex.skills.includes("reading")) {
      total += 35;
      for (let q = 1; q <= 35; q++) if (String(ex.answers.reading[q] || "").trim()) done++;
    }
    if (ex.skills.includes("writing")) {
      total += 6;
      for (const item of ex.writingP1Items) if (String(ex.answers.writingP1[item.id] || "").trim()) done++;
      if (countWords(ex.answers.writingLetter) >= 10) done++;
    }
    return { done, total };
  }

  function renderExamMode() {
    const ex = appState.activeExam;

    // Launcher screen when no active exam
    if (!ex) {
      stopB1Audio();
      viewB1.innerHTML = `
        <section class="b1-head">
          <span class="b1-eyebrow">Trộn Part ngẫu nhiên từ 10 Tests · Chuẩn cấu trúc ĐH Văn Hiến</span>
          <h2 class="b1-title">Phòng Thi Thử B1</h2>
          <p class="b1-desc">Mỗi lần bấm thi, hệ thống sẽ tự động trộn các Part từ những Test khác nhau (không trùng Test trong cùng kỹ năng), chấm điểm tự động thang 10 và hiển thị nguồn từng Part sau khi nộp bài.</p>
        </section>

        <div class="exam-cards">
          <article class="exam-card featured">
            <div>
              <span class="exam-card-tag">Đề thi thật 120 phút</span>
              <h3>Thi Full 3 Kỹ Năng</h3>
              <p>Mô phỏng trọn vẹn bài thi giấy: Nghe (4 Part trộn) + Đọc (5 Part trộn) + Viết (5 câu ngẫu nhiên &amp; 1 lá thư).</p>
              <ul class="exam-meta-list">
                <li>• Tổng thời gian: 120 phút</li>
                <li>• Điểm đạt: TB ≥ 5,0 · Không kỹ năng &lt; 3,0</li>
              </ul>
            </div>
            <button type="button" class="btn-primary" data-start-exam="full">Bắt đầu trộn đề Full</button>
          </article>

          <article class="exam-card">
            <div>
              <span class="exam-card-tag">Paper 1 · 30 phút</span>
              <h3>Thi Thử Nghe (Listening)</h3>
              <p>Trộn 4 Part từ 4 Test khác nhau (25 câu · 0,4đ/câu), có audio MP3 chuẩn từng Part và chấm tự động cả điền từ Part 3.</p>
              <ul class="exam-meta-list">
                <li>• Ví dụ: P1 (Test 3) + P2 (Test 8) + P3 (Test 1) + P4 (Test 6)</li>
              </ul>
            </div>
            <button type="button" class="btn-primary" data-start-exam="listening">Trộn đề thi Nghe</button>
          </article>

          <article class="exam-card">
            <div>
              <span class="exam-card-tag">Paper 2 · 60 phút</span>
              <h3>Thi Thử Đọc (Reading)</h3>
              <p>Trộn 5 Part từ 5 Test khác nhau (35 câu · thang 10đ chuẩn: Part 1 0,2đ/câu, Part 2–5 0,3đ/câu).</p>
              <ul class="exam-meta-list">
                <li>• Ví dụ: P1 (Test 5) + P2 (Test 2) + P3 (Test 9) + P4 (Test 1) + P5 (Test 7)</li>
              </ul>
            </div>
            <button type="button" class="btn-primary" data-start-exam="reading">Trộn đề thi Đọc</button>
          </article>

          <article class="exam-card">
            <div>
              <span class="exam-card-tag">Paper 3 · 30 phút</span>
              <h3>Thi Thử Viết (Writing)</h3>
              <p>Bốc ngẫu nhiên 5 câu từ bộ 30 câu viết lại câu (4đ, chấm tự động) + 1 đề lá thư bất kỳ (6đ, có đếm từ &amp; bài mẫu đối chiếu).</p>
              <ul class="exam-meta-list">
                <li>• Part 1: 0,8đ/câu · Part 2: 120–150 từ</li>
              </ul>
            </div>
            <button type="button" class="btn-primary" data-start-exam="writing">Trộn đề thi Viết</button>
          </article>
        </div>

        ${
          appState.examHistory.length > 0
            ? `
          <section class="history-box">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;">
              <h3>Lịch sử thi thử gần đây</h3>
              <button type="button" class="btn-outline" id="clearHistoryBtn" style="padding:5px 10px;font-size:12px;">Xóa lịch sử</button>
            </div>
            <div class="history-list">
              ${appState.examHistory
                .map(
                  (h) => `
                <div class="history-row">
                  <div>
                    <strong>${escapeHtml(h.title)}</strong>
                    <div class="history-meta">${escapeHtml(h.date)}${h.mix ? " · " + escapeHtml(h.mix) : ""}</div>
                  </div>
                  <span class="score-chip">${escapeHtml(h.scores)}</span>
                </div>
              `
                )
                .join("")}
            </div>
          </section>
        `
            : ""
        }
      `;

      viewB1.querySelectorAll("[data-start-exam]").forEach((btn) => {
        btn.addEventListener("click", () => startMixedExam(btn.dataset.startExam));
      });
      const clearBtn = viewB1.querySelector("#clearHistoryBtn");
      if (clearBtn) {
        clearBtn.addEventListener("click", () => {
          appState.examHistory = [];
          saveStore();
          renderExamMode();
        });
      }
      return;
    }

    // Active / Submitted Exam Screen
    const progress = countAnsweredInExam(ex);

    // Build Result Banner if submitted
    let resultHtml = "";
    if (ex.submitted && ex.result) {
      const blocks = [];
      const breakdownChips = [];

      if (ex.result.skills.listening) {
        const ls = ex.result.skills.listening;
        const pass = ls.score >= 5;
        const warn = ls.score < 3;
        blocks.push(`
          <div>
            <div class="b1-eyebrow">Nghe · Listening</div>
            <div class="result-score-big">${ls.score.toFixed(1)}<span style="font-size:16px;color:var(--ink-muted)">/10</span></div>
            <span class="result-verdict ${pass ? "pass" : "fail"}">${ls.correct}/${ls.total} câu đúng · ${pass ? "Đạt (≥ 5đ)" : warn ? "Dưới điểm liệt (< 3đ)" : "Cần ôn thêm"}</span>
          </div>
        `);
        ls.partBreakdown.forEach((b) => {
          breakdownChips.push(`
            <div class="mix-chip">
              <strong>Nghe Part ${b.part} → Test ${pad2(b.testId)}</strong>
              <span>Đúng ${b.correct}/${b.total} câu</span>
            </div>
          `);
        });
      }

      if (ex.result.skills.reading) {
        const rs = ex.result.skills.reading;
        const pass = rs.score >= 5;
        const warn = rs.score < 3;
        blocks.push(`
          <div>
            <div class="b1-eyebrow">Đọc · Reading</div>
            <div class="result-score-big">${rs.score.toFixed(1)}<span style="font-size:16px;color:var(--ink-muted)">/10</span></div>
            <span class="result-verdict ${pass ? "pass" : "fail"}">${rs.correct}/${rs.total} câu đúng · ${pass ? "Đạt (≥ 5đ)" : warn ? "Dưới điểm liệt (< 3đ)" : "Cần ôn thêm"}</span>
          </div>
        `);
        rs.partBreakdown.forEach((b) => {
          breakdownChips.push(`
            <div class="mix-chip">
              <strong>Đọc Part ${b.part} → Test ${pad2(b.testId)}</strong>
              <span>Đúng ${b.correct}/${b.total} câu</span>
            </div>
          `);
        });
      }

      if (ex.result.skills.writing) {
        const ws = ex.result.skills.writing;
        blocks.push(`
          <div>
            <div class="b1-eyebrow">Viết · Writing</div>
            <div class="result-score-big">${ws.p1Score.toFixed(1)}<span style="font-size:16px;color:var(--ink-muted)">/4 (P1)</span></div>
            <span class="result-verdict ${ws.p1Correct >= 3 ? "pass" : "fail"}">P1: ${ws.p1Correct}/5 câu đúng · Thư: ${ws.letterWords} từ</span>
          </div>
        `);
        breakdownChips.push(`
          <div class="mix-chip">
            <strong>Viết Part 2 → Thư Test ${pad2(ws.letterTestId)}</strong>
            <span>Mở tab Viết bên dưới để xem thư mẫu</span>
          </div>
        `);
      }

      resultHtml = `
        <section class="result-banner">
          <div class="result-top">
            ${blocks.join("")}
            <div style="display:flex;gap:8px;flex-wrap:wrap;">
              <button type="button" class="btn-accent" id="examRemixBtn">Trộn đề mới</button>
              <button type="button" class="btn-outline" id="examExitBtn">Về phòng thi</button>
            </div>
          </div>
          <div>
            <div class="b1-eyebrow" style="margin-bottom:8px;">Chi tiết các Part đã trộn trong đề này</div>
            <div class="mix-breakdown">${breakdownChips.join("")}</div>
          </div>
        </section>
      `;
    }

    // Skill switcher (for Full exam)
    const skillNames = { listening: "1. Nghe (25 câu)", reading: "2. Đọc (35 câu)", writing: "3. Viết (2 phần)" };
    const skillTabsHtml =
      ex.skills.length > 1
        ? `
      <div class="pill-strip" style="margin-bottom:10px;">
        ${ex.skills
          .map(
            (sk) =>
              `<button type="button" class="sel-pill ${ex.activeSkill === sk ? "active" : ""}" data-ex-skill="${sk}">${skillNames[sk]}</button>`
          )
          .join("")}
      </div>
    `
        : "";

    // Build Body for activeSkill
    let bodyHtml = "";
    if (ex.activeSkill === "listening") {
      const partMeta = B1.meta.listeningParts.find((p) => p.part === ex.activePart) || B1.meta.listeningParts[0];
      const testId = ex.listeningMap[partMeta.part];
      const test = getTestById(testId);
      const keys = test.listening[partMeta.part];
      const pages = test.listeningPages[partMeta.part];
      const audioSrc = test.listeningAudio[partMeta.part];
      const sourceLabel = ex.submitted ? ` · Nguồn: Test ${pad2(testId)}` : " · Đề trộn ngẫu nhiên";

      bodyHtml = `
        <div class="pill-strip" style="margin-bottom:14px;">
          ${B1.meta.listeningParts
            .map((p) => {
              const answeredAll = Array.from({ length: p.endQ - p.startQ + 1 }, (_, i) =>
                String(ex.answers.listening[p.startQ + i] || "").trim()
              ).every(Boolean);
              return `<button type="button" class="sel-pill ${p.part === partMeta.part ? "active" : ""} ${answeredAll ? "done-pill" : ""}" data-ex-part="${p.part}">Nghe ${p.name} (${p.startQ}–${p.endQ})</button>`;
            })
            .join("")}
        </div>

        <div class="b1-workspace">
          <div class="pages-col">
            ${renderAudioBarHtml(audioSrc, `Audio thi thử · Listening ${partMeta.name}${sourceLabel}`)}
            ${renderPagesHtml(pages, `Listening ${partMeta.name}${sourceLabel}`)}
          </div>

          <aside class="answer-panel">
            <div class="answer-panel-head">
              <div>
                <h3>Listening ${partMeta.name}${ex.submitted ? ` (Test ${pad2(testId)})` : ""}</h3>
                <p class="answer-panel-sub">${partMeta.desc}</p>
              </div>
            </div>
            <div class="q-list">
              ${buildQuestionListHtml({
                skill: "listening",
                partMeta,
                keys,
                getAnswer: (q) => ex.answers.listening[q] || "",
                showResult: ex.submitted,
                showKey: false,
                inputPrefix: "ex-l",
              })}
            </div>
            ${renderExamPartNav(4)}
          </aside>
        </div>
      `;
    } else if (ex.activeSkill === "reading") {
      stopB1Audio();
      const partMeta = B1.meta.readingParts.find((p) => p.part === ex.activePart) || B1.meta.readingParts[0];
      const testId = ex.readingMap[partMeta.part];
      const test = getTestById(testId);
      const keys = test.reading[partMeta.part];
      const pages = test.readingPages[partMeta.part];
      const sourceLabel = ex.submitted ? ` · Nguồn: Test ${pad2(testId)}` : " · Đề trộn ngẫu nhiên";

      bodyHtml = `
        <div class="pill-strip" style="margin-bottom:14px;">
          ${B1.meta.readingParts
            .map((p) => {
              const answeredAll = Array.from({ length: p.endQ - p.startQ + 1 }, (_, i) =>
                String(ex.answers.reading[p.startQ + i] || "").trim()
              ).every(Boolean);
              return `<button type="button" class="sel-pill ${p.part === partMeta.part ? "active" : ""} ${answeredAll ? "done-pill" : ""}" data-ex-part="${p.part}">Đọc ${p.name} (${p.startQ}–${p.endQ})</button>`;
            })
            .join("")}
        </div>

        <div class="b1-workspace">
          <div class="pages-col">
            ${renderPagesHtml(pages, `Reading ${partMeta.name}${sourceLabel}`)}
          </div>

          <aside class="answer-panel">
            <div class="answer-panel-head">
              <div>
                <h3>Reading ${partMeta.name}${ex.submitted ? ` (Test ${pad2(testId)})` : ""}</h3>
                <p class="answer-panel-sub">${partMeta.desc}</p>
              </div>
            </div>
            <div class="q-list">
              ${buildQuestionListHtml({
                skill: "reading",
                partMeta,
                keys,
                getAnswer: (q) => ex.answers.reading[q] || "",
                showResult: ex.submitted,
                showKey: false,
                inputPrefix: "ex-r",
              })}
            </div>
            ${renderExamPartNav(5)}
          </aside>
        </div>
      `;
    } else if (ex.activeSkill === "writing") {
      stopB1Audio();
      const letterTest = getTestById(ex.writingLetterTestId);
      const wc = countWords(ex.answers.writingLetter);
      const inRange = wc >= 120 && wc <= 150;

      bodyHtml = `
        <div class="w1-list" style="margin-bottom:22px;">
          <h3 style="margin:0;font-family:var(--font-serif);font-size:19px;">Part 1 · Viết lại 5 câu ngẫu nhiên (4 điểm)</h3>
          ${ex.writingP1Items
            .map((item, idx) => {
              const val = ex.answers.writingP1[item.id] || "";
              const ok = ex.submitted ? checkWritingPart1Answer(val, item) : null;
              return `
                <div class="w1-card ${ok === true ? "is-correct" : ok === false ? "is-wrong" : ""}">
                  <div class="w1-card-head">
                    <span class="w1-num">Câu ${idx + 1} / 5 ${ex.submitted ? `(Câu #${item.id} trong đề cương)` : ""}</span>
                    ${ok === true ? '<span class="w1-status ok">✓ +0,8đ</span>' : ok === false ? '<span class="w1-status bad">✕ 0đ</span>' : ""}
                  </div>
                  <p class="w1-orig">${escapeHtml(item.original)}</p>
                  <div class="w1-input-wrap">
                    <span class="w1-starter">${escapeHtml(item.starter)}</span>
                    <input
                      type="text"
                      class="w1-input"
                      data-ex-w1="${item.id}"
                      value="${escapeHtml(val)}"
                      ${ex.submitted ? "readonly" : ""}
                      placeholder="nhập phần tiếp theo..."
                      autocomplete="off"
                    />
                  </div>
                  ${
                    ex.submitted
                      ? `
                    <div class="w1-answer-box">
                      ${item.answers.map((a) => `<div class="w1-answer-line">→ ${escapeHtml(a)}</div>`).join("")}
                      <div class="w1-note"><strong>Công thức:</strong> ${escapeHtml(item.note)}</div>
                    </div>
                  `
                      : ""
                  }
                </div>
              `;
            })
            .join("")}
        </div>

        <h3 style="margin:0 0 12px;font-family:var(--font-serif);font-size:19px;">Part 2 · Viết lá thư 120–150 từ (6 điểm)${ex.submitted ? ` — Nguồn: Test ${pad2(letterTest.id)}` : ""}</h3>
        <div class="letter-grid">
          <div class="letter-box">
            <h4>Đề bài lá thư (Question 7)</h4>
            ${renderPagesHtml([letterTest.writing.promptPage], `Đề Writing Part 2${ex.submitted ? " · Test " + letterTest.id : ""}`)}
          </div>
          <div class="letter-box">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
              <h4>Bài làm của bạn</h4>
              <span class="word-counter ${inRange ? "in-range" : ""}" id="exLetterWc">${wc} từ ${inRange ? "· Đạt chuẩn!" : "(120–150 từ)"}</span>
            </div>
            <textarea
              class="letter-textarea"
              id="exLetterTa"
              ${ex.submitted ? "readonly" : ""}
              placeholder="Dear ...,&#10;&#10;Viết lá thư của bạn tại đây..."
            >${escapeHtml(ex.answers.writingLetter)}</textarea>
            ${
              ex.submitted
                ? `
              <div style="margin-top:8px;">
                <h4 style="margin-bottom:8px;">Đối chiếu lá thư mẫu · Test ${pad2(letterTest.id)}</h4>
                ${renderPagesHtml([letterTest.writing.sampleLetter], `Lá thư mẫu Test ${letterTest.id}`)}
              </div>
            `
                : ""
            }
          </div>
        </div>
      `;
    }

    viewB1.innerHTML = `
      ${
        !ex.submitted
          ? `
        <div class="exam-live-bar">
          <div class="exam-live-left">
            <span class="exam-timer ${ex.remainingSec <= 300 ? "low" : ""}" id="examTimerDisplay">${formatCountdown(ex.remainingSec)}</span>
            <div>
              <strong style="font-size:14px;">${escapeHtml(ex.title)}</strong>
              <div class="exam-progress-txt" id="examProgressTxt">Đã làm ${progress.done} / ${progress.total} câu</div>
            </div>
          </div>
          <div class="exam-live-actions">
            <button type="button" class="btn-outline" id="examExitBtn">Thoát</button>
            <button type="button" class="btn-accent" id="examSubmitBtn">Nộp bài &amp; Chấm điểm</button>
          </div>
        </div>
      `
          : ""
      }
      ${resultHtml}
      ${skillTabsHtml}
      ${bodyHtml}
    `;

    bindAudioBar(viewB1);
    bindLightboxFrames(viewB1);

    // Event handlers for active exam
    viewB1.querySelectorAll("[data-ex-skill]").forEach((btn) => {
      btn.addEventListener("click", () => {
        ex.activeSkill = btn.dataset.exSkill;
        ex.activePart = 1;
        renderExamMode();
      });
    });

    viewB1.querySelectorAll("[data-ex-part]").forEach((btn) => {
      btn.addEventListener("click", () => {
        ex.activePart = Number(btn.dataset.exPart);
        renderExamMode();
        window.scrollTo({ top: 0, behavior: "smooth" });
      });
    });

    const prevP = viewB1.querySelector("#exPrevPartBtn");
    if (prevP) {
      prevP.addEventListener("click", () => {
        ex.activePart = Math.max(1, ex.activePart - 1);
        renderExamMode();
        window.scrollTo({ top: 0, behavior: "smooth" });
      });
    }
    const nextP = viewB1.querySelector("#exNextPartBtn");
    if (nextP) {
      nextP.addEventListener("click", () => {
        const maxP = ex.activeSkill === "listening" ? 4 : 5;
        ex.activePart = Math.min(maxP, ex.activePart + 1);
        renderExamMode();
        window.scrollTo({ top: 0, behavior: "smooth" });
      });
    }

    if (!ex.submitted) {
      viewB1.querySelectorAll("[data-q-opt]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const qNum = Number(btn.dataset.qNum);
          if (ex.activeSkill === "listening") ex.answers.listening[qNum] = btn.dataset.val;
          else if (ex.activeSkill === "reading") ex.answers.reading[qNum] = btn.dataset.val;
          renderExamMode();
        });
      });

      viewB1.querySelectorAll("[data-q-input]").forEach((inp) => {
        inp.addEventListener("input", () => {
          const qNum = Number(inp.dataset.qNum);
          ex.answers.listening[qNum] = inp.value;
          const p = countAnsweredInExam(ex);
          const el = document.getElementById("examProgressTxt");
          if (el) el.textContent = `Đã làm ${p.done} / ${p.total} câu`;
        });
      });

      viewB1.querySelectorAll("[data-ex-w1]").forEach((inp) => {
        const id = Number(inp.dataset.exW1);
        inp.addEventListener("input", () => {
          ex.answers.writingP1[id] = inp.value;
          const p = countAnsweredInExam(ex);
          const el = document.getElementById("examProgressTxt");
          if (el) el.textContent = `Đã làm ${p.done} / ${p.total} câu`;
        });
      });

      const ta = viewB1.querySelector("#exLetterTa");
      if (ta) {
        const wcEl = viewB1.querySelector("#exLetterWc");
        ta.addEventListener("input", () => {
          ex.answers.writingLetter = ta.value;
          const c = countWords(ta.value);
          const ok = c >= 120 && c <= 150;
          if (wcEl) {
            wcEl.textContent = `${c} từ ${ok ? "· Đạt chuẩn!" : "(120–150 từ)"}`;
            wcEl.classList.toggle("in-range", ok);
          }
          const p = countAnsweredInExam(ex);
          const el = document.getElementById("examProgressTxt");
          if (el) el.textContent = `Đã làm ${p.done} / ${p.total} câu`;
        });
      }

      viewB1.querySelector("#examSubmitBtn").addEventListener("click", submitActiveExam);
    }

    const exitBtn = viewB1.querySelector("#examExitBtn");
    if (exitBtn) {
      exitBtn.addEventListener("click", () => {
        stopB1Audio();
        clearInterval(examTimerInterval);
        appState.activeExam = null;
        renderExamMode();
      });
    }

    const remixBtn = viewB1.querySelector("#examRemixBtn");
    if (remixBtn) {
      remixBtn.addEventListener("click", () => startMixedExam(ex.type));
    }
  }

  function renderExamPartNav(maxPart) {
    const cur = appState.activeExam?.activePart || 1;
    return `
      <div class="panel-actions">
        <button type="button" class="btn-outline" id="exPrevPartBtn" ${cur <= 1 ? "disabled" : ""}>← Part trước</button>
        <button type="button" class="btn-outline" id="exNextPartBtn" ${cur >= maxPart ? "disabled" : ""}>Part sau →</button>
      </div>
    `;
  }

  // ============================================================
  // MODE SWITCHER
  // ============================================================
  function switchMode(mode) {
    appState.mode = mode;
    saveStore();

    modeNav.querySelectorAll(".mode-tab").forEach((tab) => {
      tab.classList.toggle("active", tab.dataset.mode === mode);
    });

    const isSpeaking = mode === "speaking";
    viewSpeaking.hidden = !isSpeaking;
    topicStrip.hidden = !isSpeaking;
    topicListBtn.hidden = !isSpeaking;
    viewB1.hidden = isSpeaking;

    if (isSpeaking) {
      stopB1Audio();
    } else {
      window.SPEAKING_CONTROLLER?.pause?.();
      if (mode === "exam") renderExamMode();
      else if (mode === "reading") renderReadingStudy();
      else if (mode === "listening") renderListeningStudy();
      else if (mode === "writing") renderWritingStudy();
    }
  }

  modeNav.addEventListener("click", (e) => {
    const tab = e.target.closest(".mode-tab");
    if (!tab) return;
    switchMode(tab.dataset.mode);
  });

  // Boot initial tab
  switchMode(appState.mode);
})();
