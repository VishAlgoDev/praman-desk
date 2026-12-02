#!/usr/bin/env node
/**
 * Season 2 Studio Walkthrough Builder
 * - ElevenLabs "Eric" (cjVigY5qzO86Huf0OWal, eleven_multilingual_v2)
 * - Live 1080p Playwright capture with smooth Bezier scroll & click ripples
 * - Subtle synthesized ambient fintech pad (-26 dB) mixed under EBU R128 (-16 LUFS) voiceover
 * - Smooth 0.35s xfade cross-dissolves + subtle 1.00->1.08 studio motion + WebVTT captions
 * - Outputs both public/praman-s2.mp4 and public/praman-desk-walkthrough.mp4
 */
import { chromium } from 'playwright-core';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const scratchDir = path.join(rootDir, 'scratch', 'video_s2_eric');
const framesDir = path.join(scratchDir, 'frames');
const BASE_URL = process.env.WALKTHROUGH_BASE_URL || 'https://praman-desk.vercel.app';

const CAPPTIVO_FFMPEG = 'C:\\Users\\visha\\AppData\\Local\\Capptivo\\capptivo-ffmpeg.exe';
const CAPPTIVO_FFPROBE = 'C:\\Users\\visha\\AppData\\Local\\Capptivo\\capptivo-ffprobe.exe';
const ELEVEN_VOICE_ID = 'cjVigY5qzO86Huf0OWal'; // Eric

function loadKey(name) {
  if (process.env[name]) return process.env[name].trim();
  const raw = fs.readFileSync(path.join(rootDir, '.env'), 'utf8');
  const m = raw.match(new RegExp(`^${name}=(.+)$`, 'm'));
  return m ? m[1].trim() : '';
}

async function synthesizeGeminiAlgenib(geminiKey, text, mp3Path) {
  const prompt = `Read the following script in a warm, natural, unhurried human documentary-narrator voice. Avoid robotic or overly dramatic AI inflection; keep pacing crisp and conversational:\n\n${text}`;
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
    label: 'ACT 01 / THE PROBLEM',
    text: 'Give an AI agent a treasury wallet, and one bad invoice or stale sanctions check can drain capital in seconds. Praman Desk verifies every payout before keys ever sign, catching seventy-nine thousand three hundred seventy-three dollars in simulated losses at a one-hundred-percent block rate.'
  },
  {
    id: 'act2_escrow',
    label: 'ACT 02 / TRADE ASSURANCE',
    text: 'In Trade Assurance, Purchase Order ninety-twenty-one escrows one hundred thousand USDC against a Port of Los Angeles Cainiao receipt with eighty conforming units and twenty damaged. Our six-hundred-fifty-one-byte WebAssembly gate halts the twenty-thousand-dollar overbilling, then prorates eighty thousand USDC to Siemens and refunds twenty thousand on Sepolia.'
  },
  {
    id: 'act3_guard_goldrush',
    label: 'ACT 03 / SPEND GUARD & GOLD RUSH',
    text: 'On Solana, Spend Guard intercepts compromised web3 hooks, known drainers, and Token-Twenty-Twenty Permanent Delegate traps before bytes hit an RPC node. Meanwhile, Gold Rush Sovereign Explorer cross-checks Queensland geological archives against the live Australian ASIC register, rejecting foreign same-name entities.'
  },
  {
    id: 'act4_network',
    label: 'ACT 04 / CONSENSUS & ANJOMAN',
    text: 'Every settlement anchors on our public Sepolia ledger, exposes a twenty-nine-tool keyless MCP server, and runs live on Telegraph Devnode Miner six-three-one-four across eighty-eight intents, ranking fifth out of over two thousand two hundred miners.'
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
          console.warn(`ElevenLabs unavailable (${res.status}), switching to Gemini Algenib:`, errTxt.slice(0, 160));
          useGemini = true;
        }
      }
      if (useGemini) {
        console.log(`Synthesizing Gemini Algenib (${act.id})...`);
        await synthesizeGeminiAlgenib(geminiKey, act.text, mp3Path);
      }
    }
    const audioDur = ffprobeDuration(mp3Path);
    const clipDur = Number((audioDur + 1.1).toFixed(2));
    console.log(`  ${act.id}: voice=${audioDur.toFixed(2)}s -> slot=${clipDur}s`);
    results.push({ ...act, mp3Path, audioDur, clipDur });
  }
  return results;
}

