const fs = require("fs");
const path = require("path");
const { MsEdgeTTS, OUTPUT_FORMAT, ProsodyOptions } = require("msedge-tts");

const ROOT = path.resolve(__dirname, "..");
const SOURCE_PATH = path.join(__dirname, "topics-source.json");
const AUDIO_DIR = path.join(ROOT, "audio");
const DATA_DIR = path.join(ROOT, "data");

// Top Gen-2 Multilingual HD voices — warm, expressive, natural rhythm & clear stress
const VOICES = [
  { id: "andrew", label: "Nam · Andrew", shortName: "en-US-AndrewMultilingualNeural", rate: "-14%" },
  { id: "ava", label: "Nữ · Ava", shortName: "en-US-AvaMultilingualNeural", rate: "-14%" },
];

function normalizeWord(str) {
  return String(str || "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

function parseSegmentHtml(html) {
  const rawSentences = html.split(/(?<=[.!?])\s+/);
  const sentences = [];
  let strongOpen = false;

  for (const part of rawSentences) {
    let chunk = part.trim();
    if (!chunk) continue;

    if (strongOpen) chunk = "<strong>" + chunk;
    const opens = (chunk.match(/<strong>/g) || []).length;
    const closes = (chunk.match(/<\/strong>/g) || []).length;
    if (opens > closes) {
      chunk += "</strong>";
      strongOpen = true;
    } else if (closes > opens) {
      chunk = "<strong>" + chunk;
      strongOpen = false;
    } else {
      strongOpen = false;
    }

    const tokens = [];
    let inBold = false;
    const pieces = chunk.split(/(<\/?strong>)/g);
    let currentWordHtml = "";
    let currentWordPlain = "";

    const flushWord = () => {
      if (!currentWordPlain) return;
      tokens.push({
        text: currentWordPlain,
        html: currentWordHtml,
        clean: normalizeWord(currentWordPlain),
        timings: {},
      });
      currentWordHtml = "";
      currentWordPlain = "";
    };

    for (const piece of pieces) {
      if (piece === "<strong>") {
        inBold = true;
        continue;
      }
      if (piece === "</strong>") {
        inBold = false;
        continue;
      }
      if (!piece) continue;

      const subParts = piece.split(/(\s+)/);
      for (const sp of subParts) {
        if (!sp) continue;
        if (/^\s+$/.test(sp)) {
          flushWord();
        } else {
          currentWordPlain += sp;
          currentWordHtml += inBold ? `<strong>${sp}</strong>` : sp;
        }
      }
    }
    flushWord();

    const plainText = chunk.replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
    sentences.push({
      text: plainText,
      html: chunk,
      words: tokens,
      timings: {},
    });
  }

  return sentences;
}

const BITRATES_V1_L3 = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 0];
const BITRATES_V2_L3 = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160, 0];
const SAMPLERATES = {
  3: [44100, 48000, 32000],
  2: [22050, 24000, 16000],
  0: [11025, 12000, 8000],
};

function parseMp3Frames(buf) {
  let offset = 0;
  if (buf.length >= 10 && buf[0] === 0x49 && buf[1] === 0x44 && buf[2] === 0x33) {
    const size =
      ((buf[6] & 0x7f) << 21) |
      ((buf[7] & 0x7f) << 14) |
      ((buf[8] & 0x7f) << 7) |
      (buf[9] & 0x7f);
    offset = 10 + size;
  }

  const frames = [];
  let totalSeconds = 0;

  while (offset + 4 <= buf.length) {
    if (buf[offset] !== 0xff || (buf[offset + 1] & 0xe0) !== 0xe0) {
      offset++;
      continue;
    }

    const versionId = (buf[offset + 1] >> 3) & 0x03;
    const layer = (buf[offset + 1] >> 1) & 0x03;
    const bitrateIdx = (buf[offset + 2] >> 4) & 0x0f;
    const sampleRateIdx = (buf[offset + 2] >> 2) & 0x03;
    const padding = (buf[offset + 2] >> 1) & 0x01;

    if (versionId === 1 || layer !== 1 || bitrateIdx === 0 || bitrateIdx === 15 || sampleRateIdx === 3) {
      offset++;
      continue;
    }

    const bitrate = (versionId === 3 ? BITRATES_V1_L3[bitrateIdx] : BITRATES_V2_L3[bitrateIdx]) * 1000;
    const sampleRate = SAMPLERATES[versionId][sampleRateIdx];
    const samplesPerFrame = versionId === 3 ? 1152 : 576;
    const frameLength = Math.floor(((samplesPerFrame / 8) * bitrate) / sampleRate) + padding;

    if (frameLength <= 0 || offset + frameLength > buf.length) break;

    frames.push(buf.subarray(offset, offset + frameLength));
    totalSeconds += samplesPerFrame / sampleRate;
    offset += frameLength;
  }

  return {
    buffer: Buffer.concat(frames),
    duration: totalSeconds,
  };
}

