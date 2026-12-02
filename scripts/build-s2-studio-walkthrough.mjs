#!/usr/bin/env node
/**
 * Final 4-Act Studio Walkthrough Master (Ahmed Ali 4-Act Structure)
 * - Priority: ElevenLabs "Eric" (if quota available) -> Gemini 2.5 Flash TTS "Algenib" documentary narrator
 * - Live 1920x1080 Playwright capture with smooth Bezier scroll, visible cursor, click ripples, and live UI clicks
 * - FFmpeg Capptivo Lanczos dynamic 1.26x eased zoom punch-ins on KPIs, ASIC verify, WASM halt & Anjoman #6314
 * - 0.35s xfade / acrossfade dissolves between acts
 * - Synthesized dark-synth fintech pulse BGM (-22 dB) sidechain-ducked under EBU R128 (-16 LUFS) narration
 * - Crisp Lower-Third HUD Chapter Badges + WebVTT + mov_text captions
 * - Outputs public/praman-s2.mp4 & public/praman-desk-walkthrough.mp4
 */
import { chromium } from 'playwright-core';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const scratchDir = path.join(rootDir, 'scratch', 'video_s2_final');
const framesDir = path.join(scratchDir, 'frames');
const BASE_URL = process.env.WALKTHROUGH_BASE_URL || 'https://praman-desk.vercel.app';

const CAPPTIVO_FFMPEG = 'C:\\Users\\visha\\AppData\\Local\\Capptivo\\capptivo-ffmpeg.exe';
const CAPPTIVO_FFPROBE = 'C:\\Users\\visha\\AppData\\Local\\Capptivo\\capptivo-ffprobe.exe';
const ELEVEN_VOICE_ID = 'cjVigY5qzO86Huf0OWal'; // Eric

function loadKey(name) {
  if (process.env[name]) return process.env[name].trim();
  const envPath = path.join(rootDir, '.env');
  if (!fs.existsSync(envPath)) return '';
  const raw = fs.readFileSync(envPath, 'utf8');
  const m = raw.match(new RegExp(`^${name}=(.+)$`, 'm'));
  return m ? m[1].trim() : '';
}

async function synthesizeGeminiAlgenib(geminiKey, text, mp3Path) {
  const prompt = `Read the following product walkthrough script in a crisp, confident, unhurried documentary narrator voice (similar to ElevenLabs Eric). Keep natural breathing pauses between clauses and zero robotic emphasis:\n\n${text}`;
  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-preview-tts:generateContent?key=${encodeURIComponent(geminiKey)}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: {
          responseModalities: ['AUDIO'],
          speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Algenib' } } }
        }
      })
    }
  );
  if (!res.ok) throw new Error(`Gemini TTS failed ${res.status}: ${await res.text()}`);
  const data = await res.json();
  const b64 = data?.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
  if (!b64) throw new Error('Gemini TTS returned no audio data');
  const pcmPath = mp3Path.replace(/\.mp3$/, '.pcm');
  fs.writeFileSync(pcmPath, Buffer.from(b64, 'base64'));
  execFileSync(CAPPTIVO_FFMPEG, [
    '-y', '-f', 's16le', '-ar', '24000', '-ac', '1', '-i', pcmPath,
    '-af', 'highpass=f=80,loudnorm=I=-16:TP=-1.5:LRA=9',
    '-c:a', 'libmp3lame', '-ar', '48000', '-b:a', '192k',
    mp3Path
  ], { stdio: 'ignore' });
}