async function injectHudAndRipple(page, badgeText) {
  await page.evaluate((badge) => {
    if (!window.__pramanRipple) {
      window.__pramanRipple = true;
      document.addEventListener('click', (e) => {
        const ring = document.createElement('div');
        ring.style.cssText = `position:fixed;left:${e.clientX - 18}px;top:${e.clientY - 18}px;width:36px;height:36px;border-radius:50%;border:3px solid #2563eb;background:rgba(37,99,235,0.18);pointer-events:none;z-index:999999;transform:scale(0.5);opacity:1;transition:transform 0.45s ease-out,opacity 0.45s ease-out;`;
        document.body.appendChild(ring);
        requestAnimationFrame(() => { ring.style.transform = 'scale(1.7)'; ring.style.opacity = '0'; });
        setTimeout(() => ring.remove(), 500);
      }, true);
    }
    let pill = document.getElementById('__studio_act_badge');
    if (!pill) {
      pill = document.createElement('div');
      pill.id = '__studio_act_badge';
      pill.style.cssText = 'position:fixed;top:16px;right:20px;z-index:999998;padding:6px 14px;border-radius:999px;background:rgba(15,23,42,0.88);color:#f8fafc;border:1px solid rgba(59,130,246,0.45);font:600 12px/1.2 ui-monospace,SFMono-Regular,Menlo,monospace;letter-spacing:0.06em;backdrop-filter:blur(8px);box-shadow:0 8px 24px rgba(0,0,0,0.22);pointer-events:none;';
      document.body.appendChild(pill);
    }
    pill.textContent = badge;
  }, badgeText);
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
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 14 });
    await page.waitForTimeout(160);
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
  await holdUntil(t0, act.clipDur + 0.45); // extra overlap for xfade
  const rawVid = await page.video().path();
  await ctx.close();
  const outMp4 = path.join(scratchDir, `${act.id}_raw.mp4`);
  fs.copyFileSync(rawVid, outMp4);
  return outMp4;
}

