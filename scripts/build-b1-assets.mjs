import fs from "fs";
import path from "path";
import os from "os";
import { execFile } from "child_process";
import { promisify } from "util";
import { createCanvas, loadImage } from "@napi-rs/canvas";
import * as pdfjsLib from "pdfjs-dist/legacy/build/pdf.mjs";

const execFileAsync = promisify(execFile);

const ROOT = path.resolve(".");
const b1Parent = fs.readdirSync("D:/").find((n) => n.includes("B1"));
const SOURCE_DIR = path.join("D:/", b1Parent, "TÀI LIỆU CẦN DÙNG CHO B1_FULL");

const BOOK_DIR = path.join(ROOT, "b1", "book");
const AUDIO_DIR = path.join(ROOT, "b1", "audio");
const LETTERS_DIR = path.join(ROOT, "b1", "letters");

// Clean old test scratch
fs.rmSync(path.join(ROOT, "b1", "_test"), { recursive: true, force: true });
fs.rmSync(path.join(ROOT, "scripts", "test-render.mjs"), { force: true });
fs.rmSync(path.join(ROOT, "scripts", "inspect-book.mjs"), { force: true });

fs.mkdirSync(BOOK_DIR, { recursive: true });
fs.mkdirSync(AUDIO_DIR, { recursive: true });
fs.mkdirSync(LETTERS_DIR, { recursive: true });

async function renderBookPages() {
  console.log("=== 1. Rendering Sach B1.pdf (Tests 1-10) to crisp WebP ===");
  const pdfPath = path.join(SOURCE_DIR, "Sach B1.pdf");
  const data = new Uint8Array(fs.readFileSync(pdfPath));
  const doc = await pdfjsLib.getDocument({ data, verbosity: 0 }).promise;

  let totalBytes = 0;
  let renderedCount = 0;

  for (let testNum = 1; testNum <= 10; testNum++) {
    const base = 18 + (testNum - 1) * 11;
    // Offsets needed:
    // +0..+4: Reading Parts 1..5
    // +6: Writing Part 2/3 (Letter Prompt)
    // +7, +8: Listening Part 1 (2 pages)
    // +9: Listening Part 2
    // +10: Listening Part 3 (top) & Listening Part 4 (bottom) -> crop cleanly into 2 images!
    const offsets = [0, 1, 2, 3, 4, 6, 7, 8, 9, 10];

    for (const off of offsets) {
      const pageNum = base + off;
      const page = await doc.getPage(pageNum);
      const baseVp = page.getViewport({ scale: 1 });
      const targetWidth = 1080;
      const scale = targetWidth / baseVp.width;
      const vp = page.getViewport({ scale });

      const w = Math.round(vp.width);
      const h = Math.round(vp.height);
      const canvas = createCanvas(w, h);
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, w, h);
      await page.render({ canvasContext: ctx, viewport: vp }).promise;

      const pStr = String(pageNum).padStart(3, "0");

      if (off === 10) {
        // Crop top 49% for Listening Part 3, bottom 55% for Listening Part 4
        const p3H = Math.round(h * 0.485);
        const c3 = createCanvas(w, p3H);
        const ctx3 = c3.getContext("2d");
        ctx3.fillStyle = "#ffffff";
        ctx3.fillRect(0, 0, w, p3H);
        ctx3.drawImage(canvas, 0, 0, w, p3H, 0, 0, w, p3H);
        const buf3 = await c3.encode("webp", 75);
        fs.writeFileSync(path.join(BOOK_DIR, `p${pStr}-p3.webp`), buf3);
        totalBytes += buf3.length;

        const p4Y = Math.round(h * 0.445);
        const p4H = h - p4Y;
        const c4 = createCanvas(w, p4H);
        const ctx4 = c4.getContext("2d");
        ctx4.fillStyle = "#ffffff";
        ctx4.fillRect(0, 0, w, p4H);
        ctx4.drawImage(canvas, 0, p4Y, w, p4H, 0, 0, w, p4H);
        const buf4 = await c4.encode("webp", 75);
        fs.writeFileSync(path.join(BOOK_DIR, `p${pStr}-p4.webp`), buf4);
        totalBytes += buf4.length;
        renderedCount += 2;
      } else {
        const buf = await canvas.encode("webp", 74);
        fs.writeFileSync(path.join(BOOK_DIR, `p${pStr}.webp`), buf);
        totalBytes += buf.length;
        renderedCount++;
      }
    }
    console.log(`  Test ${testNum} pages (${base}..${base + 10}) done`);
  }
  console.log(`Book pages: ${renderedCount} WebPs, ${(totalBytes / 1024 / 1024).toFixed(2)} MB total`);
}

