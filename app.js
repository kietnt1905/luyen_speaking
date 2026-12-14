(() => {
  const DATA = window.SPEAKING_DATA;
  if (!DATA || !Array.isArray(DATA.topics) || DATA.topics.length === 0) {
    document.getElementById("topicQuestion").textContent =
      "Chưa tải được dữ liệu bài học. Vui lòng tải lại trang.";
    return;
  }

  const STORAGE_KEY = "kiet_speaking_state_v1";
  const LOOP_MODES = [
    { id: "off", label: "Tắt lặp" },
    { id: "sentence", label: "Lặp câu" },
    { id: "topic", label: "Lặp bài" },
    { id: "auto-next", label: "Tự chuyển" },
  ];

  // Load saved state
  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) return JSON.parse(raw);
    } catch (_) {}
    return {};
  }

  const saved = loadState();
  const state = {
    topicIndex: Math.min(Math.max(saved.topicIndex ?? 0, 0), DATA.topics.length - 1),
    voice: saved.voice === "uk" ? "uk" : "us",
    rate: clamp(Number(saved.rate) || 1, 0.5, 2.0),
    fontSize: clamp(Number(saved.fontSize) || 18, 14, 26),
    theme: saved.theme || (window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"),
    blurred: Boolean(saved.blurred),
    autoScroll: saved.autoScroll !== undefined ? Boolean(saved.autoScroll) : true,
    loopMode: LOOP_MODES.some((m) => m.id === saved.loopMode) ? saved.loopMode : "off",
    doneIds: Array.isArray(saved.doneIds) ? saved.doneIds : [],
    activeSentenceIdx: -1,
    lockedSentenceIdx: 0,
    isSeeking: false,
  };

  function saveState() {
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          topicIndex: state.topicIndex,
          voice: state.voice,
          rate: state.rate,
          fontSize: state.fontSize,
          theme: state.theme,
          blurred: state.blurred,
          autoScroll: state.autoScroll,
          loopMode: state.loopMode,
          doneIds: state.doneIds,
        })
      );
    } catch (_) {}
  }

  function clamp(val, min, max) {
    return Math.min(Math.max(val, min), max);
  }

  function formatTime(sec) {
    if (!Number.isFinite(sec) || sec < 0) return "0:00";
    const total = Math.floor(sec);
    const m = Math.floor(total / 60);
    const s = total % 60;
    return `${m}:${s < 10 ? "0" : ""}${s}`;
  }

  // DOM References
  const audio = document.getElementById("audioPlayer");
  const topicStrip = document.getElementById("topicStrip");
  const progressSummary = document.getElementById("progressSummary");
  const topicNumberBadge = document.getElementById("topicNumberBadge");
  const topicQuestion = document.getElementById("topicQuestion");
  const doneToggleBtn = document.getElementById("doneToggleBtn");
  const voiceSwitch = document.getElementById("voiceSwitch");
  const blurToggleBtn = document.getElementById("blurToggleBtn");
  const blurToggleLabel = document.getElementById("blurToggleLabel");
  const helperHint = document.getElementById("helperHint");
  const fontDownBtn = document.getElementById("fontDownBtn");
  const fontUpBtn = document.getElementById("fontUpBtn");
  const transcriptEl = document.getElementById("transcript");
  const prevTopicBtn = document.getElementById("prevTopicBtn");
  const nextTopicBtn = document.getElementById("nextTopicBtn");

  const seekSlider = document.getElementById("seekSlider");
  const currentTimeLabel = document.getElementById("currentTimeLabel");
  const durationLabel = document.getElementById("durationLabel");
  const playPauseBtn = document.getElementById("playPauseBtn");
  const rewindBtn = document.getElementById("rewindBtn");
  const forwardBtn = document.getElementById("forwardBtn");
  const prevSentenceBtn = document.getElementById("prevSentenceBtn");
  const nextSentenceBtn = document.getElementById("nextSentenceBtn");
  const loopModeBtn = document.getElementById("loopModeBtn");
  const loopModeLabel = document.getElementById("loopModeLabel");
  const autoScrollBtn = document.getElementById("autoScrollBtn");

  const speedValueBadge = document.getElementById("speedValueBadge");
  const speedPresets = document.getElementById("speedPresets");
  const speedDownBtn = document.getElementById("speedDownBtn");
  const speedUpBtn = document.getElementById("speedUpBtn");

  const themeToggleBtn = document.getElementById("themeToggleBtn");
  const topicListBtn = document.getElementById("topicListBtn");
  const sheetBackdrop = document.getElementById("sheetBackdrop");
  const topicSheet = document.getElementById("topicSheet");
  const closeSheetBtn = document.getElementById("closeSheetBtn");
  const sheetList = document.getElementById("sheetList");

  let flatSentences = [];
  let sentenceNodes = [];
  let segmentNodes = [];
  let rafId = null;

  function currentTopic() {
    return DATA.topics[state.topicIndex];
  }

  function applyTheme() {
    document.documentElement.setAttribute("data-theme", state.theme);
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute("content", state.theme === "dark" ? "#0b1120" : "#2563eb");
    }
  }

  function applyFontSize() {
    document.documentElement.style.setProperty("--font-size-reading", `${state.fontSize}px`);
  }

  function applyBlurUI() {
    transcriptEl.classList.toggle("is-blurred", state.blurred);
    blurToggleBtn.classList.toggle("active", state.blurred);
    blurToggleBtn.setAttribute("aria-pressed", String(state.blurred));
    blurToggleLabel.textContent = state.blurred ? "Hiện chữ" : "Ẩn chữ";
    helperHint.textContent = state.blurred
      ? "Đang ẩn chữ để luyện nghe. Chạm vào câu bị mờ để xem & nghe lại câu đó."
      : "Chạm vào bất kỳ câu nào để nghe lại ngay câu đó.";
  }

  function applySpeedUI() {
    audio.playbackRate = state.rate;
    audio.defaultPlaybackRate = state.rate;
    if ("preservesPitch" in audio) audio.preservesPitch = true;
    if ("webkitPreservesPitch" in audio) audio.webkitPreservesPitch = true;

    speedValueBadge.textContent = `${state.rate.toFixed(2)}x`;
    speedPresets.querySelectorAll(".speed-pill").forEach((btn) => {
      const r = Number(btn.dataset.rate);
      btn.classList.toggle("active", Math.abs(r - state.rate) < 0.005);
    });
  }

  function applyLoopUI() {
    const mode = LOOP_MODES.find((m) => m.id === state.loopMode) || LOOP_MODES[0];
    loopModeLabel.textContent = mode.label;
    loopModeBtn.classList.toggle("active", mode.id !== "off");
  }

  function applyAutoScrollUI() {
    autoScrollBtn.classList.toggle("active", state.autoScroll);
    autoScrollBtn.setAttribute("aria-pressed", String(state.autoScroll));
  }

  function applyVoiceUI() {
    voiceSwitch.querySelectorAll(".voice-btn").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.voice === state.voice);
    });
  }

  function updateProgressSummary() {
    progressSummary.textContent = `${state.doneIds.length} / ${DATA.topics.length} chủ đề đã luyện`;
  }

  function renderTopicStrip() {
    topicStrip.innerHTML = "";
    DATA.topics.forEach((topic, idx) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "topic-tab" + (idx === state.topicIndex ? " active" : "");
      const isDone = state.doneIds.includes(topic.id);
      btn.innerHTML = `<span>Topic ${topic.id}</span>${isDone ? '<span class="tab-check" aria-label="Đã luyện">✓</span>' : ""}`;
      btn.addEventListener("click", () => selectTopic(idx, false));
      topicStrip.appendChild(btn);
    });

    const activeTab = topicStrip.children[state.topicIndex];
    if (activeTab) {
      activeTab.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" });
    }
  }

  function renderSheetList() {
    sheetList.innerHTML = "";
    DATA.topics.forEach((topic, idx) => {
      const isDone = state.doneIds.includes(topic.id);
      const dur = topic.duration?.[state.voice] || 0;
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "sheet-item" + (idx === state.topicIndex ? " active" : "");
      btn.innerHTML = `
        <span class="sheet-num">${topic.id}</span>
        <div class="sheet-info">
          <div class="sheet-title">${topic.title.replace(/^Topic \d+:\s*/i, "")}</div>
          <div class="sheet-meta">
            <span>${formatTime(dur)}</span>
            ${isDone ? '<span class="sheet-done-pill">✓ Đã luyện</span>' : ""}
          </div>
        </div>
      `;
      btn.addEventListener("click", () => {
        closeSheet();
        selectTopic(idx, false);
      });
      sheetList.appendChild(btn);
    });
  }

  function renderDoneButton() {
    const topic = currentTopic();
    const isDone = state.doneIds.includes(topic.id);
    doneToggleBtn.classList.toggle("is-done", isDone);
    doneToggleBtn.setAttribute("aria-pressed", String(isDone));
    doneToggleBtn.querySelector("span").textContent = isDone ? "Đã luyện xong" : "Đánh dấu đã luyện";
  }

  function renderTranscript() {
    const topic = currentTopic();
    topicNumberBadge.textContent = `Topic ${topic.id} / ${DATA.topics.length}`;
    topicQuestion.textContent = topic.title.replace(/^Topic \d+:\s*/i, "");
    renderDoneButton();

    prevTopicBtn.disabled = state.topicIndex === 0;
    nextTopicBtn.disabled = state.topicIndex === DATA.topics.length - 1;

    transcriptEl.innerHTML = "";
    flatSentences = [];
    sentenceNodes = [];
    segmentNodes = [];

    topic.segments.forEach((seg, segIdx) => {
      const block = document.createElement("section");
      block.className = `segment-block ${seg.type}`;
      block.dataset.segmentIndex = String(segIdx);

      let contentContainer = block;
      if (seg.type === "point") {
        const badge = document.createElement("div");
        badge.className = "point-badge";
        badge.textContent = seg.label || String(segIdx);
        block.appendChild(badge);

        const bodyWrap = document.createElement("div");
        block.appendChild(bodyWrap);
        contentContainer = bodyWrap;
      } else {
        const tag = document.createElement("div");
        tag.className = "segment-label-tag";
        tag.textContent = seg.type === "intro" ? "Mở bài · Introduction" : "Kết bài · Conclusion";
        block.appendChild(tag);
      }

      const p = document.createElement("p");
      p.className = "segment-text";

      seg.sentences.forEach((sent, idxInSeg) => {
        const flatIdx = flatSentences.length;
        flatSentences.push({ ...sent, flatIdx, segIdx });

        const span = document.createElement("span");
        span.className = "sentence-span";
        span.dataset.sentenceIndex = String(flatIdx);
        span.setAttribute("role", "button");
        span.setAttribute("tabindex", "0");
        span.innerHTML = sent.html;
        span.addEventListener("keydown", (e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            if (state.blurred) span.classList.add("revealed");
            playSentence(flatIdx, true);
          }
        });

        p.appendChild(span);
        if (idxInSeg < seg.sentences.length - 1) {
          p.appendChild(document.createTextNode(" "));
        }
        sentenceNodes.push(span);
      });

      contentContainer.appendChild(p);
      transcriptEl.appendChild(block);
      segmentNodes.push(block);
    });

    state.activeSentenceIdx = -1;
    state.lockedSentenceIdx = 0;
  }

  function loadAudioForCurrentTopic({ autoplay = false, startAtSentence = null } = {}) {
    const topic = currentTopic();
    const src = topic.audio[state.voice];
    const expectedDur = topic.duration?.[state.voice] || 0;

    pendingSeekTime = null;
    audio.pause();
    audio.src = src;
    audio.load();
    applySpeedUI();

    currentTimeLabel.textContent = "0:00";
    durationLabel.textContent = formatTime(expectedDur);
    seekSlider.max = expectedDur > 0 ? String(expectedDur) : "100";
    seekSlider.value = "0";
    updatePlayButton(false);

    const jumpAfterReady = () => {
      if (startAtSentence !== null && flatSentences[startAtSentence]) {
        const timing = flatSentences[startAtSentence].timings[state.voice];
        if (timing) {
          audio.currentTime = timing.start;
          state.lockedSentenceIdx = startAtSentence;
          highlightSentence(startAtSentence, false);
        }
      }
      applySpeedUI();
      if (autoplay) {
        audio.play().catch(() => {});
      }
    };

    if (startAtSentence !== null || autoplay) {
      audio.addEventListener("loadedmetadata", jumpAfterReady, { once: true });
    }

    updateMediaSession();
  }

  function selectTopic(idx, autoplay = false) {
    state.topicIndex = clamp(idx, 0, DATA.topics.length - 1);
    saveState();
    renderTopicStrip();
    renderTranscript();
    loadAudioForCurrentTopic({ autoplay });
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function findSentenceAtTime(t) {
    if (flatSentences.length === 0) return -1;
    for (let i = 0; i < flatSentences.length; i++) {
      const timing = flatSentences[i].timings[state.voice];
      if (!timing) continue;
      if (t >= timing.start - 0.04 && t <= timing.end + 0.08) {
        return i;
      }
    }
    // If inside a pause gap between sentences, keep the sentence we're approaching or just finished
    for (let i = flatSentences.length - 1; i >= 0; i--) {
      const timing = flatSentences[i].timings[state.voice];
      if (timing && t >= timing.start) return i;
    }
    return 0;
  }

  function highlightSentence(idx, allowScroll = true) {
    if (idx === state.activeSentenceIdx) return;

    if (state.activeSentenceIdx >= 0 && sentenceNodes[state.activeSentenceIdx]) {
      sentenceNodes[state.activeSentenceIdx].classList.remove("active");
    }
    segmentNodes.forEach((node) => node.classList.remove("active-segment"));

    state.activeSentenceIdx = idx;
    if (idx >= 0 && sentenceNodes[idx]) {
      const span = sentenceNodes[idx];
      span.classList.add("active");
      const segIdx = flatSentences[idx].segIdx;
      if (segmentNodes[segIdx]) {
        segmentNodes[segIdx].classList.add("active-segment");
      }
      if (allowScroll && state.autoScroll) {
        span.scrollIntoView({ behavior: "smooth", block: "center" });
      }
    }
  }

  let pendingSeekTime = null;
  let pendingAutoPlay = false;

  function seekAudioSafely(targetTime, autoplayAfter = false) {
    const safeTime = Math.max(0, Number(targetTime) || 0);
    if (audio.readyState >= 1) {
      pendingSeekTime = null;
      pendingAutoPlay = false;
      audio.currentTime = safeTime;
      if (autoplayAfter) {
        audio.play().catch(() => {});
      }
    } else {
      pendingSeekTime = safeTime;
      pendingAutoPlay = autoplayAfter;
      if (autoplayAfter) {
        audio.play().catch(() => {});
      }
    }
  }

  function playSentence(idx, forcePlay = true) {
    if (!flatSentences[idx]) return;
    const timing = flatSentences[idx].timings[state.voice];
    if (!timing) return;

    state.lockedSentenceIdx = idx;
    highlightSentence(idx, true);
    applySpeedUI();

    // Update slider immediately for crisp visual feedback
    currentTimeLabel.textContent = formatTime(timing.start);
    seekSlider.value = String(timing.start);

    seekAudioSafely(timing.start, forcePlay);
  }

  function updateSeekDisplay() {
    const dur = Number.isFinite(audio.duration) && audio.duration > 0
      ? audio.duration
      : currentTopic().duration?.[state.voice] || 0;
    const cur = audio.currentTime || 0;

    if (!state.isSeeking) {
      seekSlider.max = dur > 0 ? String(dur) : "100";
      seekSlider.value = String(Math.min(cur, dur || cur));
    }
    currentTimeLabel.textContent = formatTime(cur);
    if (dur > 0) durationLabel.textContent = formatTime(dur);
  }

  function updatePlayButton(isPlaying) {
    playPauseBtn.classList.toggle("is-playing", isPlaying);
    playPauseBtn.setAttribute("aria-label", isPlaying ? "Tạm dừng" : "Phát");
  }

  function syncLoopFrame() {
    if (!audio.paused && !audio.ended) {
      if (!audio.seeking && pendingSeekTime === null) {
        const t = audio.currentTime;

        // Sentence loop check
        if (state.loopMode === "sentence") {
          const locked = flatSentences[state.lockedSentenceIdx];
          const timing = locked?.timings[state.voice];
          if (timing && t >= timing.end + 0.06) {
            audio.currentTime = timing.start;
          }
        }

        const idx = findSentenceAtTime(audio.currentTime);
        if (state.loopMode !== "sentence" && idx >= 0) {
          state.lockedSentenceIdx = idx;
        }
        highlightSentence(idx, true);
        updateSeekDisplay();
      }

      rafId = requestAnimationFrame(syncLoopFrame);
    } else {
      rafId = null;
    }
  }

  function startSyncLoop() {
    if (rafId === null) {
      rafId = requestAnimationFrame(syncLoopFrame);
    }
  }

  function stopSyncLoop() {
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
  }

  function togglePlay() {
    if (audio.paused) {
      applySpeedUI();
      if (state.activeSentenceIdx < 0) {
        state.lockedSentenceIdx = 0;
      }
      audio.play().catch(() => {});
    } else {
      audio.pause();
    }
  }

  function setRate(nextRate) {
    state.rate = clamp(Math.round(nextRate * 20) / 20, 0.5, 2.0);
    applySpeedUI();
    saveState();
  }

  function openSheet() {
    renderSheetList();
    sheetBackdrop.hidden = false;
    topicSheet.hidden = false;
  }

  function closeSheet() {
    sheetBackdrop.hidden = true;
    topicSheet.hidden = true;
  }

  function updateMediaSession() {
    if (!("mediaSession" in navigator)) return;
    const topic = currentTopic();
    navigator.mediaSession.metadata = new MediaMetadata({
      title: topic.title,
      artist: state.voice === "us" ? "US English (Andrew)" : "UK English (Sonia)",
      album: "Luyện Nghe Speaking - Kiet",
    });
    navigator.mediaSession.setActionHandler("play", () => audio.play().catch(() => {}));
    navigator.mediaSession.setActionHandler("pause", () => audio.pause());
    navigator.mediaSession.setActionHandler("seekbackward", () => {
      audio.currentTime = Math.max(0, audio.currentTime - 5);
    });
    navigator.mediaSession.setActionHandler("seekforward", () => {
      audio.currentTime = Math.min(audio.duration || 0, audio.currentTime + 5);
    });
    navigator.mediaSession.setActionHandler("previoustrack", () => {
      if (state.topicIndex > 0) selectTopic(state.topicIndex - 1, true);
    });
    navigator.mediaSession.setActionHandler("nexttrack", () => {
      if (state.topicIndex < DATA.topics.length - 1) selectTopic(state.topicIndex + 1, true);
    });
  }

  // Audio Events
  audio.addEventListener("loadedmetadata", () => {
    if (pendingSeekTime !== null) {
      const t = pendingSeekTime;
      const shouldPlay = pendingAutoPlay;
      pendingSeekTime = null;
      pendingAutoPlay = false;
      audio.currentTime = t;
      if (shouldPlay && audio.paused) {
        audio.play().catch(() => {});
      }
    }
    applySpeedUI();
    updateSeekDisplay();
  });

  audio.addEventListener("play", () => {
    updatePlayButton(true);
    startSyncLoop();
  });

  audio.addEventListener("pause", () => {
    updatePlayButton(false);
    stopSyncLoop();
    updateSeekDisplay();
  });

  audio.addEventListener("ended", () => {
    stopSyncLoop();
    if (state.loopMode === "sentence") {
      playSentence(state.lockedSentenceIdx, true);
      return;
    }
    if (state.loopMode === "topic") {
      audio.currentTime = 0;
      audio.play().catch(() => {});
      return;
    }
    if (state.loopMode === "auto-next" && state.topicIndex < DATA.topics.length - 1) {
      selectTopic(state.topicIndex + 1, true);
      return;
    }
    updatePlayButton(false);
  });

  audio.addEventListener("timeupdate", () => {
    if (audio.paused && !audio.seeking && pendingSeekTime === null) {
      updateSeekDisplay();
      const idx = findSentenceAtTime(audio.currentTime);
      if (idx >= 0) highlightSentence(idx, false);
    }
  });

  // Event delegation for clicking any sentence in transcript
  transcriptEl.addEventListener("click", (e) => {
    const span = e.target.closest(".sentence-span");
    if (!span) return;
    const flatIdx = Number(span.dataset.sentenceIndex);
    if (!Number.isFinite(flatIdx)) return;
    if (state.blurred) {
      span.classList.add("revealed");
    }
    playSentence(flatIdx, true);
  });

  // UI Event Listeners
  playPauseBtn.addEventListener("click", togglePlay);

  rewindBtn.addEventListener("click", () => {
    audio.currentTime = Math.max(0, audio.currentTime - 5);
    const idx = findSentenceAtTime(audio.currentTime);
    if (idx >= 0) {
      state.lockedSentenceIdx = idx;
      highlightSentence(idx, true);
    }
    updateSeekDisplay();
  });

  forwardBtn.addEventListener("click", () => {
    const dur = Number.isFinite(audio.duration) ? audio.duration : currentTopic().duration?.[state.voice] || 0;
    audio.currentTime = Math.min(dur, audio.currentTime + 5);
    const idx = findSentenceAtTime(audio.currentTime);
    if (idx >= 0) {
      state.lockedSentenceIdx = idx;
      highlightSentence(idx, true);
    }
    updateSeekDisplay();
  });

  prevSentenceBtn.addEventListener("click", () => {
    const cur = state.activeSentenceIdx >= 0 ? state.activeSentenceIdx : state.lockedSentenceIdx;
    const target = Math.max(0, cur - 1);
    playSentence(target, !audio.paused);
  });

  nextSentenceBtn.addEventListener("click", () => {
    const cur = state.activeSentenceIdx >= 0 ? state.activeSentenceIdx : state.lockedSentenceIdx;
    const target = Math.min(flatSentences.length - 1, cur + 1);
    playSentence(target, !audio.paused);
  });

  seekSlider.addEventListener("input", () => {
    state.isSeeking = true;
    currentTimeLabel.textContent = formatTime(Number(seekSlider.value));
  });

  seekSlider.addEventListener("change", () => {
    const target = Number(seekSlider.value);
    audio.currentTime = target;
    state.isSeeking = false;
    const idx = findSentenceAtTime(target);
    if (idx >= 0) {
      state.lockedSentenceIdx = idx;
      highlightSentence(idx, true);
    }
    updateSeekDisplay();
  });

  loopModeBtn.addEventListener("click", () => {
    const curIdx = LOOP_MODES.findIndex((m) => m.id === state.loopMode);
    const next = LOOP_MODES[(curIdx + 1) % LOOP_MODES.length];
    state.loopMode = next.id;
    if (state.loopMode === "sentence") {
      state.lockedSentenceIdx = state.activeSentenceIdx >= 0 ? state.activeSentenceIdx : 0;
    }
    applyLoopUI();
    saveState();
  });

  autoScrollBtn.addEventListener("click", () => {
    state.autoScroll = !state.autoScroll;
    applyAutoScrollUI();
    saveState();
  });

  speedPresets.addEventListener("click", (e) => {
    const btn = e.target.closest(".speed-pill");
    if (!btn) return;
    setRate(Number(btn.dataset.rate));
  });

  speedDownBtn.addEventListener("click", () => setRate(state.rate - 0.05));
  speedUpBtn.addEventListener("click", () => setRate(state.rate + 0.05));

  voiceSwitch.addEventListener("click", (e) => {
    const btn = e.target.closest(".voice-btn");
    if (!btn || btn.dataset.voice === state.voice) return;
    const wasPlaying = !audio.paused;
    const keepSentence = state.activeSentenceIdx >= 0 ? state.activeSentenceIdx : 0;
    state.voice = btn.dataset.voice;
    applyVoiceUI();
    saveState();
    loadAudioForCurrentTopic({ autoplay: wasPlaying, startAtSentence: keepSentence });
  });

  blurToggleBtn.addEventListener("click", () => {
    state.blurred = !state.blurred;
    sentenceNodes.forEach((n) => n.classList.remove("revealed"));
    applyBlurUI();
    saveState();
  });

  fontDownBtn.addEventListener("click", () => {
    state.fontSize = clamp(state.fontSize - 1, 14, 26);
    applyFontSize();
    saveState();
  });

  fontUpBtn.addEventListener("click", () => {
    state.fontSize = clamp(state.fontSize + 1, 14, 26);
    applyFontSize();
    saveState();
  });

  doneToggleBtn.addEventListener("click", () => {
    const id = currentTopic().id;
    const idx = state.doneIds.indexOf(id);
    if (idx >= 0) {
      state.doneIds.splice(idx, 1);
    } else {
      state.doneIds.push(id);
    }
    saveState();
    renderDoneButton();
    renderTopicStrip();
    updateProgressSummary();
  });

  prevTopicBtn.addEventListener("click", () => {
    if (state.topicIndex > 0) selectTopic(state.topicIndex - 1, false);
  });

  nextTopicBtn.addEventListener("click", () => {
    if (state.topicIndex < DATA.topics.length - 1) selectTopic(state.topicIndex + 1, false);
  });

  themeToggleBtn.addEventListener("click", () => {
    state.theme = state.theme === "dark" ? "light" : "dark";
    applyTheme();
    saveState();
  });

  topicListBtn.addEventListener("click", openSheet);
  closeSheetBtn.addEventListener("click", closeSheet);
  sheetBackdrop.addEventListener("click", closeSheet);

  // Desktop keyboard shortcuts
  window.addEventListener("keydown", (e) => {
    if (e.target && (e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA")) return;
    if (e.code === "Space") {
      e.preventDefault();
      togglePlay();
    } else if (e.code === "ArrowLeft") {
      e.preventDefault();
      rewindBtn.click();
    } else if (e.code === "ArrowRight") {
      e.preventDefault();
      forwardBtn.click();
    } else if (e.key === "[") {
      setRate(state.rate - 0.05);
    } else if (e.key === "]") {
      setRate(state.rate + 0.05);
    } else if (e.key === "Escape" && !topicSheet.hidden) {
      closeSheet();
    }
  });

  // Initial Render
  applyTheme();
  applyFontSize();
  applyBlurUI();
  applySpeedUI();
  applyLoopUI();
  applyAutoScrollUI();
  applyVoiceUI();
  updateProgressSummary();
  renderTopicStrip();
  renderTranscript();
  loadAudioForCurrentTopic({ autoplay: false });
})();
