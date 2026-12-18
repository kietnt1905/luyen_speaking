(() => {
  const DATA = window.SPEAKING_DATA;
  if (!DATA || !Array.isArray(DATA.topics) || DATA.topics.length === 0) {
    document.getElementById("topicQuestion").textContent =
      "Chưa tải được dữ liệu bài học. Vui lòng tải lại trang.";
    return;
  }

  const STORAGE_KEY = "kiet_speaking_state_v2";
  const VALID_VOICES = (DATA.voices || []).map((v) => v.id);
  const DEFAULT_VOICE = VALID_VOICES[0] || "andrew";

  const LOOP_MODES = [
    { id: "off", label: "Tắt lặp" },
    { id: "sentence", label: "Lặp câu" },
    { id: "topic", label: "Lặp bài" },
    { id: "auto-next", label: "Tự chuyển" },
  ];

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY) || localStorage.getItem("kiet_speaking_state_v1");
      if (raw) return JSON.parse(raw);
    } catch (_) {}
    return {};
  }

  function clamp(val, min, max) {
    return Math.min(Math.max(val, min), max);
  }

  function pad2(n) {
    return n < 10 ? `0${n}` : String(n);
  }

  function formatTime(sec) {
    if (!Number.isFinite(sec) || sec < 0) return "0:00";
    const total = Math.floor(sec);
    const m = Math.floor(total / 60);
    const s = total % 60;
    return `${m}:${s < 10 ? "0" : ""}${s}`;
  }

  const saved = loadState();
  const initialVoice = VALID_VOICES.includes(saved.voice) ? saved.voice : DEFAULT_VOICE;

  const state = {
    topicIndex: Math.min(Math.max(saved.topicIndex ?? 0, 0), DATA.topics.length - 1),
    voice: initialVoice,
    rate: clamp(Number(saved.rate) || 1, 0.5, 2.0),
    fontSize: clamp(Number(saved.fontSize) || 18, 15, 26),
    theme: saved.theme || (window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"),
    showVi: saved.showVi !== undefined ? Boolean(saved.showVi) : true,
    blurred: Boolean(saved.blurred),
    autoScroll: saved.autoScroll !== undefined ? Boolean(saved.autoScroll) : true,
    loopMode: LOOP_MODES.some((m) => m.id === saved.loopMode) ? saved.loopMode : "off",
    doneIds: Array.isArray(saved.doneIds) ? saved.doneIds : [],
    activeSentenceIdx: -1,
    activeWordIdx: -1,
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
          showVi: state.showVi,
          blurred: state.blurred,
          autoScroll: state.autoScroll,
          loopMode: state.loopMode,
          doneIds: state.doneIds,
        })
      );
    } catch (_) {}
  }

  // DOM References
  const audio = document.getElementById("audioPlayer");
  const topicStrip = document.getElementById("topicStrip");
  const progressSummary = document.getElementById("progressSummary");
  const topicNumberBadge = document.getElementById("topicNumberBadge");
  const topicQuestion = document.getElementById("topicQuestion");
  const topicQuestionVi = document.getElementById("topicQuestionVi");
  const doneToggleBtn = document.getElementById("doneToggleBtn");
  const voiceSwitch = document.getElementById("voiceSwitch");
  const viToggleBtn = document.getElementById("viToggleBtn");
  const blurToggleBtn = document.getElementById("blurToggleBtn");
  const blurToggleLabel = document.getElementById("blurToggleLabel");
  const helperHint = document.getElementById("helperHint");
  const fontDownBtn = document.getElementById("fontDownBtn");
  const fontUpBtn = document.getElementById("fontUpBtn");
  const transcriptEl = document.getElementById("transcript");
  const prevTopicBtn = document.getElementById("prevTopicBtn");
  const nextTopicBtn = document.getElementById("nextTopicBtn");
  const prevTopicLabel = document.getElementById("prevTopicLabel");
  const nextTopicLabel = document.getElementById("nextTopicLabel");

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
  let flatWords = [];
  let sentenceNodes = [];
  let wordNodes = [];
  let segmentNodes = [];
  let rafId = null;
  let pendingSeekTime = null;
  let pendingAutoPlay = false;

  function currentTopic() {
    return DATA.topics[state.topicIndex];
  }

  function getWordTiming(word) {
    const pair = word?.t?.[state.voice];
    if (Array.isArray(pair) && pair.length >= 2) {
      return { start: pair[0], end: pair[1] };
    }
    return null;
  }

  function applyTheme() {
    document.documentElement.setAttribute("data-theme", state.theme);
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute("content", state.theme === "dark" ? "#141210" : "#fbf8f3");
    }
  }

  function applyFontSize() {
    document.documentElement.style.setProperty("--font-size-reading", `${state.fontSize}px`);
  }

  function applyViUI() {
    transcriptEl.classList.toggle("hide-vi", !state.showVi);
    topicQuestionVi.hidden = !state.showVi || !currentTopic().titleVi;
    viToggleBtn.classList.toggle("active", state.showVi);
    viToggleBtn.setAttribute("aria-pressed", String(state.showVi));
  }

  function applyBlurUI() {
    transcriptEl.classList.toggle("is-blurred", state.blurred);
    blurToggleBtn.classList.toggle("active", state.blurred);
    blurToggleBtn.setAttribute("aria-pressed", String(state.blurred));
    blurToggleLabel.textContent = state.blurred ? "Hiện chữ" : "Ẩn chữ";
    helperHint.textContent = state.blurred
      ? "Đang ẩn chữ tiếng Anh để luyện nghe. Chạm vào chỗ mờ để hiện câu và nghe đọc ngay."
      : "Chạm vào bất kỳ từ hoặc đoạn nào để nghe đọc ngay tại vị trí đó.";
  }

  function applySpeedUI() {
    audio.playbackRate = state.rate;
    audio.defaultPlaybackRate = state.rate;
    if ("preservesPitch" in audio) audio.preservesPitch = true;
    if ("webkitPreservesPitch" in audio) audio.webkitPreservesPitch = true;

    speedValueBadge.textContent = `${state.rate.toFixed(2)}×`;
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
    progressSummary.textContent = `${state.doneIds.length} / ${DATA.topics.length} bài đã luyện`;
  }

  function renderTopicStrip() {
    topicStrip.innerHTML = "";
    DATA.topics.forEach((topic, idx) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "topic-tab" + (idx === state.topicIndex ? " active" : "");
      const isDone = state.doneIds.includes(topic.id);
      btn.innerHTML = `<span>${pad2(topic.id)}</span>${isDone ? '<span class="tab-dot" aria-label="Đã luyện"></span>' : ""}`;
      btn.title = topic.title;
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
        <span class="sheet-num">${pad2(topic.id)}</span>
        <div class="sheet-info">
          <div class="sheet-title">${topic.title.replace(/^Topic \d+:\s*/i, "")}</div>
          ${topic.titleVi ? `<div class="sheet-vi">${topic.titleVi}</div>` : ""}
          <div class="sheet-meta">
            <span>${formatTime(dur)}</span>
            ${isDone ? '<span class="sheet-done-pill">· Đã luyện</span>' : ""}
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
    doneToggleBtn.querySelector("span:last-child").textContent = isDone ? "Đã luyện" : "Đánh dấu đã luyện";
  }

  function renderTranscript() {
    const topic = currentTopic();
    topicNumberBadge.textContent = `Chủ đề ${pad2(topic.id)} / ${pad2(DATA.topics.length)}`;
    topicQuestion.textContent = topic.title.replace(/^Topic \d+:\s*/i, "");
    topicQuestionVi.textContent = topic.titleVi || "";
    applyViUI();
    renderDoneButton();

    const prevTopic = DATA.topics[state.topicIndex - 1];
    const nextTopic = DATA.topics[state.topicIndex + 1];
    prevTopicBtn.disabled = !prevTopic;
    nextTopicBtn.disabled = !nextTopic;
    prevTopicLabel.textContent = prevTopic ? `${pad2(prevTopic.id)}. ${prevTopic.shortTitle}` : "—";
    nextTopicLabel.textContent = nextTopic ? `${pad2(nextTopic.id)}. ${nextTopic.shortTitle}` : "—";

    transcriptEl.innerHTML = "";
    flatSentences = [];
    flatWords = [];
    sentenceNodes = [];
    wordNodes = [];
    segmentNodes = [];

    topic.segments.forEach((seg, segIdx) => {
      const block = document.createElement("section");
      block.className = `segment-block ${seg.type}`;
      block.dataset.segmentIndex = String(segIdx);

      let contentContainer = block;
      if (seg.type === "point") {
        const badge = document.createElement("div");
        badge.className = "point-badge";
        badge.textContent = pad2(Number(seg.label || segIdx));
        badge.title = "Nhấn để nghe từ ý này";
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
        const flatSentIdx = flatSentences.length;
        const firstWordIdx = flatWords.length;

        const sentSpan = document.createElement("span");
        sentSpan.className = "sentence-span";
        sentSpan.dataset.sentenceIndex = String(flatSentIdx);

        const wordsList = Array.isArray(sent.words) ? sent.words : [];
        wordsList.forEach((w, wIdxInSent) => {
          const flatWordIdx = flatWords.length;
          flatWords.push({
            ...w,
            wordIdx: flatWordIdx,
            sentIdx: flatSentIdx,
            segIdx,
          });

          const wordSpan = document.createElement("span");
          wordSpan.className = "word-span";
          wordSpan.dataset.wordIndex = String(flatWordIdx);
          wordSpan.setAttribute("role", "button");
          wordSpan.setAttribute("tabindex", "0");
          wordSpan.innerHTML = w.html;
          wordSpan.addEventListener("keydown", (e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              if (state.blurred) sentSpan.classList.add("revealed");
              playFromWord(flatWordIdx, true);
            }
          });

          sentSpan.appendChild(wordSpan);
          if (wIdxInSent < wordsList.length - 1) {
            sentSpan.appendChild(document.createTextNode(" "));
          }
          wordNodes.push(wordSpan);
        });

        flatSentences.push({
          ...sent,
          flatIdx: flatSentIdx,
          segIdx,
          firstWordIdx,
        });

        p.appendChild(sentSpan);
        if (idxInSeg < seg.sentences.length - 1) {
          p.appendChild(document.createTextNode(" "));
        }
        sentenceNodes.push(sentSpan);
      });

      contentContainer.appendChild(p);

      if (seg.vi) {
        const viEl = document.createElement("p");
        viEl.className = "segment-vi";
        viEl.textContent = seg.vi;
        contentContainer.appendChild(viEl);
      }

      transcriptEl.appendChild(block);
      segmentNodes.push(block);
    });

    state.activeSentenceIdx = -1;
    state.activeWordIdx = -1;
    state.lockedSentenceIdx = 0;
  }

  function loadAudioForCurrentTopic({ autoplay = false, startAtWord = null } = {}) {
    const topic = currentTopic();
    const src = topic.audio[state.voice];
    const expectedDur = topic.duration?.[state.voice] || 0;

    pendingSeekTime = null;
    pendingAutoPlay = false;
    audio.pause();
    audio.src = src;
    audio.load();
    applySpeedUI();

    currentTimeLabel.textContent = "0:00";
    durationLabel.textContent = formatTime(expectedDur);
    seekSlider.max = expectedDur > 0 ? String(expectedDur) : "100";
    seekSlider.value = "0";
    updatePlayButton(false);

    if (startAtWord !== null && flatWords[startAtWord]) {
      const timing = getWordTiming(flatWords[startAtWord]);
      if (timing) {
        pendingSeekTime = timing.start;
        pendingAutoPlay = autoplay;
        state.lockedSentenceIdx = flatWords[startAtWord].sentIdx;
        highlightPosition(startAtWord, flatWords[startAtWord].sentIdx, false);
        currentTimeLabel.textContent = formatTime(timing.start);
        seekSlider.value = String(timing.start);
      }
    } else if (autoplay) {
      pendingAutoPlay = true;
    }

    updateMediaSession();
  }

  function selectTopic(idx, autoplay = false) {
    state.topicIndex = clamp(idx, 0, DATA.topics.length - 1);
    saveState();
    renderTopicStrip();
    renderTranscript();
    loadAudioForCurrentTopic({ autoplay });
    if (autoplay) {
      audio.play().catch(() => {});
    }
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function findWordAtTime(t) {
    if (flatWords.length === 0) return -1;
    let lo = 0;
    let hi = flatWords.length - 1;
    let best = 0;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      const timing = getWordTiming(flatWords[mid]);
      if (!timing) break;
      if (timing.start <= t + 0.04) {
        best = mid;
        lo = mid + 1;
      } else {
        hi = mid - 1;
      }
    }
    return best;
  }

  function highlightPosition(wordIdx, sentIdx, allowScroll = true) {
    if (wordIdx !== state.activeWordIdx) {
      if (state.activeWordIdx >= 0 && wordNodes[state.activeWordIdx]) {
        wordNodes[state.activeWordIdx].classList.remove("active-word");
      }
      state.activeWordIdx = wordIdx;
      if (wordIdx >= 0 && wordNodes[wordIdx]) {
        wordNodes[wordIdx].classList.add("active-word");
      }
    }

    if (sentIdx !== state.activeSentenceIdx) {
      if (state.activeSentenceIdx >= 0 && sentenceNodes[state.activeSentenceIdx]) {
        sentenceNodes[state.activeSentenceIdx].classList.remove("active");
      }
      segmentNodes.forEach((node) => node.classList.remove("active-segment"));

      state.activeSentenceIdx = sentIdx;
      if (sentIdx >= 0 && sentenceNodes[sentIdx]) {
        const span = sentenceNodes[sentIdx];
        span.classList.add("active");
        const segIdx = flatSentences[sentIdx].segIdx;
        if (segmentNodes[segIdx]) {
          segmentNodes[segIdx].classList.add("active-segment");
        }
        if (allowScroll && state.autoScroll) {
          span.scrollIntoView({ behavior: "smooth", block: "center" });
        }
      }
    }
  }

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

  function playFromWord(wordIdx, forcePlay = true) {
    const word = flatWords[wordIdx];
    if (!word) return;
    const timing = getWordTiming(word);
    if (!timing) return;

    state.lockedSentenceIdx = word.sentIdx;
    highlightPosition(wordIdx, word.sentIdx, false);
    applySpeedUI();

    currentTimeLabel.textContent = formatTime(timing.start);
    seekSlider.value = String(timing.start);

    seekAudioSafely(timing.start, forcePlay);
  }

  function playSentence(sentIdx, forcePlay = true) {
    const sent = flatSentences[sentIdx];
    if (!sent) return;
    playFromWord(sent.firstWordIdx, forcePlay);
    if (state.autoScroll && sentenceNodes[sentIdx]) {
      sentenceNodes[sentIdx].scrollIntoView({ behavior: "smooth", block: "center" });
    }
  }

  function findNearestWordInContainer(container, clientX, clientY) {
    const spans = container.querySelectorAll(".word-span");
    let bestIdx = -1;
    let bestDist = Infinity;

    for (const sp of spans) {
      const rect = sp.getBoundingClientRect();
      const dx = clientX < rect.left ? rect.left - clientX : clientX > rect.right ? clientX - rect.right : 0;
      const dy = clientY < rect.top ? rect.top - clientY : clientY > rect.bottom ? clientY - rect.bottom : 0;
      const dist = dx * dx + dy * 4 * (dy * 4);
      if (dist < bestDist) {
        bestDist = dist;
        bestIdx = Number(sp.dataset.wordIndex);
      }
    }
    return bestIdx;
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

        if (state.loopMode === "sentence") {
          const locked = flatSentences[state.lockedSentenceIdx];
          const timing = locked?.timings?.[state.voice];
          if (timing && t >= timing.end + 0.08) {
            audio.currentTime = timing.start;
          }
        }

        const wIdx = findWordAtTime(audio.currentTime);
        const sIdx = wIdx >= 0 && flatWords[wIdx] ? flatWords[wIdx].sentIdx : 0;
        if (state.loopMode !== "sentence" && sIdx >= 0) {
          state.lockedSentenceIdx = sIdx;
        }
        highlightPosition(wIdx, sIdx, true);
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
    const voiceObj = (DATA.voices || []).find((v) => v.id === state.voice);
    navigator.mediaSession.metadata = new MediaMetadata({
      title: topic.title,
      artist: voiceObj ? voiceObj.label : "Speaking Notes",
      album: "Speaking Notes — Kiet",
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
  function applyPendingSeekIfReady() {
    if (pendingSeekTime !== null && audio.readyState >= 1) {
      const t = pendingSeekTime;
      const shouldPlay = pendingAutoPlay;
      pendingSeekTime = null;
      pendingAutoPlay = false;
      audio.currentTime = t;
      applySpeedUI();
      updateSeekDisplay();
      if (shouldPlay && audio.paused) {
        audio.play().catch(() => {});
      }
    }
  }

  audio.addEventListener("loadedmetadata", () => {
    applyPendingSeekIfReady();
    applySpeedUI();
    updateSeekDisplay();
  });

  audio.addEventListener("canplay", () => {
    applyPendingSeekIfReady();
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
      const wIdx = findWordAtTime(audio.currentTime);
      const sIdx = wIdx >= 0 && flatWords[wIdx] ? flatWords[wIdx].sentIdx : 0;
      if (wIdx >= 0) highlightPosition(wIdx, sIdx, false);
    }
  });

  // Tap ANYWHERE in transcript -> jump to exact word (or segment start on header/Vietnamese) and play immediately
  transcriptEl.addEventListener("click", (e) => {
    const wordSpan = e.target.closest(".word-span");
    if (wordSpan) {
      const wIdx = Number(wordSpan.dataset.wordIndex);
      if (Number.isFinite(wIdx)) {
        if (state.blurred) {
          const parentSent = wordSpan.closest(".sentence-span");
          if (parentSent) parentSent.classList.add("revealed");
        }
        playFromWord(wIdx, true);
        return;
      }
    }

    const sentSpan = e.target.closest(".sentence-span");
    if (sentSpan) {
      if (state.blurred) sentSpan.classList.add("revealed");
      const nearest = findNearestWordInContainer(sentSpan, e.clientX, e.clientY);
      if (nearest >= 0) {
        playFromWord(nearest, true);
        return;
      }
    }

    const block = e.target.closest(".segment-block");
    if (block) {
      const clickedHeaderOrVi = e.target.closest(".point-badge, .segment-label-tag, .segment-vi");
      const targetWordIdx = clickedHeaderOrVi
        ? Number(block.querySelector(".word-span")?.dataset.wordIndex)
        : findNearestWordInContainer(block, e.clientX, e.clientY);

      if (Number.isFinite(targetWordIdx) && targetWordIdx >= 0) {
        if (state.blurred && wordNodes[targetWordIdx]) {
          const parentSent = wordNodes[targetWordIdx].closest(".sentence-span");
          if (parentSent) parentSent.classList.add("revealed");
        }
        playFromWord(targetWordIdx, true);
      }
    }
  });

  // Player Controls
  playPauseBtn.addEventListener("click", togglePlay);

  rewindBtn.addEventListener("click", () => {
    const target = Math.max(0, audio.currentTime - 5);
    audio.currentTime = target;
    const wIdx = findWordAtTime(target);
    const sIdx = wIdx >= 0 && flatWords[wIdx] ? flatWords[wIdx].sentIdx : 0;
    state.lockedSentenceIdx = sIdx;
    highlightPosition(wIdx, sIdx, true);
    updateSeekDisplay();
  });

  forwardBtn.addEventListener("click", () => {
    const dur = Number.isFinite(audio.duration) ? audio.duration : currentTopic().duration?.[state.voice] || 0;
    const target = Math.min(dur, audio.currentTime + 5);
    audio.currentTime = target;
    const wIdx = findWordAtTime(target);
    const sIdx = wIdx >= 0 && flatWords[wIdx] ? flatWords[wIdx].sentIdx : 0;
    state.lockedSentenceIdx = sIdx;
    highlightPosition(wIdx, sIdx, true);
    updateSeekDisplay();
  });

  prevSentenceBtn.addEventListener("click", () => {
    const cur = state.activeSentenceIdx >= 0 ? state.activeSentenceIdx : state.lockedSentenceIdx;
    playSentence(Math.max(0, cur - 1), !audio.paused);
  });

  nextSentenceBtn.addEventListener("click", () => {
    const cur = state.activeSentenceIdx >= 0 ? state.activeSentenceIdx : state.lockedSentenceIdx;
    playSentence(Math.min(flatSentences.length - 1, cur + 1), !audio.paused);
  });

  seekSlider.addEventListener("input", () => {
    state.isSeeking = true;
    currentTimeLabel.textContent = formatTime(Number(seekSlider.value));
  });

  seekSlider.addEventListener("change", () => {
    const target = Number(seekSlider.value);
    audio.currentTime = target;
    state.isSeeking = false;
    const wIdx = findWordAtTime(target);
    const sIdx = wIdx >= 0 && flatWords[wIdx] ? flatWords[wIdx].sentIdx : 0;
    state.lockedSentenceIdx = sIdx;
    highlightPosition(wIdx, sIdx, true);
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
    const keepWord = state.activeWordIdx >= 0 ? state.activeWordIdx : 0;
    state.voice = btn.dataset.voice;
    applyVoiceUI();
    saveState();
    loadAudioForCurrentTopic({ autoplay: wasPlaying, startAtWord: keepWord });
    if (wasPlaying) {
      audio.play().catch(() => {});
    }
  });

  viToggleBtn.addEventListener("click", () => {
    state.showVi = !state.showVi;
    applyViUI();
    saveState();
  });

  blurToggleBtn.addEventListener("click", () => {
    state.blurred = !state.blurred;
    sentenceNodes.forEach((n) => n.classList.remove("revealed"));
    applyBlurUI();
    saveState();
  });

  fontDownBtn.addEventListener("click", () => {
    state.fontSize = clamp(state.fontSize - 1, 15, 26);
    applyFontSize();
    saveState();
  });

  fontUpBtn.addEventListener("click", () => {
    state.fontSize = clamp(state.fontSize + 1, 15, 26);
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

  window.addEventListener("keydown", (e) => {
    const speakingView = document.getElementById("view-speaking");
    if (speakingView && speakingView.hidden) return;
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

  // Expose clean pause hook when switching away from Speaking tab
  window.SPEAKING_CONTROLLER = {
    pause: () => audio.pause(),
  };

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
