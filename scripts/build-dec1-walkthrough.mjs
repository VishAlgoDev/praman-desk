#!/usr/bin/env node
/**
 * Dec 1 Studio Walkthrough Builder (ElevenLabs Eric + Live 1080p Playwright UI + Capptivo FFmpeg EBU R128 + WebVTT)
 * Zero Edge TTS, zero Kokoro, zero drawtext slideshows.
 */
import { chromium } from 'playwright-core';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const scratchDir = path.join(rootDir, 'scratch', 'video_dec1');
const framesDir = path.join(scratchDir, 'frames');
const BASE_URL = process.env.WALKTHROUGH_BASE_URL || 'https://praman-desk.vercel.app';

const CAPPTIVO_FFMPEG = 'C:\\Users\\visha\\AppData\\Local\\Capptivo\\capptivo-ffmpeg.exe';
const CAPPTIVO_FFPROBE = 'C:\\Users\\visha\\AppData\\Local\\Capptivo\\capptivo-ffprobe.exe';
const ELEVEN_VOICE_ID = 'cjVigY5qzO86Huf0OWal'; // Eric (ElevenLabs default studio voice)

function loadElevenKey() {
  if (process.env.ELEVENLABS_API_KEY) return process.env.ELEVENLABS_API_KEY.trim();
  const envPath = path.join(rootDir, '.env');
  const raw = fs.readFileSync(envPath, 'utf8');
  const m = raw.match(/^ELEVENLABS_API_KEY=(.+)$/m);
  if (!m) throw new Error('ELEVENLABS_API_KEY not found in .env');
  return m[1].trim();
}

const ACTS = [
  {
    id: 'act1_overview',
    text: 'Give an AI agent a payment wallet, and one hallucinated invoice, phishing domain, or stale sanctions list can drain capital in seconds. Pramaan Desk verifies every transaction before keys ever sign. On our live portal, every decision emits a browser-verifiable signed memo, backed by our counterfactual benchmark catching seventy-nine thousand three hundred seventy-three dollars in simulated losses at a one-hundred-percent block rate.'
  },
  {
    id: 'act2_escrow_verify',
    text: 'Inside Trade Assurance, Purchase Order ninety-twenty-one holds one hundred thousand USDC against a Port of Los Angeles Cainiao receipt with eighty conforming units and twenty damaged. Running the full invoice trips our six-hundred-fifty-one-byte WebAssembly comparator at a twenty-thousand-dollar variance. Reconciling settles eighty thousand USDC to Siemens under its verified German LEI and refunds twenty thousand on Sepolia PramanEscrow, with an EIP-one-ninety-one memo anyone can verify right inside the browser.'
  },
  {
    id: 'act3_spend_ledger_mining',
    text: 'Our pre-signature Spend Guard protects Solana wallets before bytes hit an RPC node, halting compromised web3 hooks, known drainers, and Token-Twenty-Twenty Permanent Delegate traps alongside live Devnet settlements. Every Sepolia settlement, miner call, and x402 receipt is indexed on our public Settlement Ledger with direct Etherscan links. And our Mining Registry cross-checks Queensland Government geological records while failing closed to Unverified Prospect on unknown sites.'
  },
  {
    id: 'act4_suites_miner_mcp',
    text: 'In Commercial Suites, Pramaan orchestrates live checks across fifty-eight partner workflows—from Alibaba landed cost and NVIDIA live Devnode economics to P2P multi-RPC quorum checks and StatSeeker SLA credits. Teams can verify our six-hundred-fifty-one-byte WASM comparator in-browser across one thousand forty-three vectors, connect via our twenty-nine-tool keyless MCP server, and call Devnode Miner six-three-one-four across eighty-eight Diamond-bonded intents plus our zero-paywall Gold Rush Explorer.'
  }
];

function ffprobeDuration(filePath) {
  const out = execFileSync(
    CAPPTIVO_FFPROBE,
    ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=noprint_wrappers=1:nokey=1', filePath],
    { encoding: 'utf8' }
  ).trim();
  return parseFloat(out);
}