async function convertLetters() {
  console.log("\n=== 2. Converting 10 Sample Letters to WebP ===");
  const letterSrcDir = path.join(SOURCE_DIR, "KỸ NĂNG VIẾT", "PHẦN II_KỸ NĂNG VIẾT_LÁ THƯ");
  const files = fs.readdirSync(letterSrcDir);
  let totalBytes = 0;

  for (let t = 1; t <= 10; t++) {
    const pad = String(t).padStart(2, "0");
    const match = files.find((f) => new RegExp(`\\b0?${t}\\b`).test(f) && /\.(png|jpe?g)$/i.test(f));
    if (!match) {
      console.warn(`  WARNING: Missing letter for Test ${t}`);
      continue;
    }
    const img = await loadImage(path.join(letterSrcDir, match));
    const maxW = Math.min(1150, img.width);
    const ratio = maxW / img.width;
    const w = Math.round(img.width * ratio);
    const h = Math.round(img.height * ratio);
    const canvas = createCanvas(w, h);
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);
    const buf = await canvas.encode("webp", 80);
    fs.writeFileSync(path.join(LETTERS_DIR, `test-${t}.webp`), buf);
    totalBytes += buf.length;
    console.log(`  Letter Test ${pad}: ${match} -> ${(buf.length / 1024).toFixed(1)} KB`);
  }
  console.log(`Letters total: ${(totalBytes / 1024 / 1024).toFixed(2)} MB`);
}

async function extractAndCompressAudio() {
  console.log("\n=== 3. Extracting & compressing 40 Listening MP3 tracks ===");
  const zipPath = path.join(SOURCE_DIR, "KỸ NĂNG NGHE", "Audio B1.zip");
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "b1-audio-"));

  // Extract zip via PowerShell Expand-Archive
  await execFileAsync("powershell", [
    "-NoProfile",
    "-Command",
    `Expand-Archive -LiteralPath '${zipPath.replace(/'/g, "''")}' -DestinationPath '${tmpDir.replace(/'/g, "''")}' -Force`,
  ]);

  const extracted = fs.readdirSync(tmpDir);
  const jobs = [];

  for (const name of extracted) {
    const m = name.match(/TEST\s*(\d+)\s*[_-]\s*Part\s*(\d+)/i);
    if (!m) continue;
    const testNum = Number(m[1]);
    const partNum = Number(m[2]);
    if (testNum >= 1 && testNum <= 10 && partNum >= 1 && partNum <= 4) {
      jobs.push({
        testNum,
        partNum,
        src: path.join(tmpDir, name),
        dest: path.join(AUDIO_DIR, `t${testNum}-p${partNum}.mp3`),
      });
    }
  }

  jobs.sort((a, b) => a.testNum - b.testNum || a.partNum - b.partNum);
  console.log(`  Matched ${jobs.length} audio tracks (expected 40)`);

  let totalBytes = 0;
  let idx = 0;
  async function worker() {
    while (idx < jobs.length) {
      const job = jobs[idx++];
      await execFileAsync("ffmpeg", [
        "-y",
        "-i", job.src,
        "-ac", "1",
        "-ar", "22050",
        "-b:a", "32k",
        "-map_metadata", "-1",
        job.dest,
      ]);
      const sz = fs.statSync(job.dest).size;
      totalBytes += sz;
    }
  }

  const runners = [];
  for (let i = 0; i < 4; i++) runners.push(worker());
  await Promise.all(runners);

  fs.rmSync(tmpDir, { recursive: true, force: true });
  console.log(`Audio total: ${jobs.length} MP3s, ${(totalBytes / 1024 / 1024).toFixed(2)} MB`);
}

await renderBookPages();
await convertLetters();
await extractAndCompressAudio();
console.log("\nALL B1 ASSETS BUILT SUCCESSFULLY!");
