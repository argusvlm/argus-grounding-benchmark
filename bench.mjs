#!/usr/bin/env node
/**
 * Reproducible latency & pixel-accuracy benchmark harness for hosted visual grounding APIs.
 * Supports: --provider argus | moondream | openai, --runs N, --dry-run
 * Zero external dependencies (Node.js 18+).
 */
import fs from 'node:fs';
import path from 'node:path';

function parseArgs(argv) {
  const opts = { provider: 'argus', runs: 3, dryRun: false, manifest: 'samples/manifest.json' };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--dry-run') opts.dryRun = true;
    else if (a === '--provider' && argv[i + 1]) opts.provider = argv[++i];
    else if (a === '--runs' && argv[i + 1]) opts.runs = Math.max(1, Number(argv[++i]) || 1);
    else if (a === '--manifest' && argv[i + 1]) opts.manifest = argv[++i];
  }
  return opts;
}

function percentile(values, p) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return Math.round(sorted[idx]);
}

function distPx(ax, ay, bx, by, w, h) {
  return Math.hypot((ax - bx) * w, (ay - by) * h);
}

async function callArgus(testCase, dataUrl, apiKey) {
  const t0 = performance.now();
  const resp = await fetch('https://api.argusvlm.com/v1/solve', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      model: 'argus',
      task: testCase.task,
      prompt: testCase.prompt,
      imageBase64: dataUrl
    })
  });
  const ms = performance.now() - t0;
  const json = await resp.json().catch(() => ({}));
  const answer = json?.data?.answer || json?.answer || {};
  const billedUsd = Number(json.costCredits || 0) / 1000;
  if (!resp.ok || !json.ok) return { ok: false, ms, billedUsd, error: json.resultCode || `HTTP ${resp.status}` };
  if (testCase.expected.type === 'drag') {
    const to = answer.to;
    if (!Array.isArray(to) || to.length < 2) return { ok: false, ms, billedUsd, error: 'missing_to' };
    return { ok: true, ms, billedUsd, x: Number(to[0]), y: Number(to[1]) };
  }
  const pt = answer.point;
  if (!Array.isArray(pt) || pt.length < 2) return { ok: false, ms, billedUsd, error: 'missing_point' };
  return { ok: true, ms, billedUsd, x: Number(pt[0]), y: Number(pt[1]) };
}

async function callMoondream(testCase, dataUrl, apiKey) {
  const t0 = performance.now();
  const resp = await fetch('https://api.moondream.ai/v1/point', {
    method: 'POST',
    headers: {
      'X-Moondream-Auth': apiKey,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ image_url: dataUrl, object: testCase.prompt })
  });
  const ms = performance.now() - t0;
  const json = await resp.json().catch(() => ({}));
  const pt = (json.points || [])[0];
  if (!resp.ok || !pt) return { ok: false, ms, billedUsd: 0, error: `HTTP ${resp.status}` };
  return { ok: true, ms, billedUsd: 0, x: Number(pt.x), y: Number(pt.y) };
}

async function callOpenAI(testCase, dataUrl, apiKey) {
  const t0 = performance.now();
  const prompt = `${testCase.prompt}. Return ONLY JSON {"x":0..1,"y":0..1} for the target center.`;
  const resp = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      model: process.env.OPENAI_MODEL || 'gpt-4o-mini',
      temperature: 0,
      messages: [
        {
          role: 'user',
          content: [
            { type: 'text', text: prompt },
            { type: 'image_url', image_url: { url: dataUrl } }
          ]
        }
      ]
    })
  });
  const ms = performance.now() - t0;
  const json = await resp.json().catch(() => ({}));
  const text = json?.choices?.[0]?.message?.content || '';
  const m = text.match(/\{[\s\S]*?\}/);
  if (!resp.ok || !m) return { ok: false, ms, billedUsd: 0, error: `HTTP ${resp.status}` };
  try {
    const pt = JSON.parse(m[0]);
    return { ok: true, ms, billedUsd: 0, x: Number(pt.x), y: Number(pt.y) };
  } catch {
    return { ok: false, ms, billedUsd: 0, error: 'bad_json' };
  }
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const manifestPath = path.resolve(opts.manifest);
  if (!fs.existsSync(manifestPath)) {
    console.error(`Manifest not found: ${manifestPath}. Run "node generate_samples.mjs" first.`);
    process.exit(1);
  }
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  const baseDir = path.dirname(manifestPath);

  for (const c of manifest.cases) {
    const fp = path.join(baseDir, c.file);
    if (!fs.existsSync(fp)) {
      console.error(`Missing fixture image: ${fp}`);
      process.exit(1);
    }
    const header = fs.readFileSync(fp).subarray(0, 4);
    if (header[0] !== 0x89 || header[1] !== 0x50 || header[2] !== 0x4e || header[3] !== 0x47) {
      console.error(`Invalid PNG signature: ${fp}`);
      process.exit(1);
    }
  }

  if (opts.dryRun) {
    console.log(`DRY-RUN OK | provider=${opts.provider} | runs=${opts.runs} | cases=${manifest.cases.length} | size=${manifest.width}x${manifest.height}`);
    for (const c of manifest.cases) {
      console.log(`  - ${c.id} (${c.task}): tol=${c.expected.tolPx}px | prompt="${c.prompt}"`);
    }
    return;
  }

  const keyEnv = opts.provider === 'argus' ? 'ARGUS_API_KEY' : opts.provider === 'moondream' ? 'MOONDREAM_API_KEY' : 'OPENAI_API_KEY';
  const apiKey = process.env[keyEnv];
  if (!apiKey) {
    console.error(`Missing environment variable ${keyEnv} for provider=${opts.provider}`);
    process.exit(1);
  }
  const runner = opts.provider === 'argus' ? callArgus : opts.provider === 'moondream' ? callMoondream : callOpenAI;

  const latencies = [];
  const errorsPx = [];
  let hits = 0;
  let total = 0;
  let totalBilled = 0;

  for (const c of manifest.cases) {
    const png = fs.readFileSync(path.join(baseDir, c.file));
    const dataUrl = `data:image/png;base64,${png.toString('base64')}`;
    for (let i = 0; i < opts.runs; i += 1) {
      total += 1;
      const res = await runner(c, dataUrl, apiKey);
      latencies.push(res.ms);
      totalBilled += res.billedUsd || 0;
      if (res.ok) {
        const tx = c.expected.type === 'drag' ? c.expected.toX : c.expected.x;
        const ty = c.expected.type === 'drag' ? c.expected.toY : c.expected.y;
        const err = distPx(res.x, res.y, tx, ty, manifest.width, manifest.height);
        errorsPx.push(err);
        if (err <= c.expected.tolPx) hits += 1;
      }
    }
  }

  const meanErr = errorsPx.length ? (errorsPx.reduce((a, b) => a + b, 0) / errorsPx.length).toFixed(1) : 'n/a';
  console.log('\n| Provider | Samples | Hit Rate | p50 HTTP (ms) | p95 HTTP (ms) | Mean Error (px) | Recorded Cost (USD) |');
  console.log('|---|---:|---:|---:|---:|---:|---:|');
  console.log(`| \`${opts.provider}\` | ${total} | ${((hits / total) * 100).toFixed(1)}% | ${percentile(latencies, 50)} | ${percentile(latencies, 95)} | ${meanErr} | $${totalBilled.toFixed(4)} |`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