const ACTS = [
  {
    id: 'act1_problem',
    badge: 'ACT 01  ·  THE PROBLEM',
    sub: 'Pre-Signature Verification Gate',
    zoomFocus: { fx: 0.72, fy: 0.36, start: 1.5, end: 8.5, maxZoom: 1.24 }, // Signed Clearing Memo + Hero KPIs
    text: 'Autonomous AI agents now hold real treasury keys—and one bad invoice, stale sanctions list, or hijacked dependency can drain capital in seconds. Praman Desk stops unsafe payouts before keys ever sign, catching seventy-nine thousand three hundred seventy-three dollars in simulated losses at a one-hundred-percent block rate.'
  },
  {
    id: 'act2_discovery',
    badge: 'ACT 02  ·  LIVE DISCOVERY',
    sub: 'Gold Rush Sovereign Explorer & Miner #6314',
    zoomFocus: { fx: 0.45, fy: 0.44, start: 3.0, end: 11.5, maxZoom: 1.26 }, // Gold Rush ASIC AU + Anjoman #6314
    text: 'In Gold Rush Sovereign Explorer, Praman queries Queensland GSQ archives in under two seconds and verifies tenure holders directly against the live Australian ASIC register, rejecting foreign lookalike companies automatically. On Telegraph Protocol, Miner six-three-one-four routes across eighty-eight intents, ranking fifth out of more than two thousand two hundred miners.'
  },
  {
    id: 'act3_consensus',
    badge: 'ACT 03  ·  CONSENSUS & SPEND GUARD',
    sub: '651B WASM Circuit Breaker + Solana Token-2022 Armor',
    zoomFocus: { fx: 0.42, fy: 0.45, start: 2.5, end: 11.0, maxZoom: 1.28 }, // PO-ALI-9021 Circuit Breaker + Spend Guard
    text: 'Inside Trade Assurance, Purchase Order ninety-twenty-one escrows one hundred thousand USDC against a Port of LA Cainiao receipt with eighty conforming units and twenty damaged. Our six-hundred-fifty-one-byte WebAssembly circuit breaker halts the twenty-thousand-dollar overbilling, prorates eighty thousand to Siemens on Sepolia, and seals an EIP-one-ninety-one memo—while Solana Spend Guard blocks drainers and Token-Twenty-Twenty traps pre-signature.'
  },
  {
    id: 'act4_proof',
    badge: 'ACT 04  ·  COMMERCIAL PROOF',
    sub: '32 Sepolia Settlements · 58 Partner Suites · 29-Tool MCP',
    zoomFocus: { fx: 0.50, fy: 0.40, start: 2.0, end: 9.5, maxZoom: 1.22 }, // Settlement Ledger + 29-Tool MCP
    text: 'Every verification anchors on our public thirty-two-transaction Sepolia ledger across fifteen Telegraph miners, powers fifty-eight live commercial partner workflows, and integrates in one line via our twenty-nine-tool keyless MCP server and Track Three evaluators. Deterministic proof—before a single dollar moves.'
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

async function synthesizeActs(elevenKey, geminiKey) {
  fs.mkdirSync(scratchDir, { recursive: true });
  fs.mkdirSync(framesDir, { recursive: true });
  const results = [];
  let useGemini = !elevenKey;
  for (const act of ACTS) {
    const mp3Path = path.join(scratchDir, `${act.id}.mp3`);
    if (!fs.existsSync(mp3Path) || fs.statSync(mp3Path).size < 5000) {
      if (!useGemini) {
        console.log(`Synthesizing ElevenLabs Eric (${act.id})...`);
        const res = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${ELEVEN_VOICE_ID}`, {
          method: 'POST',
          headers: { 'xi-api-key': elevenKey, 'Content-Type': 'application/json', Accept: 'audio/mpeg' },
          body: JSON.stringify({
            text: act.text,
            model_id: 'eleven_multilingual_v2',
            voice_settings: { stability: 0.54, similarity_boost: 0.82, style: 0.16 }
          })
        });
        if (res.ok) {
          fs.writeFileSync(mp3Path, Buffer.from(await res.arrayBuffer()));
        } else {
          const errTxt = await res.text();
          console.warn(`ElevenLabs unavailable (${res.status}), switching to Gemini Algenib:`, errTxt.slice(0, 140));
          useGemini = true;
        }
      }
      if (useGemini) {
        console.log(`Synthesizing Gemini Algenib (${act.id})...`);
        await synthesizeGeminiAlgenib(geminiKey, act.text, mp3Path);
      }
    }
    const audioDur = ffprobeDuration(mp3Path);
    const clipDur = Number((audioDur + 1.05).toFixed(2));
    console.log(`  ${act.id}: voice=${audioDur.toFixed(2)}s -> slot=${clipDur}s`);
    results.push({ ...act, mp3Path, audioDur, clipDur });
  }
  return results;
}

async function injectLowerThirdAndCursor(page, act) {
  await page.evaluate(({ badge, sub }) => {
    if (!window.__pramanStudioOverlay) {
      window.__pramanStudioOverlay = true;
      // Visible smooth pointer dot
      const dot = document.createElement('div');
      dot.id = '__studio_cursor';
      dot.style.cssText = 'position:fixed;left:-40px;top:-40px;width:20px;height:20px;border-radius:50%;background:rgba(37,99,235,0.22);border:2.5px solid #2563eb;box-shadow:0 2px 10px rgba(37,99,235,0.45);pointer-events:none;z-index:999999;transform:translate(-50%,-50%);transition:transform 0.08s ease-out;';
      document.body.appendChild(dot);
      document.addEventListener('mousemove', (e) => {
        dot.style.left = `${e.clientX}px`;
        dot.style.top = `${e.clientY}px`;
      }, true);
      document.addEventListener('click', (e) => {
        const ring = document.createElement('div');
        ring.style.cssText = `position:fixed;left:${e.clientX - 18}px;top:${e.clientY - 18}px;width:36px;height:36px;border-radius:50%;border:3px solid #2563eb;background:rgba(37,99,235,0.20);pointer-events:none;z-index:999999;transform:scale(0.5);opacity:1;transition:transform 0.45s ease-out,opacity 0.45s ease-out;`;
        document.body.appendChild(ring);
        requestAnimationFrame(() => { ring.style.transform = 'scale(1.85)'; ring.style.opacity = '0'; });
        setTimeout(() => ring.remove(), 500);
      }, true);
    }

    let hud = document.getElementById('__studio_lower_third');
    if (!hud) {
      const st = document.createElement('style');
      st.textContent = '#walkthrough-launcher { display: none !important; }';
      document.head.appendChild(st);
      hud = document.createElement('div');
      hud.id = '__studio_lower_third';
      hud.style.cssText = [
        'position:fixed',
        'left:28px',
        'bottom:28px',
        'z-index:999998',
        'display:flex',
        'align-items:center',
        'gap:12px',
        'padding:10px 16px',
        'border-radius:12px',
        'background:rgba(11,17,32,0.90)',
        'border:1px solid rgba(59,130,246,0.45)',
        'box-shadow:0 14px 36px rgba(2,6,23,0.34)',
        'backdrop-filter:blur(10px)',
        'pointer-events:none'
      ].join(';');
      hud.innerHTML = `
        <span style="width:9px;height:9px;border-radius:50%;background:#3b82f6;box-shadow:0 0 10px #60a5fa;flex:none"></span>
        <div style="display:flex;flex-direction:column;gap:2px">
          <span id="__studio_hud_badge" style="font:700 12px/1.15 ui-monospace,'JetBrains Mono',Menlo,monospace;letter-spacing:0.08em;color:#93c5fd"></span>
          <span id="__studio_hud_sub" style="font:600 13px/1.2 Inter,system-ui,sans-serif;color:#f8fafc"></span>
        </div>`;
      document.body.appendChild(hud);
    }
    document.getElementById('__studio_hud_badge').textContent = badge;
    document.getElementById('__studio_hud_sub').textContent = sub;
  }, { badge: act.badge, sub: act.sub });
}