function makeSilentFrames(count) {
  const frame = Buffer.alloc(144, 0);
  frame[0] = 0xff;
  frame[1] = 0xf3;
  frame[2] = 0x64;
  frame[3] = 0xc4;
  const arr = [];
  for (let i = 0; i < count; i++) arr.push(frame);
  return {
    buffer: Buffer.concat(arr),
    duration: (count * 576) / 24000,
  };
}

async function synthesizeSegment(tts, text, rate, retries = 3) {
  for (let attempt = 1; attempt <= retries; attempt++) {
    const t0 = Date.now();
    try {
      const prosody = new ProsodyOptions();
      prosody.rate = rate;
      const { audioStream, metadataStream } = tts.toStream(text, prosody);
      const chunks = [];
      const boundaries = [];

      metadataStream.on("data", (data) => {
        try {
          const parsed = JSON.parse(data.toString());
          const list = parsed.Metadata || [];
          for (const item of list) {
            if (item.Type === "WordBoundary" && item.Data) {
              const startSec = item.Data.Offset / 10_000_000;
              const durSec = item.Data.Duration / 10_000_000;
              const wordText = item.Data.text?.Text || "";
              boundaries.push({
                text: wordText,
                clean: normalizeWord(wordText),
                start: startSec,
                end: startSec + durSec,
              });
            }
          }
        } catch (_) {}
      });

      await new Promise((resolve, reject) => {
        audioStream.on("data", (chunk) => chunks.push(chunk));
        audioStream.on("end", resolve);
        audioStream.on("error", reject);
      });

      const raw = Buffer.concat(chunks);
      if (raw.length < 200) throw new Error("Audio buffer too small");
      return { raw, boundaries };
    } catch (err) {
      console.error(`    [attempt ${attempt} failed after ${((Date.now() - t0) / 1000).toFixed(1)}s]: ${err.message}`);
      if (attempt === retries) throw err;
      await new Promise((r) => setTimeout(r, 800 * attempt));
    }
  }
}

function alignBoundariesToTokens(tokens, boundaries, baseOffset, segDuration) {
  let bIdx = 0;
  let mismatches = 0;

  for (let tIdx = 0; tIdx < tokens.length; tIdx++) {
    const tok = tokens[tIdx];
    const target = tok.clean;

    while (bIdx < boundaries.length && !boundaries[bIdx].clean) {
      bIdx++;
    }

    if (bIdx < boundaries.length && boundaries[bIdx].clean === target) {
      const b = boundaries[bIdx++];
      tok._timing = {
        start: Number((baseOffset + b.start).toFixed(3)),
        end: Number((baseOffset + b.end).toFixed(3)),
      };
      continue;
    }

    let combined = "";
    let probe = bIdx;
    let firstB = null;
    let lastB = null;
    while (probe < boundaries.length && combined.length < target.length) {
      const b = boundaries[probe];
      if (b.clean) {
        if (!firstB) firstB = b;
        lastB = b;
        combined += b.clean;
      }
      probe++;
      if (combined === target) break;
    }

    if (combined === target && firstB && lastB) {
      bIdx = probe;
      tok._timing = {
        start: Number((baseOffset + firstB.start).toFixed(3)),
        end: Number((baseOffset + lastB.end).toFixed(3)),
      };
      continue;
    }

    let foundIdx = -1;
    for (let look = bIdx; look < Math.min(boundaries.length, bIdx + 4); look++) {
      if (boundaries[look].clean === target) {
        foundIdx = look;
        break;
      }
    }

    if (foundIdx >= 0) {
      const b = boundaries[foundIdx];
      bIdx = foundIdx + 1;
      tok._timing = {
        start: Number((baseOffset + b.start).toFixed(3)),
        end: Number((baseOffset + b.end).toFixed(3)),
      };
    } else {
      mismatches++;
      const fallbackStart =
        bIdx < boundaries.length
          ? baseOffset + boundaries[bIdx].start
          : baseOffset + (tIdx / Math.max(1, tokens.length)) * segDuration;
      const fallbackEnd = Math.min(baseOffset + segDuration, fallbackStart + 0.28);
      tok._timing = {
        start: Number(fallbackStart.toFixed(3)),
        end: Number(fallbackEnd.toFixed(3)),
      };
    }
  }

  return mismatches;
}

async function synthesizeCleanSegment(voice, text, retries = 4) {
  const cleanText = text
    .replace(/\s*—\s*/g, ", ")
    .replace(/\.{2,}/g, "...")
    .trim();

  for (let attempt = 1; attempt <= retries; attempt++) {
    const t0 = Date.now();
    const tts = new MsEdgeTTS({ connectionTimeoutMs: 10000, synthesisTimeoutMs: 18000 });
    try {
      await tts.setMetadata(voice.shortName, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3, {
        wordBoundaryEnabled: true,
      });
      const res = await synthesizeSegment(tts, cleanText, voice.rate, 1);
      return res;
    } catch (err) {
      console.error(
        `  [${voice.id}] seg attempt ${attempt} failed (${((Date.now() - t0) / 1000).toFixed(1)}s): ${err.message}`
      );
      if (attempt === retries) throw err;
      await new Promise((r) => setTimeout(r, 900 * attempt));
    } finally {
      tts.close();
    }
  }
}

