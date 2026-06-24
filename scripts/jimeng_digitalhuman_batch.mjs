#!/usr/bin/env node
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, "..");
const WORKER = path.join(__dirname, "jimeng_digitalhuman_replay.mjs");

const args = parseArgs(process.argv.slice(2));

if (args.help || !args.manifest) {
  printHelp();
  process.exit(args.help ? 0 : 1);
}

const manifestPath = path.resolve(args.manifest);
const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
const baseDir = path.resolve(args["base-dir"] || manifest.base_dir || process.cwd());
const items = Array.isArray(manifest) ? manifest : manifest.items || [];
if (!items.length) {
  throw new Error(`No batch items found in ${manifestPath}`);
}

const concurrency = Math.max(1, Number(args.concurrency || manifest.concurrency || 1));
const dryRun = Boolean(args["dry-run"]);
const runId =
  args["run-id"] ||
  new Date().toISOString().replace(/[-:]/g, "").replace(/\..+$/, "").replace("T", "_");
const runDir = path.resolve(args["run-dir"] || path.join(baseDir, "jimeng_digitalhuman_runs", runId));
const downloadDir = path.resolve(
  args["download-dir"] || manifest.download_dir || path.join(baseDir, "jimeng_digitalhuman_runs", "results", runId),
);
const pollIntervalMs = String(args["poll-interval-ms"] || manifest.poll_interval_ms || 30000);
const maxPolls = String(args["max-polls"] || manifest.max_polls || 40);

fs.mkdirSync(runDir, { recursive: true });
fs.mkdirSync(downloadDir, { recursive: true });

const summary = {
  run_id: runId,
  created_at: new Date().toISOString(),
  manifest: manifestPath,
  concurrency,
  dry_run: dryRun,
  run_dir: runDir,
  download_dir: downloadDir,
  base_dir: baseDir,
  items: [],
};

let nextIndex = 0;
let active = 0;
let failed = false;

await new Promise((resolve) => {
  function launchMore() {
    while (active < concurrency && nextIndex < items.length) {
      const index = nextIndex;
      nextIndex += 1;
      active += 1;
      runItem(items[index], index)
        .catch((error) => {
          failed = true;
          summary.items.push({
            index,
            id: itemId(items[index], index),
            ok: false,
            error: error.message,
          });
        })
        .finally(() => {
          active -= 1;
          writeSummary();
          launchMore();
          if (active === 0 && nextIndex >= items.length) resolve();
        });
    }
  }
  launchMore();
});

summary.finished_at = new Date().toISOString();
summary.ok = !failed && summary.items.every((item) => item.ok);
writeSummary();
console.log(JSON.stringify(summary, null, 2));
process.exit(summary.ok ? 0 : 1);