async function smoothScrollTo(page, selectorOrY, durationMs = 750) {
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
  if ((await loc.count()) === 0) return;
  await loc.scrollIntoViewIfNeeded();
  const box = await loc.boundingBox();
  if (box) {
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 16 });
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
  const t0 = Date.now();
  await runFn(page, t0);
  await holdUntil(t0, act.clipDur + 0.50); // buffer for 0.35s xfade
  const rawVid = await page.video().path();
  await ctx.close();
  const outMp4 = path.join(scratchDir, `${act.id}_raw.mp4`);
  fs.copyFileSync(rawVid, outMp4);
  return outMp4;
}

/**
 * Smooth cosine-eased punch-in zoom FFmpeg filter:
 * Smoothly eases from 1.0 -> maxZoom during [start, end], centered at (fx, fy), Lanczos scaled to 1920x1080.
 */
function buildZoomFilter(z) {
  const { fx, fy, start, end, maxZoom } = z;
  const dz = (maxZoom - 1).toFixed(4);
  const mid = ((start + end) / 2).toFixed(2);
  const half = ((end - start) / 2).toFixed(2);
  // Smooth bell-shaped cosine ease-in / hold / ease-out inside [start, end]
  const zoomExpr = `if(between(t,${start},${end}),1+${dz}*0.5*(1+cos(PI*(t-${mid})/${half})),1)`;
  const wExpr = `iw/(${zoomExpr})`;
  const hExpr = `ih/(${zoomExpr})`;
  const xExpr = `max(0,min(iw-(${wExpr}),${fx}*iw-(${wExpr})/2))`;
  const yExpr = `max(0,min(ih-(${hExpr}),${fy}*ih-(${hExpr})/2))`;
  return `scale=1920:1080:force_original_aspect_ratio=decrease,pad=1920:1080:(ow-iw)/2:(oh-ih)/2,crop=w='${wExpr}':h='${hExpr}':x='${xExpr}':y='${yExpr}':exact=1,scale=1920:1080:flags=lanczos,fps=30,format=yuv420p`;
}

