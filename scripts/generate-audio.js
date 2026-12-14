const fs = require("fs");
const path = require("path");
const { MsEdgeTTS, OUTPUT_FORMAT } = require("msedge-tts");

const ROOT = path.resolve(__dirname, "..");
const SOURCE_PATH = path.join(__dirname, "topics-source.json");
const AUDIO_DIR = path.join(ROOT, "audio");
const DATA_DIR = path.join(ROOT, "data");

const VOICES = [
  { id: "us", label: "US Male (Andrew)", shortName: "en-US-AndrewNeural" },
  { id: "uk", label: "UK Female (Sonia)", shortName: "en-GB-SoniaNeural" },
];

// Split a segment's HTML into sentences while preserving <strong>...</strong> tags
function splitHtmlIntoSentences(html) {
  // Split at sentence-ending punctuation followed by whitespace
  const rawParts = html.split(/(?<=[.!?])\s+/);
  const sentences = [];
  let strongOpen = false;

  for (const part of rawParts) {
    let chunk = part.trim();
    if (!chunk) continue;

    if (strongOpen) {
      chunk = "<strong>" + chunk;
    }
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

    const plainText = chunk.replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
    sentences.push({ text: plainText, html: chunk });
  }
  return sentences;
}

// Parse MPEG Layer III frames to extract pure audio frames and exact duration in seconds
const BITRATES_V1_L3 = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 0];
const BITRATES_V2_L3 = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160, 0];
const SAMPLERATES = {
  3: [44100, 48000, 32000], // MPEG 1
  2: [22050, 24000, 16000], // MPEG 2
  0: [11025, 12000, 8000],  // MPEG 2.5
};

function parseMp3Frames(buf) {
  let offset = 0;
  // Skip ID3v2 tag if present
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
    // Find frame sync: 11 set bits (0xFF, 0xE0)
    if (buf[offset] !== 0xff || (buf[offset + 1] & 0xe0) !== 0xe0) {
      offset++;
      continue;
    }

    const versionId = (buf[offset + 1] >> 3) & 0x03; // 3=MPEG1, 2=MPEG2, 0=MPEG2.5
    const layer = (buf[offset + 1] >> 1) & 0x03; // 1=Layer III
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

    if (frameLength <= 0 || offset + frameLength > buf.length) {
      break;
    }

    frames.push(buf.subarray(offset, offset + frameLength));
    totalSeconds += samplesPerFrame / sampleRate;
    offset += frameLength;
  }

  return {
    buffer: Buffer.concat(frames),
    duration: totalSeconds,
    frameCount: frames.length,
  };
}

// Create a valid silent MPEG-2 Layer III frame (24kHz, 48kbps, mono = 144 bytes, 24ms)
function makeSilentFrames(count) {
  // Header: 0xFF 0xF3 0x64 0xC4 -> MPEG2 (10), Layer III (01), no CRC (1), 48kbps (0110), 24000Hz (01), no pad (0), mono (11)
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

async function synthesizeBuffer(tts, text, retries = 3) {
  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      const { audioStream } = tts.toStream(text);
      const chunks = [];
      await new Promise((resolve, reject) => {
        audioStream.on("data", (chunk) => chunks.push(chunk));
        audioStream.on("end", resolve);
        audioStream.on("error", reject);
      });
      const raw = Buffer.concat(chunks);
      if (raw.length < 200) throw new Error("Audio buffer too small");
      return raw;
    } catch (err) {
      if (attempt === retries) throw err;
      await new Promise((r) => setTimeout(r, 800 * attempt));
    }
  }
}

async function main() {
  const sourceTopics = JSON.parse(fs.readFileSync(SOURCE_PATH, "utf8"));
  fs.mkdirSync(DATA_DIR, { recursive: true });

  // Prepare structured topics with sentence splits
  const topics = sourceTopics.map((topic) => {
    let sentenceIndex = 0;
    const segments = topic.segments.map((seg, segIdx) => {
      const sentences = splitHtmlIntoSentences(seg.html).map((s) => ({
        index: sentenceIndex++,
        text: s.text,
        html: s.html,
        timings: {},
      }));
      return {
        index: segIdx,
        type: seg.type,
        label: seg.label || null,
        sentences,
      };
    });

    return {
      id: topic.id,
      shortTitle: topic.shortTitle,
      title: topic.title,
      audio: {},
      duration: {},
      segments,
    };
  });

  // Natural pauses using valid silent MP3 frames
  const shortPause = makeSilentFrames(8);  // ~0.19s between sentences in same block
  const blockPause = makeSilentFrames(18); // ~0.43s between blocks

  for (const voice of VOICES) {
    console.log(`\n=== Generating voice: ${voice.label} (${voice.shortName}) ===`);
    const voiceDir = path.join(AUDIO_DIR, voice.id);
    fs.mkdirSync(voiceDir, { recursive: true });

    const tts = new MsEdgeTTS();
    await tts.setMetadata(voice.shortName, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3);

    for (const topic of topics) {
      const buffers = [];
      let cursor = 0;

      for (let sIdx = 0; sIdx < topic.segments.length; sIdx++) {
        const seg = topic.segments[sIdx];
        for (let k = 0; k < seg.sentences.length; k++) {
          const sent = seg.sentences[k];
          const rawBuf = await synthesizeBuffer(tts, sent.text);
          const parsed = parseMp3Frames(rawBuf);

          const start = Number(cursor.toFixed(3));
          const end = Number((cursor + parsed.duration).toFixed(3));
          sent.timings[voice.id] = { start, end };

          buffers.push(parsed.buffer);
          cursor += parsed.duration;

          const isLastSentenceInBlock = k === seg.sentences.length - 1;
          const isLastBlock = sIdx === topic.segments.length - 1;
          if (!isLastBlock || !isLastSentenceInBlock) {
            const pause = isLastSentenceInBlock ? blockPause : shortPause;
            buffers.push(pause.buffer);
            cursor += pause.duration;
          }
        }
      }

      const fileName = `topic-${topic.id}.mp3`;
      const outPath = path.join(voiceDir, fileName);
      fs.writeFileSync(outPath, Buffer.concat(buffers));

      topic.audio[voice.id] = `audio/${voice.id}/${fileName}`;
      topic.duration[voice.id] = Number(cursor.toFixed(2));
      console.log(`  Topic ${topic.id} (${topic.shortTitle}): ${cursor.toFixed(1)}s -> ${topic.audio[voice.id]}`);
    }

    tts.close();
  }

  const outputPayload = {
    voices: VOICES.map((v) => ({ id: v.id, label: v.label })),
    topics,
  };

  fs.writeFileSync(
    path.join(DATA_DIR, "topics.js"),
    `window.SPEAKING_DATA = ${JSON.stringify(outputPayload, null, 2)};\n`,
    "utf8"
  );
  console.log("\nDone! Generated data/topics.js and all audio files.");
}

main().catch((err) => {
  console.error("Generation failed:", err);
  process.exit(1);
});
