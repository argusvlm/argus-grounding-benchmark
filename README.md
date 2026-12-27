# Argus Grounding Benchmark

A **zero-dependency, reproducible** Node.js 18+ benchmark harness for measuring end-to-end HTTP latency, pixel localization error, hit rate, and billed cost across hosted visual grounding APIs (**Argus**, **Moondream**, and **OpenAI Vision**) on synthetic UI Automation / Canvas QA fixtures.

> Because vendor-reported numbers vary by region, prompt phrasing, and network path, this repository ships deterministic fixture generation and open evaluation code so any team can measure real p50/p95 latency and accuracy directly from their own runner.

---

## Quick Start (2 Minutes)

```bash
# 1. Generate 3 deterministic 800x500 PNG UI fixtures + ground-truth manifest
node generate_samples.mjs

# 2. Verify fixtures offline (no API key required)
node bench.mjs --dry-run

# 3. Run live benchmark against Argus (40 free Credits on signup at dashboard.argusvlm.com)
export ARGUS_API_KEY="ag_live_YOUR_KEY"
node bench.mjs --provider argus --runs 5

# 4. Optionally compare against Moondream or OpenAI Vision from the same runner
export MOONDREAM_API_KEY="md_YOUR_KEY"
node bench.mjs --provider moondream --runs 5

export OPENAI_API_KEY="sk-YOUR_KEY"
node bench.mjs --provider openai --runs 5
```

---

## Synthetic Test Fixtures (`800×500` PNG)

| Case ID | Task | Scenario | Ground-Truth Tolerance |
|---|---|---|---:|
| `canvas-toolbar-click` | `point` | Primary indigo action button on a whiteboard dark toolbar | `72 px` |
| `whiteboard-node-drag` | `spatial-drag` | Draggable emerald node block to outlined target slot | `60 px` |
| `chart-bar-select` | `point` | Tallest highlighted Q4 bar in an embedded bar chart | `55 px` |

---

## Measurement Methodology

- **Latency (`p50` / `p95 HTTP ms`)**: Full client-side wall-clock round-trip using `performance.now()`, including TLS reuse, upload payload, inference, and JSON decode. Run from the same cloud region as your Playwright or ADB workers.
- **Pixel Error (`Mean Error px`)**: Euclidean distance between returned normalized `[0..1]` coordinates and ground-truth center projected onto the `800×500` fixture.
- **Recorded Cost (`USD`)**: Directly logs `costCredits / 1000` returned by Argus (`$0.004` grid, `$0.006` spatial/drag/point, `$0` on misses or low-confidence responses). For providers that do not return per-call USD in the response body, verify token/request billing inside their dashboard.

---

## Related Documentation & Official Resources

- **Public REST API Reference**: https://argusvlm.com/docs/api
- **Free Sandbox (40 Credits, no card)**: https://dashboard.argusvlm.com/login?mode=register
- **Playwright Integration Guide**: https://argusvlm.com/integrations/playwright
- **Android & ADB Guide**: https://argusvlm.com/integrations/android-adb
- **Argus vs Moondream**: https://argusvlm.com/compare/moondream
- **Argus vs GPT-4o Vision**: https://argusvlm.com/compare/gpt-4o-vision
- **Open-Source Playwright Starter**: https://github.com/argusvlm/argus-playwright-starter
- **MCP Thin Clients (`argus-mcp` / `argus-adb-mcp`)**: https://github.com/argusvlm/argus-mcp