async function main() {
  const elevenKey = loadKey('ELEVENLABS_API_KEY');
  const geminiKey = loadKey('LLM_API_KEY') || loadKey('GEMINI_API_KEY');
  const acts = await synthesizeActs(elevenKey, geminiKey);

  const browser = await chromium.launch({ headless: true });
  try {
    // Act 1: Problem, Signed Clearing Memo, KPIs & Live Sketch Telemetry (/pencil/)
    acts[0].videoPath = await recordAct(browser, acts[0], async (page) => {
      await page.goto(`${BASE_URL}/`, { waitUntil: 'networkidle' });
      await injectLowerThirdAndCursor(page, acts[0]);
      await page.waitForTimeout(2200);
      await clickSmooth(page, '[data-hero-case="po-ali-9021-halt"]');
      await page.waitForTimeout(2800);
      await clickSmooth(page, '[data-hero-case="po-ali-9021"]');
      await page.waitForTimeout(2500);
      await smoothScrollTo(page, '#blueprint', 1000);
      await page.waitForTimeout(4200);
      await smoothScrollTo(page, 2100, 950);
    });

    // Act 2: Discovery - Gold Rush (GSQ + AU ASIC Live Verify) + Anjoman Miner #6314 Live Routing
    acts[1].videoPath = await recordAct(browser, acts[1], async (page) => {
      await page.goto(`${BASE_URL}/gold-rush`, { waitUntil: 'networkidle' });
      await injectLowerThirdAndCursor(page, acts[1]);
      await page.waitForTimeout(1600);
      await clickSmooth(page, '[data-preset="Kidston Gold Mine"]');
      await page.waitForTimeout(3200);
      await smoothScrollTo(page, '#gr-au-form', 750);
      await clickSmooth(page, '#gr-au-submit');
      await page.waitForTimeout(3500);
      await page.goto('https://anjoman.ai/dashboard/explore/miners/6314', { waitUntil: 'networkidle' });
      await injectLowerThirdAndCursor(page, acts[1]);
      await page.waitForTimeout(3500);
      await smoothScrollTo(page, 460, 900);
    });

    // Act 3: Consensus & Spend Guard - PO-ALI-9021 WASM Halt + Browser Verify + Solana Token-2022 Armor
    acts[2].videoPath = await recordAct(browser, acts[2], async (page) => {
      await page.goto(`${BASE_URL}/desks#trade-assurance`, { waitUntil: 'networkidle' });
      await injectLowerThirdAndCursor(page, acts[2]);
      await page.waitForTimeout(1500);
      await clickSmooth(page, '#ta-run');
      await page.waitForTimeout(3800);
      await page.goto(`${BASE_URL}/verify?case=po-ali-9021`, { waitUntil: 'networkidle' });
      await injectLowerThirdAndCursor(page, acts[2]);
      await page.waitForTimeout(1200);
      await clickSmooth(page, '#vr-reverify-btn');
      await page.waitForTimeout(3000);
      await page.goto(`${BASE_URL}/desks#spend-guard`, { waitUntil: 'networkidle' });
      await injectLowerThirdAndCursor(page, acts[2]);
      await page.waitForTimeout(1400);
      await clickSmooth(page, '#sg-run');
      await page.waitForTimeout(3500);
    });

    // Act 4: Commercial Proof - 32-Tx Sepolia Ledger UI + 58 Partner Suites + 29-Tool Keyless MCP
    acts[3].videoPath = await recordAct(browser, acts[3], async (page) => {
      await page.goto(`${BASE_URL}/desks#settlement-ledger`, { waitUntil: 'networkidle' });
      await injectLowerThirdAndCursor(page, acts[3]);
      await page.waitForTimeout(2800);
      await smoothScrollTo(page, 420, 850);
      await page.waitForTimeout(2200);
      await page.goto(`${BASE_URL}/desks#commercial-suites`, { waitUntil: 'networkidle' });
      await injectLowerThirdAndCursor(page, acts[3]);
      await page.waitForTimeout(1400);
      await clickSmooth(page, '#cs-partner-pills [data-cs-partner="nvidia"]');
      await page.waitForTimeout(1200);
      await clickSmooth(page, '.cs-run-btn');
      await page.waitForTimeout(3200);
      await page.goto(`${BASE_URL}/docs`, { waitUntil: 'networkidle' });
      await injectLowerThirdAndCursor(page, acts[3]);
      await page.waitForTimeout(2400);
    });
  } finally {
    await browser.close();
  }

  // Write WebVTT captions synced to xfade offsets
  const XFADE = 0.35;
  let cursorSec = 0;
  let vtt = 'WEBVTT\n\n';
  for (let i = 0; i < acts.length; i++) {
    const a = acts[i];
    vtt += `${i + 1}\n${fmtVtt(cursorSec)} --> ${fmtVtt(cursorSec + a.audioDur)}\n${a.text}\n\n`;
    cursorSec += a.clipDur - (i < acts.length - 1 ? XFADE : 0);
  }
  const vttPath = path.join(rootDir, 'public', 'captions', 'walkthrough.en.vtt');
  fs.mkdirSync(path.dirname(vttPath), { recursive: true });
  fs.writeFileSync(vttPath, vtt, 'utf8');

  // Normalize each act clip with eased zoom punch-in + normalized narration audio
  const normClips = [];
  for (let i = 0; i < acts.length; i++) {
    const act = acts[i];
    const normPath = path.join(scratchDir, `${act.id}_norm.mp4`);
    execFileSync(CAPPTIVO_FFMPEG, [
      '-y',
      '-i', act.videoPath,
      '-i', act.mp3Path,
      '-t', String(act.clipDur),
      '-vf', buildZoomFilter(act.zoomFocus),
      '-af', `apad=whole_dur=${act.clipDur},highpass=f=80,loudnorm=I=-16:TP=-1.5:LRA=9`,
      '-c:v', 'libx264', '-preset', 'medium', '-crf', '19', '-profile:v', 'high',
      '-c:a', 'aac', '-ar', '48000', '-ac', '2', '-b:a', '192k',
      '-shortest',
      normPath
    ], { stdio: 'inherit' });
    normClips.push(normPath);
  }

  // Merge acts with 0.35s xfade dissolves + sidechain-ducked (-22 dB) fintech synth pulse BGM
  const d0 = acts[0].clipDur;
  const d1 = acts[1].clipDur;
  const d2 = acts[2].clipDur;
  const o1 = (d0 - XFADE).toFixed(3);
  const o2 = (d0 + d1 - 2 * XFADE).toFixed(3);
  const o3 = (d0 + d1 + d2 - 3 * XFADE).toFixed(3);
  const totalDur = (d0 + d1 + d2 + acts[3].clipDur - 3 * XFADE).toFixed(2);

  // Dark-synth fintech pulse (~116 BPM gentle modulation + warm fifths) at -22 dB, sidechain-ducked by voice
  const bgmExpr = `aevalsrc=(0.62+0.38*sin(2*PI*1.9333*t))*(0.42*sin(2*PI*98*t)+0.30*sin(2*PI*146.83*t)+0.18*sin(2*PI*196*t)+0.10*sin(2*PI*293.66*t)):s=48000`;
  const mergedWithBgm = path.join(scratchDir, 'merged_bgm.mp4');
  const filterComplex = [
    `[0:v][1:v]xfade=transition=fade:duration=${XFADE}:offset=${o1}[v01]`,
    `[v01][2:v]xfade=transition=smoothleft:duration=${XFADE}:offset=${o2}[v012]`,
    `[v012][3:v]xfade=transition=fade:duration=${XFADE}:offset=${o3}[vout]`,
    `[0:a][1:a]acrossfade=d=${XFADE}[a01]`,
    `[a01][2:a]acrossfade=d=${XFADE}[a012]`,
    `[a012][3:a]acrossfade=d=${XFADE},asplit=2[voice_main][voice_sc]`,
    `[4:a]lowpass=f=680,afade=t=in:st=0:d=1.2,afade=t=out:st=${Math.max(1, Number(totalDur) - 2.0).toFixed(2)}:d=2.0,volume=-22dB[bgm_raw]`,
    `[bgm_raw][voice_sc]sidechaincompress=threshold=0.015:ratio=7:attack=25:release=320:makeup=1[bgm_ducked]`,
    `[voice_main][bgm_ducked]amix=inputs=2:duration=first:normalize=0,loudnorm=I=-16:TP=-1.5:LRA=9[aout]`
  ].join(';');

  execFileSync(CAPPTIVO_FFMPEG, [
    '-y',
    '-i', normClips[0],
    '-i', normClips[1],
    '-i', normClips[2],
    '-i', normClips[3],
    '-f', 'lavfi', '-t', totalDur, '-i', bgmExpr,
    '-filter_complex', filterComplex,
    '-map', '[vout]', '-map', '[aout]',
    '-c:v', 'libx264', '-preset', 'medium', '-crf', '18', '-profile:v', 'high', '-pix_fmt', 'yuv420p',
    '-c:a', 'aac', '-ar', '48000', '-ac', '2', '-b:a', '192k',
    mergedWithBgm
  ], { stdio: 'inherit' });

  const outS2 = path.join(rootDir, 'public', 'praman-s2.mp4');
  const outWalk = path.join(rootDir, 'public', 'praman-desk-walkthrough.mp4');
  execFileSync(CAPPTIVO_FFMPEG, [
    '-y',
    '-i', mergedWithBgm,
    '-i', vttPath,
    '-map', '0:v', '-map', '0:a', '-map', '1:s',
    '-c:v', 'copy', '-c:a', 'copy', '-c:s', 'mov_text',
    '-metadata:s:s:0', 'language=eng',
    '-movflags', '+faststart',
    outS2
  ], { stdio: 'inherit' });
  fs.copyFileSync(outS2, outWalk);

  const finalDur = ffprobeDuration(outS2);
  console.log(`\n✅ Built Final Master ${outS2} (${finalDur.toFixed(2)}s, ${(fs.statSync(outS2).size / 1e6).toFixed(2)} MB)`);

  // Extract 4 verification keyframes right at peak zoompunch moments
  const offsets = [
    acts[0].zoomFocus.start + 3.0,
    Number(o1) + acts[1].zoomFocus.start + 3.0,
    Number(o2) + acts[2].zoomFocus.start + 3.0,
    Number(o3) + acts[3].zoomFocus.start + 2.5
  ];
  for (let i = 0; i < acts.length; i++) {
    execFileSync(CAPPTIVO_FFMPEG, ['-y', '-ss', offsets[i].toFixed(2), '-i', outS2, '-frames:v', '1', path.join(framesDir, `${acts[i].id}_zoom.png`)], { stdio: 'ignore' });
  }
  console.log('✅ Extracted 4 peak-zoom verification keyframes in scratch/video_s2_final/frames/');
}

main().catch((err) => {
  console.error('❌ Final Walkthrough build failed:', err);
  process.exit(1);
});