function fmtVtt(sec) {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = (sec % 60).toFixed(3).padStart(6, '0');
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${s}`;
}

async function synthesizeActs(apiKey) {
  fs.mkdirSync(scratchDir, { recursive: true });
  fs.mkdirSync(framesDir, { recursive: true });
  const results = [];
  for (const act of ACTS) {
    const mp3Path = path.join(scratchDir, `${act.id}.mp3`);
    if (!fs.existsSync(mp3Path) || fs.statSync(mp3Path).size < 5000) {
      console.log(`Synthesizing ElevenLabs (${act.id})...`);
      const res = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${ELEVEN_VOICE_ID}`, {
        method: 'POST',
        headers: { 'xi-api-key': apiKey, 'Content-Type': 'application/json', Accept: 'audio/mpeg' },
        body: JSON.stringify({
          text: act.text,
          model_id: 'eleven_multilingual_v2',
          voice_settings: { stability: 0.52, similarity_boost: 0.8, style: 0.15 }
        })
      });
      if (!res.ok) throw new Error(`ElevenLabs ${act.id} failed ${res.status}: ${await res.text()}`);
      fs.writeFileSync(mp3Path, Buffer.from(await res.arrayBuffer()));
    }
    const audioDur = ffprobeDuration(mp3Path);
    const clipDur = Number((audioDur + 1.4).toFixed(2));
    console.log(`  ${act.id}: audio=${audioDur.toFixed(2)}s -> slot=${clipDur}s`);
    results.push({ ...act, mp3Path, audioDur, clipDur });
  }
  return results;
}

async function injectClickRipple(page) {
  await page.evaluate(() => {
    if (window.__pramanRipple) return;
    window.__pramanRipple = true;
    document.addEventListener('click', (e) => {
      const ring = document.createElement('div');
      ring.style.cssText = `position:fixed;left:${e.clientX - 18}px;top:${e.clientY - 18}px;width:36px;height:36px;border-radius:50%;border:3px solid #2563eb;background:rgba(37,99,235,0.16);pointer-events:none;z-index:999999;transform:scale(0.5);opacity:1;transition:transform 0.45s ease-out,opacity 0.45s ease-out;`;
      document.body.appendChild(ring);
      requestAnimationFrame(() => { ring.style.transform = 'scale(1.65)'; ring.style.opacity = '0'; });
      setTimeout(() => ring.remove(), 500);
    }, true);
  });
}

async function smoothScrollTo(page, selectorOrY, durationMs = 700) {
  await page.evaluate(async ({ target, ms }) => {
    const el = typeof target === 'string' ? document.querySelector(target) : null;
    const destY = el ? Math.max(0, el.getBoundingClientRect().top + window.scrollY - 90) : Number(target || 0);
    const startY = window.scrollY;
    const t0 = performance.now();
    await new Promise((resolve) => {
      const step = (now) => {
        const p = Math.min(1, (now - t0) / ms);
        const ease = 1 - Math.pow(1 - p, 3);
        window.scrollTo(0, startY + (destY - startY) * ease);
        if (p < 1) requestAnimationFrame(step);
        else resolve();
      };
      requestAnimationFrame(step);
    });
  }, { target: selectorOrY, ms: durationMs });
}

async function clickSmooth(page, selector) {
  const loc = page.locator(selector).first();
  await loc.scrollIntoViewIfNeeded();
  const box = await loc.boundingBox();
  if (box) {
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 14 });
    await page.waitForTimeout(180);
  }
  await loc.click();
}

async function holdUntil(tStart, targetSec) {
  const elapsed = (Date.now() - tStart) / 1000;
  const rem = (targetSec - elapsed) * 1000;
  if (rem > 50) await new Promise(r => setTimeout(r, rem));
}