async function runItem(item, index) {
  const id = itemId(item, index);
  if (!item.audio_file) {
    throw new Error(`Item ${id} missing audio_file`);
  }

  const outputBody = path.join(runDir, `${id}_body.json`);
  const logPath = path.join(runDir, `${id}.log`);
  const startedAt = new Date().toISOString();

  const childArgs = [
    WORKER,
    "--output",
    outputBody,
    "--download-dir",
    downloadDir,
    "--poll-interval-ms",
    pollIntervalMs,
    "--max-polls",
    maxPolls,
  ];

  if (dryRun) {
    addOptional(childArgs, "--audio-vid", item.audio_vid || `dryrun_audio_${id}`);
  } else {
    childArgs.push("--audio-file", resolveInput(item.audio_file));
  }

  addOptional(childArgs, "--image-uri", item.image_uri);
  addOptional(childArgs, "--image-width", item.image_width);
  addOptional(childArgs, "--image-height", item.image_height);
  addOptional(childArgs, "--prompt", item.prompt || manifest.prompt);
  addOptional(childArgs, "--model-req-key", item.model_req_key || manifest.model_req_key);
  addOptional(childArgs, "--mode", item.mode || manifest.mode);
  addOptional(childArgs, "--workspace-id", item.workspace_id || manifest.workspace_id);
  addOptional(childArgs, "--reference-type", item.reference_type || manifest.reference_type);
  if (dryRun && (item.video_file || manifest.video_file) && !(item.video_vid || manifest.video_vid)) {
    addOptional(childArgs, "--video-vid", `dryrun_video_${id}`);
  } else {
    addOptional(childArgs, "--video-vid", item.video_vid || manifest.video_vid);
    addOptional(childArgs, "--video-file", item.video_file || manifest.video_file ? resolveInput(item.video_file || manifest.video_file) : "");
  }
  addOptional(childArgs, "--video-name", item.video_name || manifest.video_name);
  addOptional(childArgs, "--supported-modes", item.supported_modes || manifest.supported_modes);
  addOptional(childArgs, "--benefit-type", item.benefit_type || manifest.benefit_type);

  if (!dryRun) {
    childArgs.push("--submit", "--poll");
  }

  const logStream = fs.createWriteStream(logPath, { flags: "w" });
  const result = await runProcess(process.execPath, childArgs, logStream);
  const logText = fs.readFileSync(logPath, "utf8");
  const record = {
    index,
    id,
    ok: result.code === 0,
    exit_code: result.code,
    started_at: startedAt,
    finished_at: new Date().toISOString(),
    audio_file: item.audio_file,
    output_body: outputBody,
    log_path: logPath,
    submit_id: matchOne(logText, /submit_id:\s*([0-9a-f-]{36})/),
    audio_vid: matchOne(logText, /audio_vid:\s*([a-zA-Z0-9_-]+)/),
    output_video: matchOne(logText, /"output_path":\s*"([^"]+\.mp4)"/),
  };
  summary.items.push(record);
  if (!record.ok) failed = true;
}

function runProcess(command, childArgs, logStream) {
  return new Promise((resolve) => {
    const child = spawn(command, childArgs, {
      cwd: ROOT,
      env: process.env,
      stdio: ["ignore", "pipe", "pipe"],
    });
    child.stdout.pipe(logStream, { end: false });
    child.stderr.pipe(logStream, { end: false });
    child.on("close", (code) => {
      logStream.end(() => resolve({ code }));
    });
  });
}

function resolveInput(value) {
  if (!value) return "";
  return path.isAbsolute(value) ? value : path.resolve(baseDir, value);
}

function addOptional(argv, flag, value) {
  if (value === undefined || value === null || value === "") return;
  argv.push(flag, String(value));
}

function itemId(item, index) {
  return String(item.id || `item_${String(index + 1).padStart(3, "0")}`).replace(/[^a-zA-Z0-9_-]/g, "_");
}

function matchOne(text, pattern) {
  const match = text.match(pattern);
  return match ? match[1] : "";
}

function writeSummary() {
  fs.writeFileSync(path.join(runDir, "summary.json"), `${JSON.stringify(summary, null, 2)}\n`);
}

function parseArgs(argv) {
  const parsed = {};
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (!arg.startsWith("--")) continue;
    const key = arg.slice(2);
    const next = argv[i + 1];
    if (!next || next.startsWith("--")) {
      parsed[key] = true;
    } else {
      parsed[key] = next;
      i += 1;
    }
  }
  return parsed;
}

function printHelp() {
  console.log(`
Usage:
  node scripts/jimeng_digitalhuman_batch.mjs --manifest batch/manifest.json --concurrency 2

Manifest shape:
  {
    "concurrency": 2,
    "items": [
      { "id": "teacher_001", "audio_file": "assets/teacher_audio_001.mp3" }
    ]
  }

Requires one of:
  JIMENG_SESSIONID, JIMENG_COOKIE, or .jimeng_sessionid.local

Useful flags:
  --dry-run
  --base-dir /path/to/project
  --download-dir results/digitalhuman_quick_batch
  --poll-interval-ms 30000
  --max-polls 40
`);
}