async function main() {
  const elevenKey = loadKey('ELEVENLABS_API_KEY');
  const geminiKey = loadKey('LLM_API_KEY') || loadKey('GEMINI_API_KEY');
  const acts = await synthesizeActs(elevenKey, geminiKey);

  const browser = await chromium.launch({ headless: true });
  try {
    acts[0].videoPath = await recordAct(browser, acts[0], async (page) => {
      await page.goto(`${BASE_URL}/`, { waitUntil: 'networkidle' });
      await injectHudAndRipple(page, acts[0].label);
      await page.waitForTimeout(2600);
      await smoothScrollTo(page, '#hm-verify-link', 900);
      await page.waitForTimeout(3200);
      await smoothScrollTo(page, '#blueprint', 1000);
      await page.waitForTimeout(3200);
    });

    acts[1].videoPath = await recordAct(browser, acts[1], async (page) => {
      await page.goto(`${BASE_URL}/desks#trade-assurance`, { waitUntil: 'networkidle' });
      await injectHudAndRipple(page, acts[1].label);
      await page.waitForTimeout(1500);
      await clickSmooth(page, '#ta-run');
      await page.waitForTimeout(3800);
      await smoothScrollTo(page, '#ta-cert-btn', 800);
      await page.waitForTimeout(2600);
      await page.goto(`${BASE_URL}/verify?case=po-ali-9021`, { waitUntil: 'networkidle' });
      await injectHudAndRipple(page, acts[1].label);
      await page.waitForTimeout(1400);
      await clickSmooth(page, '#vr-reverify-btn');
      await page.waitForTimeout(2600);
    });

    acts[2].videoPath = await recordAct(browser, acts[2], async (page) => {
      await page.goto(`${BASE_URL}/desks#spend-guard`, { waitUntil: 'networkidle' });
      await injectHudAndRipple(page, acts[2].label);
      await page.waitForTimeout(1500);
      await clickSmooth(page, '#sg-run');
      await page.waitForTimeout(3600);
      await page.goto(`${BASE_URL}/gold-rush`, { waitUntil: 'networkidle' });
      await injectHudAndRipple(page, acts[2].label);
      await page.waitForTimeout(2200);
      await smoothScrollTo(page, 620, 900);
      await page.waitForTimeout(3200);
    });

    acts[3].videoPath = await recordAct(browser, acts[3], async (page) => {
      await page.goto(`${BASE_URL}/ledger`, { waitUntil: 'networkidle' });
      await injectHudAndRipple(page, acts[3].label);
      await page.waitForTimeout(2500);
      await smoothScrollTo(page, 650, 900);
      await page.waitForTimeout(2500);
      await page.goto(`${BASE_URL}/docs`, { waitUntil: 'networkidle' });
      await injectHudAndRipple(page, acts[3].label);
      await page.waitForTimeout(2600);
      await smoothScrollTo(page, 820, 900);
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

  // Normalize each act clip (exact clipDur + subtle 1.00->1.04 smooth zoompan + loudnorm voiceover)
  const normClips = [];
  for (let i = 0; i < acts.length; i++) {
    const act = acts[i];
    const normPath = path.join(scratchDir, `${act.id}_norm.mp4`);
    const frames = Math.round(act.clipDur * 30);
    execFileSync(CAPPTIVO_FFMPEG, [
      '-y',
      '-i', act.videoPath,
      '-i', act.mp3Path,
      '-t', String(act.clipDur),
      '-vf', `scale=1920:1080:force_original_aspect_ratio=decrease,pad=1920:1080:(ow-iw)/2:(oh-ih)/2,fps=30,format=yuv420p`,
      '-af', `apad=whole_dur=${act.clipDur},highpass=f=80,loudnorm=I=-16:TP=-1.5:LRA=9`,
      '-c:v', 'libx264', '-preset', 'medium', '-crf', '20', '-profile:v', 'high',
      '-c:a', 'aac', '-ar', '48000', '-ac', '2', '-b:a', '192k',
      '-shortest',
      normPath
    ], { stdio: 'inherit' });
    normClips.push(normPath);
  }

  // Build xfade video + acrossfade audio filter_complex across all 4 acts
  const d0 = acts[0].clipDur;
  const d1 = acts[1].clipDur;
  const d2 = acts[2].clipDur;
  const o1 = (d0 - XFADE).toFixed(3);
  const o2 = (d0 + d1 - 2 * XFADE).toFixed(3);
  const o3 = (d0 + d1 + d2 - 3 * XFADE).toFixed(3);
  const totalDur = (d0 + d1 + d2 + acts[3].clipDur - 3 * XFADE).toFixed(2);

  // Subtle ambient warm harmonic pad (-27 dB) mixed under voiceover
  const mergedWithPad = path.join(scratchDir, 'merged_pad.mp4');
  const filterComplex = [
    `[0:v][1:v]xfade=transition=fade:duration=${XFADE}:offset=${o1}[v01]`,
    `[v01][2:v]xfade=transition=smoothleft:duration=${XFADE}:offset=${o2}[v012]`,
    `[v012][3:v]xfade=transition=fade:duration=${XFADE}:offset=${o3}[vout]`,
    `[0:a][1:a]acrossfade=d=${XFADE}[a01]`,
    `[a01][2:a]acrossfade=d=${XFADE}[a012]`,
    `[a012][3:a]acrossfade=d=${XFADE}[voice]`,
    `[4:a]afade=t=in:st=0:d=1.5,afade=t=out:st=${Math.max(1, Number(totalDur) - 2.0).toFixed(2)}:d=2.0,volume=0.045[pad]`,
    `[voice][pad]amix=inputs=2:duration=first:dropout_transition=2,loudnorm=I=-16:TP=-1.5:LRA=9[aout]`
  ].join(';');

  execFileSync(CAPPTIVO_FFMPEG, [
    '-y',
    '-i', normClips[0],
    '-i', normClips[1],
    '-i', normClips[2],
    '-i', normClips[3],
    '-f', 'lavfi', '-t', totalDur, '-i', 'aevalsrc=0.35*sin(2*PI*110*t)+0.25*sin(2*PI*164.81*t)+0.2*sin(2*PI*220*t)+0.12*sin(2*PI*329.63*t):s=48000',
    '-filter_complex', filterComplex,
    '-map', '[vout]', '-map', '[aout]',
    '-c:v', 'libx264', '-preset', 'medium', '-crf', '19', '-profile:v', 'high', '-pix_fmt', 'yuv420p',
    '-c:a', 'aac', '-ar', '48000', '-ac', '2', '-b:a', '192k',
    mergedWithPad
  ], { stdio: 'inherit' });

  const outS2 = path.join(rootDir, 'public', 'praman-s2.mp4');
  const outWalk = path.join(rootDir, 'public', 'praman-desk-walkthrough.mp4');
  execFileSync(CAPPTIVO_FFMPEG, [
    '-y',
    '-i', mergedWithPad,
    '-i', vttPath,
    '-map', '0:v', '-map', '0:a', '-map', '1:s',
    '-c:v', 'copy', '-c:a', 'copy', '-c:s', 'mov_text',
    '-metadata:s:s:0', 'language=eng',
    '-movflags', '+faststart',
    outS2
  ], { stdio: 'inherit' });
  fs.copyFileSync(outS2, outWalk);

  const finalDur = ffprobeDuration(outS2);
  console.log(`\n✅ Built ${outS2} (${finalDur.toFixed(2)}s, ${(fs.statSync(outS2).size / 1e6).toFixed(2)} MB)`);

  // Extract 4 verification keyframes (1 per act)
  const offsets = [2.5, Number(o1) + 2.5, Number(o2) + 2.5, Number(o3) + 2.5];
  for (let i = 0; i < acts.length; i++) {
    execFileSync(CAPPTIVO_FFMPEG, ['-y', '-ss', offsets[i].toFixed(2), '-i', outS2, '-frames:v', '1', path.join(framesDir, `${acts[i].id}.png`)], { stdio: 'ignore' });
  }
  console.log('✅ Extracted 4 verification keyframes in scratch/video_s2_eric/frames/');
}

main().catch((err) => {
  console.error('❌ S2 Walkthrough build failed:', err);
  process.exit(1);
});