async function recordAct(browser, act, runFn) {
  const vidDir = path.join(scratchDir, `vid_${act.id}`);
  fs.rmSync(vidDir, { recursive: true, force: true });
  fs.mkdirSync(vidDir, { recursive: true });

  const ctx = await browser.newContext({
    viewport: { width: 1920, height: 1080 },
    recordVideo: { dir: vidDir, size: { width: 1920, height: 1080 } }
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const t0 = Date.now();
  await runFn(page, t0);
  await holdUntil(t0, act.clipDur);
  const rawVid = await page.video().path();
  await ctx.close();
  if (errors.length) console.warn(`  [${act.id}] pageerrors:`, errors);
  const outMp4 = path.join(scratchDir, `${act.id}_raw.mp4`);
  fs.copyFileSync(rawVid, outMp4);
  return outMp4;
}

async function main() {
  const apiKey = loadElevenKey();
  const acts = await synthesizeActs(apiKey);

  const browser = await chromium.launch({ headless: true });
  try {
    // Act 1: Overview & Signed Memo + Counterfactual Benchmark
    acts[0].videoPath = await recordAct(browser, acts[0], async (page) => {
      await page.goto(`${BASE_URL}/`, { waitUntil: 'networkidle' });
      await injectClickRipple(page);
      await page.waitForTimeout(3500);
      await smoothScrollTo(page, '#hm-verify-link', 900);
      await page.waitForTimeout(4500);
      await smoothScrollTo(page, 1450, 1100);
      await page.waitForTimeout(5500);
      await smoothScrollTo(page, 2300, 1100);
    });

    // Act 2: Trade Assurance PO-ALI-9021 + /verify?case=po-ali-9021
    acts[1].videoPath = await recordAct(browser, acts[1], async (page) => {
      await page.goto(`${BASE_URL}/desks#trade-assurance`, { waitUntil: 'networkidle' });
      await injectClickRipple(page);
      await page.waitForTimeout(1800);
      await clickSmooth(page, '#ta-run');
      await page.waitForTimeout(4500);
      await smoothScrollTo(page, '#ta-cert-btn', 800);
      await page.waitForTimeout(3500);
      await page.goto(`${BASE_URL}/verify?case=po-ali-9021`, { waitUntil: 'networkidle' });
      await injectClickRipple(page);
      await page.waitForTimeout(1800);
      await clickSmooth(page, '#vr-reverify-btn');
      await page.waitForTimeout(3500);
    });

    // Act 3: Spend Guard + Settlement Ledger (/ledger) + Mining Registry
    acts[2].videoPath = await recordAct(browser, acts[2], async (page) => {
      await page.goto(`${BASE_URL}/desks#spend-guard`, { waitUntil: 'networkidle' });
      await injectClickRipple(page);
      await page.waitForTimeout(1500);
      await clickSmooth(page, '#sg-run');
      await page.waitForTimeout(3800);
      await smoothScrollTo(page, '#gsg-run', 800);
      await clickSmooth(page, '#gsg-run');
      await page.waitForTimeout(3800);
      await page.goto(`${BASE_URL}/ledger`, { waitUntil: 'networkidle' });
      await injectClickRipple(page);
      await page.waitForTimeout(3500);
      await smoothScrollTo(page, 700, 900);
      await page.waitForTimeout(3000);
      await page.goto(`${BASE_URL}/desks#mining-registry`, { waitUntil: 'networkidle' });
      await injectClickRipple(page);
      await page.waitForTimeout(3500);
    });

    // Act 4: Commercial Suites #01-#58 + 651B WASM + /docs MCP & Miner #6296
    acts[3].videoPath = await recordAct(browser, acts[3], async (page) => {
      await page.goto(`${BASE_URL}/desks#commercial-suites`, { waitUntil: 'networkidle' });
      await injectClickRipple(page);
      await page.waitForTimeout(2000);
      await clickSmooth(page, '#cs-partner-pills [data-cs-partner="nvidia"]');
      await page.waitForTimeout(1200);
      await clickSmooth(page, '.cs-run-btn');
      await page.waitForTimeout(4000);
      await clickSmooth(page, '#cs-partner-pills [data-cs-partner="ethereum"]');
      await page.waitForTimeout(1200);
      await clickSmooth(page, '.cs-run-btn');
      await page.waitForTimeout(4000);
      await clickSmooth(page, '#tabbtn-5');
      await page.waitForTimeout(1200);
      await smoothScrollTo(page, '#wasm-run', 700);
      await clickSmooth(page, '#wasm-run');
      await page.waitForTimeout(3000);
      await page.goto(`${BASE_URL}/docs`, { waitUntil: 'networkidle' });
      await injectClickRipple(page);
      await page.waitForTimeout(3000);
      await smoothScrollTo(page, 850, 900);
    });
  } finally {
    await browser.close();
  }

  // Write WebVTT captions
  let cursorSec = 0;
  let vtt = 'WEBVTT\n\n';
  for (let i = 0; i < acts.length; i++) {
    const a = acts[i];
    vtt += `${i + 1}\n${fmtVtt(cursorSec)} --> ${fmtVtt(cursorSec + a.audioDur)}\n${a.text}\n\n`;
    cursorSec += a.clipDur;
  }
  const vttPath = path.join(rootDir, 'public', 'captions', 'walkthrough.en.vtt');
  fs.mkdirSync(path.dirname(vttPath), { recursive: true });
  fs.writeFileSync(vttPath, vtt, 'utf8');

  // Normalize each act clip (exact duration + 1080p 30fps + padded/loudnorm audio)
  const normClips = [];
  for (const act of acts) {
    const normPath = path.join(scratchDir, `${act.id}_norm.mp4`);
    execFileSync(CAPPTIVO_FFMPEG, [
      '-y',
      '-i', act.videoPath,
      '-i', act.mp3Path,
      '-t', String(act.clipDur),
      '-vf', 'scale=1920:1080:force_original_aspect_ratio=decrease,pad=1920:1080:(ow-iw)/2:(oh-ih)/2,fps=30,format=yuv420p',
      '-af', `apad=whole_dur=${act.clipDur},highpass=f=80,loudnorm=I=-16:TP=-1.5:LRA=9`,
      '-c:v', 'libx264', '-preset', 'medium', '-crf', '20', '-profile:v', 'high',
      '-c:a', 'aac', '-ar', '48000', '-ac', '2', '-b:a', '192k',
      '-shortest',
      normPath
    ], { stdio: 'inherit' });
    normClips.push(normPath);
  }

  const concatListPath = path.join(scratchDir, 'concat.txt');
  fs.writeFileSync(concatListPath, normClips.map(p => `file '${p.replace(/\\/g, '/')}'`).join('\n'), 'utf8');

  const mergedNoSubs = path.join(scratchDir, 'merged_nosubs.mp4');
  execFileSync(CAPPTIVO_FFMPEG, [
    '-y', '-f', 'concat', '-safe', '0', '-i', concatListPath,
    '-c', 'copy', mergedNoSubs
  ], { stdio: 'inherit' });

  const outFinal = path.join(rootDir, 'public', 'praman-desk-walkthrough.mp4');
  execFileSync(CAPPTIVO_FFMPEG, [
    '-y',
    '-i', mergedNoSubs,
    '-i', vttPath,
    '-map', '0:v', '-map', '0:a', '-map', '1:s',
    '-c:v', 'copy', '-c:a', 'copy', '-c:s', 'mov_text',
    '-metadata:s:s:0', 'language=eng',
    '-movflags', '+faststart',
    outFinal
  ], { stdio: 'inherit' });

  const finalDur = ffprobeDuration(outFinal);
  console.log(`\n✅ Built ${outFinal} (${finalDur.toFixed(2)}s, ${(fs.statSync(outFinal).size / 1e6).toFixed(2)} MB)`);

  // Extract 8 verification keyframes (2 per act)
  let acc = 0;
  for (let i = 0; i < acts.length; i++) {
    const tA = (acc + 2.5).toFixed(2);
    const tB = (acc + Math.max(4, acts[i].clipDur - 3.5)).toFixed(2);
    execFileSync(CAPPTIVO_FFMPEG, ['-y', '-ss', tA, '-i', outFinal, '-frames:v', '1', path.join(framesDir, `${acts[i].id}_a.png`)], { stdio: 'ignore' });
    execFileSync(CAPPTIVO_FFMPEG, ['-y', '-ss', tB, '-i', outFinal, '-frames:v', '1', path.join(framesDir, `${acts[i].id}_b.png`)], { stdio: 'ignore' });
    acc += acts[i].clipDur;
  }
  console.log('✅ Extracted 8 verification keyframes in scratch/video_dec1/frames/');
}

main().catch((err) => {
  console.error('❌ Walkthrough build failed:', err);
  process.exit(1);
});