async function runWithConcurrency(items, limit, worker) {
  let idx = 0;
  async function next() {
    while (idx < items.length) {
      const cur = idx++;
      await worker(items[cur]);
    }
  }
  const runners = [];
  for (let i = 0; i < Math.min(limit, items.length); i++) {
    runners.push(next());
  }
  await Promise.all(runners);
}

async function main() {
  const sourceTopics = JSON.parse(fs.readFileSync(SOURCE_PATH, "utf8"));
  fs.mkdirSync(DATA_DIR, { recursive: true });

  for (const oldDir of ["us", "uk"]) {
    const p = path.join(AUDIO_DIR, oldDir);
    if (fs.existsSync(p)) {
      fs.rmSync(p, { recursive: true, force: true });
    }
  }

  const topics = sourceTopics.map((topic) => {
    let sentenceIndex = 0;
    let wordIndex = 0;

    const segments = topic.segments.map((seg, segIdx) => {
      const sentences = parseSegmentHtml(seg.html).map((s) => {
        const words = s.words.map((w) => ({
          index: wordIndex++,
          text: w.text,
          html: w.html,
          clean: w.clean,
          timings: {},
        }));
        return {
          index: sentenceIndex++,
          text: s.text,
          html: s.html,
          words,
          timings: {},
        };
      });

      return {
        index: segIdx,
        type: seg.type,
        label: seg.label || null,
        spokenText: seg.spoken || seg.text,
        vi: seg.vi || "",
        sentences,
      };
    });

    return {
      id: topic.id,
      shortTitle: topic.shortTitle,
      title: topic.title,
      titleVi: topic.titleVi || "",
      audio: {},
      duration: {},
      segments,
    };
  });

  const blockPause = makeSilentFrames(30); // ~0.72s warm breath pause between major sections
  let totalMismatches = 0;

  for (const voice of VOICES) {
    console.log(`\n=== Generating expressive voice: ${voice.label} (${voice.shortName}, rate ${voice.rate}) ===`);
    const voiceDir = path.join(AUDIO_DIR, voice.id);
    fs.mkdirSync(voiceDir, { recursive: true });

    await runWithConcurrency(topics, 2, async (topic) => {
      const buffers = [];
      let cursor = 0;

      for (let sIdx = 0; sIdx < topic.segments.length; sIdx++) {
        const seg = topic.segments[sIdx];
        const { raw, boundaries } = await synthesizeCleanSegment(voice, seg.spokenText, 4);
        const parsed = parseMp3Frames(raw);

        const segWords = seg.sentences.flatMap((s) => s.words);
        const mismatches = alignBoundariesToTokens(segWords, boundaries, cursor, parsed.duration);
        totalMismatches += mismatches;

        for (const w of segWords) {
          w.timings[voice.id] = w._timing;
          delete w._timing;
        }

        for (const sent of seg.sentences) {
          if (sent.words.length > 0) {
            const first = sent.words[0].timings[voice.id];
            const last = sent.words[sent.words.length - 1].timings[voice.id];
            sent.timings[voice.id] = { start: first.start, end: last.end };
          }
        }

        buffers.push(parsed.buffer);
        cursor += parsed.duration;

        if (sIdx < topic.segments.length - 1) {
          buffers.push(blockPause.buffer);
          cursor += blockPause.duration;
        }
      }

      const fileName = `topic-${topic.id}.mp3`;
      fs.writeFileSync(path.join(voiceDir, fileName), Buffer.concat(buffers));

      topic.audio[voice.id] = `audio/${voice.id}/${fileName}`;
      topic.duration[voice.id] = Number(cursor.toFixed(2));
      console.log(`  Topic ${topic.id} (${topic.shortTitle}): ${cursor.toFixed(1)}s`);
    });
  }

  const cleanTopics = topics.map((t) => ({
    id: t.id,
    shortTitle: t.shortTitle,
    title: t.title,
    titleVi: t.titleVi,
    audio: t.audio,
    duration: t.duration,
    segments: t.segments.map((seg) => ({
      index: seg.index,
      type: seg.type,
      label: seg.label,
      vi: seg.vi,
      sentences: seg.sentences.map((sent) => ({
        index: sent.index,
        text: sent.text,
        timings: sent.timings,
        words: sent.words.map((w) => ({
          index: w.index,
          html: w.html,
          t: {
            andrew: [w.timings.andrew.start, w.timings.andrew.end],
            ava: [w.timings.ava.start, w.timings.ava.end],
          },
        })),
      })),
    })),
  }));

  const outputPayload = {
    voices: VOICES.map((v) => ({ id: v.id, label: v.label })),
    topics: cleanTopics,
  };

  fs.writeFileSync(
    path.join(DATA_DIR, "topics.js"),
    `window.SPEAKING_DATA = ${JSON.stringify(outputPayload)};\n`,
    "utf8"
  );
  console.log(`\nDone! Word alignment mismatches: ${totalMismatches}`);
}

main().catch((err) => {
  console.error("Generation failed:", err);
  process.exit(1);
});
