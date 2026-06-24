#!/usr/bin/env node
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, "..");
const args = parseArgs(process.argv.slice(2));

loadEnvFile(args["env-file"]);

const DEFAULT_TEMPLATE = path.join(
  ROOT,
  "references",
  "digitalhuman_image_quick_template.json",
);

const DEFAULT_OUTPUT = path.join(
  process.cwd(),
  "jimeng_digitalhuman_runs",
  "jimeng_digitalhuman_quick_replay_dryrun_latest.json",
);

const DEFAULT_PROMPT =
  "参考上传素材中的人物，保持同一个人物身份、同一张脸、同样发型、服装、背景、光线、机位、构图和人物大小。人物自然面对镜头讲话，嘴型与上传音频同步，表情自然平静，轻微眨眼，自然呼吸，头部只有很小幅度自然动作。不要夸张表演，不要大幅度转头，不要身体晃动。不要字幕、文字、logo、水印，不要换脸，不要改变年龄、衣服、背景或镜头距离。";
const DEFAULT_IMAGE_URI = "REPLACE_WITH_UPLOADED_IMAGE_URI";
const DEFAULT_WEB_ID = args["web-id"] || process.env.JIMENG_WEB_ID || generateWebId();

const DEFAULT_GENERATE_URL =
  `https://jimeng.jianying.com/mweb/v1/aigc_draft/generate?aid=513695&device_platform=web&region=cn&webId=${DEFAULT_WEB_ID}&da_version=3.3.20&os=mac&web_component_open_flag=1&commerce_with_input_video=1&web_version=7.5.0&aigc_features=app_lip_sync`;

const DEFAULT_QUEUE_URL =
  "https://jimeng.jianying.com/mweb/v1/get_history_queue_info?aid=513695&web_version=7.5.0&da_version=3.3.20&aigc_features=app_lip_sync";

const DEFAULT_HISTORY_URL =
  `https://jimeng.jianying.com/mweb/v1/get_history_by_ids?aid=513695&device_platform=web&region=cn&webId=${DEFAULT_WEB_ID}&da_version=3.3.20&web_version=7.5.0&aigc_features=app_lip_sync`;

if (args.help) {
  printHelp();
  process.exit(0);
}

const templatePath = args.template || DEFAULT_TEMPLATE;
const outputPath = args.output || DEFAULT_OUTPUT;
const runLogDir = path.dirname(path.resolve(outputPath));
const submit = Boolean(args.submit);
const poll = Boolean(args.poll);
const uploadAudioOnly = Boolean(args["upload-audio-only"]);
const uploadVideoOnly = Boolean(args["upload-video-only"]);
const browserSnippet = Boolean(args["browser-snippet"]);
const browserWorker = Boolean(args["browser-worker"]);
const count = Math.max(1, Number(args.count || 1));
const intervalMs = Math.max(0, Number(args["interval-ms"] || 3000));
const audioFile = args["audio-file"];
const videoFile = args["video-file"];
const downloadDir =
  args["download-dir"] || path.join(process.cwd(), "jimeng_digitalhuman_runs", "results");
const maxPolls = Math.max(1, Number(args["max-polls"] || 20));
const pollIntervalMs = Math.max(1000, Number(args["poll-interval-ms"] || 30_000));

const referenceType =
  args["reference-type"] || (videoFile || args["video-vid"] ? "video" : "image");
const imageUri =
  args["image-uri"] || DEFAULT_IMAGE_URI;
const imageWidth = Number(args["image-width"] || 1080);
const imageHeight = Number(args["image-height"] || 1920);
const DEFAULT_AUDIO_VID = "REPLACE_WITH_AUDIO_VID";
let audioVid = args["audio-vid"] || DEFAULT_AUDIO_VID;
const audioName = args["audio-name"] || "uploaded_audio";
let videoVid = args["video-vid"] || "";
const videoName = args["video-name"] || "reference_video";
let videoDurationMs = Number(args["video-duration-ms"] || 0);
const videoWidth = Number(args["video-width"] || 0);
const videoHeight = Number(args["video-height"] || 0);
const videoFps = Number(args["video-fps"] || 0);
let durationMs = Number(args["duration-ms"] || 7997);
let durationSeconds = Number(args["duration"] || durationMs / 1000);
const prompt = args.prompt || DEFAULT_PROMPT;
const modelReqKey =
  args["model-req-key"] ||
  (referenceType === "video" ? "dreamina_lib_sync_base" : "dreamina_lib_sync_image_quick_1.5");
const mode = args.mode || (referenceType === "video" ? "standard" : "hq_480");
const supportedModes = String(
  args["supported-modes"] || (referenceType === "video" ? "standard" : "hq,hq_480"),
)
  .split(",")
  .map((item) => item.trim())
  .filter(Boolean);
const benefitType =
  args["benefit-type"] ||
  (referenceType === "video" ? "lip_sync_avatar_std" : "lip_sync_avatar_omni_15_quick");
const workspaceId = Number(args["workspace-id"] || process.env.JIMENG_WORKSPACE_ID || 0);
const seed = String(args.seed || Math.floor(Math.random() * 1_000_000_000));

const needsCookie = submit || uploadAudioOnly || uploadVideoOnly;
const cookie = needsCookie ? getJimengCookie(args) : "";
if (needsCookie && !cookie) {
  throw new Error("Refusing to submit/upload: set JIMENG_COOKIE or JIMENG_SESSIONID first.");
}
if (submit && referenceType === "image" && imageUri === DEFAULT_IMAGE_URI) {
  throw new Error("Image mode submit requires --image-uri from an already uploaded Jimeng/ImageX image.");
}
if (submit && !audioFile && audioVid === DEFAULT_AUDIO_VID) {
  throw new Error("Submit requires --audio-file or --audio-vid.");
}

if (audioFile && (submit || uploadAudioOnly)) {
  const uploadedAudio = await uploadAudioToVod(audioFile, cookie);
  audioVid = uploadedAudio.vid;
  if (!args["duration-ms"] && uploadedAudio.videoMeta?.duration) {
    durationSeconds = uploadedAudio.videoMeta.duration;
    durationMs = Math.round(uploadedAudio.videoMeta.duration * 1000);
  }
  const audioUploadPath = path.join(path.dirname(outputPath), "jimeng_digitalhuman_quick_audio_upload_latest.json");
  fs.mkdirSync(path.dirname(audioUploadPath), { recursive: true });
  fs.writeFileSync(audioUploadPath, `${JSON.stringify({ created_at: new Date().toISOString(), input: audioFile, ...uploadedAudio }, null, 2)}\n`);
  console.log(`Uploaded audio: ${audioUploadPath}`);
  console.log(`audio_vid: ${audioVid}`);
  console.log(`audio_duration_ms: ${durationMs}`);
  if (uploadAudioOnly && !submit) {
    process.exit(0);
  }
}

if (videoFile && (submit || uploadVideoOnly)) {
  const uploadedVideo = await uploadAudioToVod(videoFile, cookie);
  videoVid = uploadedVideo.vid;
  if (!args["video-duration-ms"] && uploadedVideo.videoMeta?.duration) {
    videoDurationMs = Math.round(uploadedVideo.videoMeta.duration * 1000);
  }
  const videoUploadPath = path.join(path.dirname(outputPath), "jimeng_digitalhuman_quick_video_upload_latest.json");
  fs.mkdirSync(path.dirname(videoUploadPath), { recursive: true });
  fs.writeFileSync(videoUploadPath, `${JSON.stringify({ created_at: new Date().toISOString(), input: videoFile, ...uploadedVideo }, null, 2)}\n`);
  console.log(`Uploaded video: ${videoUploadPath}`);
  console.log(`video_vid: ${videoVid}`);
  console.log(`video_duration_ms: ${videoDurationMs}`);
  if (uploadVideoOnly && !submit) {
    process.exit(0);
  }
}

const body = buildReplayBody({
  templatePath,
  referenceType,
  imageUri,
  imageWidth,
  imageHeight,
  audioVid,
  audioName,
  videoVid,
  videoName,
  videoDurationMs,
  videoWidth,
  videoHeight,
  videoFps,
  durationMs,
  durationSeconds,
  prompt,
  modelReqKey,
  mode,
  supportedModes,
  benefitType,
  workspaceId,
  seed,
});

const dryRunEnvelope = {
  created_at: new Date().toISOString(),
  dry_run: !submit,
  submit_id: body.submit_id,
  endpoint: DEFAULT_GENERATE_URL,
  queue_endpoint: DEFAULT_QUEUE_URL,
  history_endpoint: DEFAULT_HISTORY_URL,
  core: summarizeBody(body),
  body,
};

fs.mkdirSync(runLogDir, { recursive: true });
fs.writeFileSync(outputPath, `${JSON.stringify(dryRunEnvelope, null, 2)}\n`);
console.log(`Wrote replay body: ${outputPath}`);
console.log(`submit_id: ${body.submit_id}`);
console.log(`model_req_key: ${modelReqKey}`);
console.log(`reference_type: ${referenceType}`);
if (referenceType === "image") console.log(`image_uri: ${imageUri}`);
if (referenceType === "video") console.log(`video_vid: ${videoVid}`);
console.log(`audio_vid: ${audioVid}`);

if (!submit) {
  if (browserSnippet) {
    const snippetPath =
      args["snippet-output"] ||
      path.join(runLogDir, "jimeng_digitalhuman_quick_browser_submit_snippet_latest.js");
    fs.writeFileSync(snippetPath, makeBrowserSnippet(body));
    console.log(`Wrote browser submit snippet: ${snippetPath}`);
    console.log("Paste it into the logged-in Jimeng page console only when you intend to spend credits.");
  }
  if (browserWorker) {
    const workerPath =
      args["worker-output"] ||
      path.join(runLogDir, "jimeng_digitalhuman_quick_browser_worker_latest.js");
    const workerBodies = Array.from({ length: count }, () => cloneBodyWithNewSubmitId(body));
    fs.writeFileSync(workerPath, makeBrowserWorkerSnippet(workerBodies, { intervalMs }));
    console.log(`Wrote browser worker snippet: ${workerPath}`);
    console.log(`Worker task count: ${workerBodies.length}`);
    console.log("Paste it into the logged-in Jimeng page console only when you intend to spend credits.");
  }
  console.log("Dry-run only. Add --submit and set JIMENG_COOKIE or JIMENG_SESSIONID to submit a real paid task.");
  process.exit(0);
}

const submitResponse = await jimengPost(DEFAULT_GENERATE_URL, body, cookie);
assertJimengSuccess(submitResponse, "aigc_draft/generate");
console.log(JSON.stringify({ submit_response: submitResponse }, null, 2));

const historyId = submitResponse?.data?.aigc_data?.history_record_id;
if (poll && !historyId) {
  throw new Error(`Submit succeeded but no history_record_id was returned for submit_id=${body.submit_id}`);
}
if (poll && historyId) {
  await pollHistory({
    cookie,
    historyId,
    submitId: body.submit_id,
    downloadDir,
    logDir: runLogDir,
    referenceType,
    mode,
    maxPolls,
    pollIntervalMs,
  });
}

function buildReplayBody(options) {
  const template = JSON.parse(fs.readFileSync(options.templatePath, "utf8"));
  const replay = structuredClone(template);
  const draft = JSON.parse(replay.draft_content);

  const submitId = crypto.randomUUID();
  const mainComponent = draft.component_list?.[0];
  if (!mainComponent?.abilities?.lip_sync) {
    throw new Error("Template draft_content does not contain component_list[0].abilities.lip_sync");
  }

  draft.id = crypto.randomUUID();
  draft.main_component_id = crypto.randomUUID();
  mainComponent.id = draft.main_component_id;
  mainComponent.metadata = {
    ...(mainComponent.metadata || {}),
    id: crypto.randomUUID(),
    created_time_in_ms: String(Date.now()),
  };

  mainComponent.abilities.id = crypto.randomUUID();

  const lipSync = mainComponent.abilities.lip_sync;
  lipSync.id = crypto.randomUUID();
  lipSync.reference_type = options.referenceType;
  lipSync.mode = options.mode;
  lipSync.supported_modes = options.supportedModes;
  lipSync.model_req_key = options.modelReqKey;
  lipSync.seed = options.seed;
  lipSync.prompt = options.prompt;
  lipSync.before_silence_millisecond = 0;
  lipSync.after_silence_millisecond = 0;

  if (options.referenceType === "video") {
    if (!options.videoVid) {
      throw new Error("reference_type=video requires --video-file or --video-vid");
    }
    delete lipSync.image;
    lipSync.video = {
      ...(lipSync.video || {}),
      id: crypto.randomUUID(),
      source_from: "upload",
      name: options.videoName,
      vid: options.videoVid,
      fps: options.videoFps,
      width: options.videoWidth,
      height: options.videoHeight,
      duration: options.videoDurationMs,
      cover_image_url: "",
    };
  } else {
    delete lipSync.video;
    lipSync.image = {
      ...(lipSync.image || {}),
      id: crypto.randomUUID(),
      source_from: "upload",
      platform_type: 1,
      name: "",
      image_uri: options.imageUri,
      uri: options.imageUri,
      width: options.imageWidth,
      height: options.imageHeight,
      format: "",
    };
  }

  lipSync.audio_before_conversion = {
    ...(lipSync.audio_before_conversion || {}),
    id: crypto.randomUUID(),
    source_from: "upload",
    vid: options.audioVid,
    duration: options.durationMs,
    name: "",
  };

  lipSync.audio = {
    ...(lipSync.audio || {}),
    id: crypto.randomUUID(),
    source_from: "upload",
    vid: options.audioVid,
    duration: options.durationMs,
    name: options.audioName,
  };

  lipSync.audio_resource_id = "";
  lipSync.audio_tone_id = "自定义音色";
  lipSync.audio_item_platform = 2;

  replay.submit_id = submitId;
  replay.draft_content = JSON.stringify(draft);
  replay.extend = {
    ...(replay.extend || {}),
    root_model: options.modelReqKey,
    workspace_id: options.workspaceId,
    m_video_commerce_info: {
      amount: options.durationSeconds,
      benefit_type: options.benefitType,
      resource_id: "generate_video",
      resource_id_type: "str",
      resource_sub_type: "aigc",
    },
    m_video_commerce_info_list: [
      {
        amount: options.durationSeconds,
        benefit_type: options.benefitType,
        resource_id: "generate_video",
        resource_id_type: "str",
        resource_sub_type: "aigc",
      },
    ],
  };

  const metrics = JSON.parse(replay.metrics_extra || "{}");
  metrics.originSubmitId = submitId;
  metrics.isRegenerate = false;
  metrics.detectedFaceCount = metrics.detectedFaceCount || 1;
  delete metrics.recommendedVoiceIds;
  metrics.sceneOptions = JSON.stringify([
    {
      type: "video",
      scene: "LipSync",
      modelReqKey: options.modelReqKey,
      videoDuration: options.durationSeconds,
      reportParams: {
        enterSource: "generate",
        vipSource: "generate",
        useVipFunctionDetailsReporterHoc: true,
      },
    },
  ]);
  replay.metrics_extra = JSON.stringify(metrics);
  replay.http_common_info = { aid: 513695 };

  return replay;
}

function cloneBodyWithNewSubmitId(body) {
  const cloned = structuredClone(body);
  const submitId = crypto.randomUUID();
  cloned.submit_id = submitId;
  const metrics = JSON.parse(cloned.metrics_extra || "{}");
  metrics.originSubmitId = submitId;
  cloned.metrics_extra = JSON.stringify(metrics);
  return cloned;
}

function summarizeBody(body) {
  const draft = JSON.parse(body.draft_content);
  const lipSync = draft.component_list[0].abilities.lip_sync;
  return {
    root_model: body.extend.root_model,
    benefit_type: body.extend.m_video_commerce_info.benefit_type,
    amount: body.extend.m_video_commerce_info.amount,
    workspace_id: body.extend.workspace_id,
    model_req_key: lipSync.model_req_key,
    mode: lipSync.mode,
    supported_modes: lipSync.supported_modes,
    reference_type: lipSync.reference_type,
    seed: lipSync.seed,
    image_uri: lipSync.image?.image_uri,
    video_vid: lipSync.video?.vid,
    video_duration: lipSync.video?.duration,
    audio_vid: lipSync.audio.vid,
    audio_duration: lipSync.audio.duration,
    prompt_chars: lipSync.prompt.length,
  };
}

async function jimengPost(url, payload, cookie) {
  const parsed = new URL(url);
  const deviceTime = Math.floor(Date.now() / 1000);
  const sign = generateSign(parsed.pathname, deviceTime);
  const response = await fetch(url, {
    method: "POST",
    headers: {
      Accept: "application/json, text/plain, */*",
      "Content-Type": "application/json",
      Cookie: cookie,
      Origin: "https://jimeng.jianying.com",
      Referer: "https://jimeng.jianying.com/ai-tool/generate?type=digitalHuman",
      appid: "513695",
      appvr: "8.4.0",
      "device-time": String(deviceTime),
      "sign-ver": "1",
      sign,
      pf: "7",
      loc: "cn",
      lan: "zh-Hans",
      "app-sdk-version": "48.0.0",
      tdid: "",
    },
    body: JSON.stringify(payload),
  });

  const text = await response.text();
  try {
    return JSON.parse(text);
  } catch {
    return { http_status: response.status, text };
  }
}

async function pollHistory({
  cookie,
  historyId,
  submitId,
  downloadDir,
  logDir,
  referenceType,
  mode,
  maxPolls,
  pollIntervalMs,
}) {
  for (let i = 0; i < maxPolls; i += 1) {
    const queue = await jimengPost(DEFAULT_QUEUE_URL, { history_ids: [String(historyId)] }, cookie);
    const history = await jimengPost(DEFAULT_HISTORY_URL, { submit_ids: [String(submitId)] }, cookie);
    const record = history?.data?.[submitId];
    const status = record?.status;
    const queueRecord = queue?.data?.[String(historyId)];
    const summary = {
      poll: i + 1,
      status,
      fail_code: record?.fail_code,
      fail_msg: record?.fail_msg,
      queue_status: queueRecord?.queue_info?.queue_status,
      queue_idx: queueRecord?.queue_info?.queue_idx,
      item_count: record?.item_list?.length || 0,
    };
    console.log(JSON.stringify(summary, null, 2));
    if (status && status !== 20) {
      const historyPath = path.join(logDir, `jimeng_digitalhuman_quick_history_${submitId}.json`);
      fs.writeFileSync(historyPath, `${JSON.stringify(history, null, 2)}\n`);
      if (status !== 50) {
        throw new Error(`Generation failed for submit_id=${submitId}: status=${status}, fail_code=${record?.fail_code || ""}, fail_msg=${record?.fail_msg || ""}`);
      }
      const downloadResult = await downloadBestVideoFromHistory(record, submitId, downloadDir, {
        logDir,
        referenceType,
        mode,
      });
      console.log(JSON.stringify({ history_path: historyPath, download: downloadResult }, null, 2));
      return { history, historyPath, download: downloadResult };
    }
    await new Promise((resolve) => setTimeout(resolve, pollIntervalMs));
  }
  throw new Error(`Polling timed out after ${maxPolls} polls for submit_id=${submitId}`);
}

async function downloadBestVideoFromHistory(record, submitId, downloadDir, options = {}) {
  if (record?.status !== 50) {
    throw new Error(`Cannot download: record status is ${record?.status}`);
  }
  const resultUrls = collectGeneratedVideoUrls(record);
  const urls = resultUrls.length ? resultUrls : [];
  if (!urls.length) {
    throw new Error("No generated video_mp4 URL found in item_list video results.");
  }
  urls.sort((a, b) => getUrlNumber(b, "br") - getUrlNumber(a, "br"));
  const selectedUrl = urls[0];
  fs.mkdirSync(downloadDir, { recursive: true });
  const shortId = submitId.slice(0, 8);
  const modeSlug = slugify([options.referenceType || "unknown", options.mode || "mode"].join("_"));
  const outputPath = path.join(
    downloadDir,
    `jimeng_digitalhuman_${modeSlug}_submit_${shortId}.mp4`,
  );
  const response = await fetch(selectedUrl);
  if (!response.ok) {
    throw new Error(`Video download failed: HTTP ${response.status}`);
  }
  const buffer = Buffer.from(await response.arrayBuffer());
  fs.writeFileSync(outputPath, buffer);
  const meta = {
    output_path: outputPath,
    size: buffer.length,
    selected_br: getUrlNumber(selectedUrl, "br"),
    available_video_count: urls.length,
  };
  const downloadPath = path.join(
    options.logDir || process.cwd(),
    `jimeng_digitalhuman_quick_download_${submitId}.json`,
  );
  fs.writeFileSync(downloadPath, `${JSON.stringify({ ...meta, selected_url: selectedUrl }, null, 2)}\n`);
  return { ...meta, download_path: downloadPath };
}

function slugify(value) {
  return String(value)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

function collectGeneratedVideoUrls(record) {
  const urls = [];
  for (const item of record?.item_list || []) {
    const videos = item?.video?.transcoded_video || {};
    for (const [definition, video] of Object.entries(videos)) {
      if (video?.video_url && /mime_type=video_mp4/.test(video.video_url)) {
        urls.push({ url: video.video_url, definition, size: Number(video.size || 0) });
      }
    }
  }
  urls.sort((a, b) => {
    if (a.definition === "origin") return -1;
    if (b.definition === "origin") return 1;
    return b.size - a.size;
  });
  return [...new Set(urls.map((item) => item.url))];
}

function findUrls(value, output = []) {
  if (!value) return output;
  if (typeof value === "string") {
    if (/^https?:\/\//.test(value)) output.push(value);
    return output;
  }
  if (Array.isArray(value)) {
    for (const item of value) findUrls(item, output);
    return output;
  }
  if (typeof value === "object") {
    for (const item of Object.values(value)) findUrls(item, output);
  }
  return output;
}

function getUrlNumber(url, key) {
  return Number(new URL(url).searchParams.get(key) || 0);
}

async function uploadAudioToVod(audioFilePath, cookie) {
  const resolved = path.resolve(audioFilePath);
  const audioBuffer = fs.readFileSync(resolved);
  const tokenUrl =
    "https://jimeng.jianying.com/mweb/v1/get_upload_token?aid=513695&web_version=7.5.0&da_version=3.3.20&aigc_features=app_lip_sync";
  const tokenEnvelope = await jimengPost(tokenUrl, { scene: 1 }, cookie);
  assertJimengSuccess(tokenEnvelope, "get_upload_token(scene=1)");
  const token = tokenEnvelope.data || tokenEnvelope;

  const accessKeyId = token.access_key_id || token.accessKeyId;
  const secretAccessKey = token.secret_access_key || token.secretAccessKey;
  const sessionToken = token.session_token || token.sessionToken;
  const spaceName = token.space_name || token.spaceName || "dreamina";
  if (!accessKeyId || !secretAccessKey || !sessionToken) {
    throw new Error(`Upload token response missing STS fields: ${JSON.stringify(maskUploadToken(tokenEnvelope))}`);
  }

  const vodHost = "https://vod.bytedanceapi.com";
  const randomStr = Math.random().toString(36).slice(2, 12);
  const applyUrl =
    `${vodHost}/?Action=ApplyUploadInner&Version=2020-11-19&SpaceName=${encodeURIComponent(spaceName)}` +
    `&FileType=video&IsInner=1&FileSize=${audioBuffer.byteLength}&s=${randomStr}`;
  const applyTimestamp = awsTimestamp();
  const applyHeaders = {
    "x-amz-date": applyTimestamp,
    "x-amz-security-token": sessionToken,
  };
  const applyAuthorization = createAwsSignature(
    "GET",
    applyUrl,
    applyHeaders,
    accessKeyId,
    secretAccessKey,
    sessionToken,
    "",
    "cn-north-1",
    "vod",
  );
  const applyResult = await fetchJson(applyUrl, {
    method: "GET",
    headers: {
      accept: "*/*",
      authorization: applyAuthorization,
      origin: "https://jimeng.jianying.com",
      referer: "https://jimeng.jianying.com/ai-tool/generate?type=digitalHuman",
      "user-agent": "Mozilla/5.0",
      "x-amz-date": applyTimestamp,
      "x-amz-security-token": sessionToken,
    },
  }, "ApplyUploadInner");
  if (applyResult?.ResponseMetadata?.Error) {
    throw new Error(`ApplyUploadInner failed: ${JSON.stringify(applyResult.ResponseMetadata.Error)}`);
  }

  const uploadNode = applyResult?.Result?.InnerUploadAddress?.UploadNodes?.[0];
  const storeInfo = uploadNode?.StoreInfos?.[0];
  if (!uploadNode || !storeInfo) {
    throw new Error(`ApplyUploadInner missing upload node: ${JSON.stringify(applyResult).slice(0, 800)}`);
  }

  const uploadUrl = `https://${uploadNode.UploadHost}/upload/v1/${storeInfo.StoreUri}`;
  const uploadResponse = await fetch(uploadUrl, {
    method: "POST",
    headers: {
      Accept: "*/*",
      Authorization: storeInfo.Auth,
      "Content-CRC32": calculateCRC32(audioBuffer),
      "Content-Type": "application/octet-stream",
      Origin: "https://jimeng.jianying.com",
      Referer: "https://jimeng.jianying.com/ai-tool/generate?type=digitalHuman",
      "User-Agent": "Mozilla/5.0",
    },
    body: audioBuffer,
  });
  const uploadText = await uploadResponse.text();
  let uploadData;
  try {
    uploadData = JSON.parse(uploadText);
  } catch {
    uploadData = { text: uploadText.slice(0, 500) };
  }
  if (!uploadResponse.ok || uploadData?.code !== 2000) {
    throw new Error(`VOD binary upload failed: HTTP ${uploadResponse.status}, ${JSON.stringify(uploadData).slice(0, 800)}`);
  }

  const commitUrl = `${vodHost}/?Action=CommitUploadInner&Version=2020-11-19&SpaceName=${encodeURIComponent(spaceName)}`;
  const commitPayload = JSON.stringify({
    SessionKey: uploadNode.SessionKey,
    Functions: [],
  });
  const commitTimestamp = awsTimestamp();
  const payloadHash = crypto.createHash("sha256").update(commitPayload, "utf8").digest("hex");
  const commitHeaders = {
    "x-amz-date": commitTimestamp,
    "x-amz-security-token": sessionToken,
    "x-amz-content-sha256": payloadHash,
  };
  const commitAuthorization = createAwsSignature(
    "POST",
    commitUrl,
    commitHeaders,
    accessKeyId,
    secretAccessKey,
    sessionToken,
    commitPayload,
    "cn-north-1",
    "vod",
  );
  const commitResult = await fetchJson(commitUrl, {
    method: "POST",
    headers: {
      accept: "*/*",
      authorization: commitAuthorization,
      "content-type": "application/json",
      origin: "https://jimeng.jianying.com",
      referer: "https://jimeng.jianying.com/ai-tool/generate?type=digitalHuman",
      "user-agent": "Mozilla/5.0",
      "x-amz-date": commitTimestamp,
      "x-amz-security-token": sessionToken,
      "x-amz-content-sha256": payloadHash,
    },
    body: commitPayload,
  }, "CommitUploadInner");
  if (commitResult?.ResponseMetadata?.Error) {
    throw new Error(`CommitUploadInner failed: ${JSON.stringify(commitResult.ResponseMetadata.Error)}`);
  }

  const result = commitResult?.Result?.Results?.[0];
  if (!result?.Vid) {
    throw new Error(`CommitUploadInner missing Vid: ${JSON.stringify(commitResult).slice(0, 800)}`);
  }
  const videoMeta = result.VideoMeta || {};
  return {
    vid: result.Vid,
    uri: videoMeta.Uri || "",
    videoMeta: {
      width: videoMeta.Width || 0,
      height: videoMeta.Height || 0,
      duration: videoMeta.Duration || 0,
      bitrate: videoMeta.Bitrate || 0,
      format: videoMeta.Format || "",
      codec: videoMeta.Codec || "",
      size: videoMeta.Size || audioBuffer.byteLength,
      md5: videoMeta.Md5 || "",
    },
  };
}

function generateSign(uri, deviceTime) {
  const uriSuffix = uri.slice(-7);
  const signString = `9e2c|${uriSuffix}|7|8.4.0|${deviceTime}||11ac`;
  return crypto.createHash("md5").update(signString).digest("hex");
}

function generateWebId() {
  const first = String(Math.floor(7 + Math.random() * 2));
  let rest = "";
  for (let i = 0; i < 18; i += 1) {
    rest += String(Math.floor(Math.random() * 10));
  }
  return first + rest;
}

function getJimengCookie(parsedArgs) {
  const sessionFile = parsedArgs["session-file"] || path.join(ROOT, ".jimeng_sessionid.local");
  const fileSessionId = fs.existsSync(sessionFile) ? fs.readFileSync(sessionFile, "utf8").trim() : "";
  const sessionId = process.env.JIMENG_SESSIONID || fileSessionId;
  return (
    process.env.JIMENG_COOKIE ||
    (sessionId
      ? makeJimengCookie(sessionId, parsedArgs["web-id"] || DEFAULT_WEB_ID)
      : "")
  );
}

function loadEnvFile(envFileArg) {
  const envPath = envFileArg || path.join(process.env.HOME || "", ".agents", "secrets", ".env");
  if (!envPath || !fs.existsSync(envPath)) return;
  const lines = fs.readFileSync(envPath, "utf8").split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const match = line.match(/^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/);
    if (!match) continue;
    const [, key, rawValue] = match;
    if (process.env[key]) continue;
    let value = rawValue.trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    process.env[key] = value;
  }
}

function makeJimengCookie(sessionId, webId) {
  const now = Math.floor(Date.now() / 1000);
  const ttlSeconds = 5_184_000;
  const expires = encodeURIComponent(new Date((now + ttlSeconds) * 1000).toUTCString());
  const encodedSession = encodeURIComponent(sessionId);
  return [
    `_tea_web_id=${webId}`,
    "is_staff_user=false",
    `sid_guard=${encodedSession}%7C${now}%7C${ttlSeconds}%7C${expires}`,
    "uid_tt=0",
    "uid_tt_ss=0",
    `sid_tt=${sessionId}`,
    `sessionid=${sessionId}`,
    `sessionid_ss=${sessionId}`,
  ].join("; ");
}

function assertJimengSuccess(data, label) {
  if (data?.ret !== "0" && data?.ret !== 0) {
    throw new Error(`${label} failed: ${JSON.stringify(data).slice(0, 800)}`);
  }
}

async function fetchJson(url, options, label) {
  const response = await fetch(url, options);
  const text = await response.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    data = { text: text.slice(0, 500) };
  }
  if (!response.ok) {
    throw new Error(`${label} HTTP ${response.status}: ${JSON.stringify(data).slice(0, 800)}`);
  }
  return data;
}

function createAwsSignature(
  method,
  url,
  headers,
  accessKeyId,
  secretAccessKey,
  sessionToken,
  payload = "",
  region = "cn-north-1",
  service = "imagex",
) {
  const urlObj = new URL(url);
  const timestamp = headers["x-amz-date"];
  const date = timestamp.slice(0, 8);
  const queryParams = [...urlObj.searchParams.entries()].sort(([a], [b]) => {
    if (a < b) return -1;
    if (a > b) return 1;
    return 0;
  });
  const canonicalQueryString = queryParams.map(([key, value]) => `${key}=${value}`).join("&");
  const headersToSign = {
    "x-amz-date": timestamp,
  };
  if (sessionToken) {
    headersToSign["x-amz-security-token"] = sessionToken;
  }
  let payloadHash = crypto.createHash("sha256").update("").digest("hex");
  if (method.toUpperCase() === "POST" && payload) {
    payloadHash = crypto.createHash("sha256").update(payload, "utf8").digest("hex");
    headersToSign["x-amz-content-sha256"] = payloadHash;
  }
  const signedHeaders = Object.keys(headersToSign)
    .map((key) => key.toLowerCase())
    .sort()
    .join(";");
  const canonicalHeaders = Object.keys(headersToSign)
    .sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase()))
    .map((key) => `${key.toLowerCase()}:${headersToSign[key].trim()}\n`)
    .join("");
  const canonicalRequest = [
    method.toUpperCase(),
    urlObj.pathname || "/",
    canonicalQueryString,
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join("\n");
  const credentialScope = `${date}/${region}/${service}/aws4_request`;
  const stringToSign = [
    "AWS4-HMAC-SHA256",
    timestamp,
    credentialScope,
    crypto.createHash("sha256").update(canonicalRequest, "utf8").digest("hex"),
  ].join("\n");
  const kDate = crypto.createHmac("sha256", `AWS4${secretAccessKey}`).update(date).digest();
  const kRegion = crypto.createHmac("sha256", kDate).update(region).digest();
  const kService = crypto.createHmac("sha256", kRegion).update(service).digest();
  const kSigning = crypto.createHmac("sha256", kService).update("aws4_request").digest();
  const signature = crypto.createHmac("sha256", kSigning).update(stringToSign).digest("hex");
  return `AWS4-HMAC-SHA256 Credential=${accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;
}

function awsTimestamp(date = new Date()) {
  return date.toISOString().replace(/[:-]/g, "").replace(/\.\d{3}Z$/, "Z");
}

function calculateCRC32(buffer) {
  const table = [];
  for (let i = 0; i < 256; i += 1) {
    let crc = i;
    for (let j = 0; j < 8; j += 1) {
      crc = crc & 1 ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1;
    }
    table[i] = crc;
  }
  let crc = 0 ^ -1;
  for (const byte of new Uint8Array(buffer)) {
    crc = (crc >>> 8) ^ table[(crc ^ byte) & 0xff];
  }
  return ((crc ^ -1) >>> 0).toString(16).padStart(8, "0");
}

function maskUploadToken(value) {
  const json = JSON.parse(JSON.stringify(value || {}));
  for (const key of ["access_key_id", "accessKeyId", "secret_access_key", "secretAccessKey", "session_token", "sessionToken"]) {
    if (json[key]) json[key] = "[masked]";
    if (json.data?.[key]) json.data[key] = "[masked]";
  }
  return json;
}

function makeBrowserSnippet(payload) {
  const generatedDeviceTime = Math.floor(Date.now() / 1000);
  const generatedSign = generateSign(new URL(DEFAULT_GENERATE_URL).pathname, generatedDeviceTime);
  return `// Paste into the logged-in Jimeng page console to submit one paid digital-human task.
// Expected cost depends on mode and duration. Verify your account credits before use.
// Generated at: ${new Date().toISOString()}
(async () => {
  const body = ${JSON.stringify(payload, null, 2)};
  const endpoint = ${JSON.stringify(DEFAULT_GENERATE_URL)};
  const deviceTime = ${generatedDeviceTime};
  const sign = ${JSON.stringify(generatedSign)};
  const res = await fetch(endpoint, {
    method: "POST",
    credentials: "include",
    headers: {
      "accept": "application/json, text/plain, */*",
      "content-type": "application/json",
      "appid": "513695",
      "appvr": "8.4.0",
      "device-time": String(deviceTime),
      "sign-ver": "1",
      "sign": sign,
      "pf": "7",
      "loc": "cn",
      "lan": "zh-Hans",
      "app-sdk-version": "48.0.0",
      "tdid": ""
    },
    body: JSON.stringify(body)
  });
  const text = await res.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    data = text;
  }
  console.log("jimeng digital human quick replay result:", {
    httpStatus: res.status,
    submitId: body.submit_id,
    data
  });
})();\n`;
}

function makeBrowserWorkerSnippet(payloads, { intervalMs }) {
  const pathname = new URL(DEFAULT_GENERATE_URL).pathname;
  const items = payloads.map((body, index) => {
    const deviceTime = Math.floor(Date.now() / 1000) + index;
    return {
      body,
      deviceTime,
      sign: generateSign(pathname, deviceTime),
    };
  });
  return `// Paste into the logged-in Jimeng page console to submit paid digital-human tasks.
// Expected cost depends on mode and duration. Verify your account credits before use.
// Generated at: ${new Date().toISOString()}
// Run soon after generation because device-time/sign are precomputed.
(async () => {
  const endpoint = ${JSON.stringify(DEFAULT_GENERATE_URL)};
  const items = ${JSON.stringify(items, null, 2)};
  const intervalMs = ${Number(intervalMs)};
  const runId = "jimeng_dh_quick_" + new Date().toISOString().replace(/[:.]/g, "-");
  const results = [];
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  for (let index = 0; index < items.length; index += 1) {
    const itemConfig = items[index];
    const body = itemConfig.body;
    const startedAt = new Date().toISOString();
    let item;
    try {
      const res = await fetch(endpoint, {
        method: "POST",
        credentials: "include",
        headers: {
          "accept": "application/json, text/plain, */*",
          "content-type": "application/json",
          "appid": "513695",
          "appvr": "8.4.0",
          "device-time": String(itemConfig.deviceTime),
          "sign-ver": "1",
          "sign": itemConfig.sign,
          "pf": "7",
          "loc": "cn",
          "lan": "zh-Hans",
          "app-sdk-version": "48.0.0",
          "tdid": ""
        },
        body: JSON.stringify(body)
      });
      const text = await res.text();
      let data;
      try {
        data = JSON.parse(text);
      } catch {
        data = text;
      }
      item = { index, startedAt, finishedAt: new Date().toISOString(), httpStatus: res.status, submitId: body.submit_id, data };
    } catch (error) {
      item = { index, startedAt, finishedAt: new Date().toISOString(), submitId: body.submit_id, error: String(error?.stack || error) };
    }
    results.push(item);
    localStorage.setItem(runId, JSON.stringify(results, null, 2));
    console.log("jimeng digital human quick worker item:", item);
    if (index < items.length - 1 && intervalMs > 0) {
      await sleep(intervalMs);
    }
  }
  console.log("jimeng digital human quick worker done:", { runId, results });
})();\n`;
}

function parseArgs(argv) {
  const parsed = {};
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (!arg.startsWith("--")) continue;
    const key = arg.slice(2);
    if (
      key === "help" ||
      key === "submit" ||
      key === "poll" ||
      key === "upload-audio-only" ||
      key === "upload-video-only" ||
      key === "browser-snippet" ||
      key === "browser-worker"
    ) {
      parsed[key] = true;
      continue;
    }
    const value = argv[i + 1];
    if (value === undefined || value.startsWith("--")) {
      throw new Error(`Missing value for --${key}`);
    }
    parsed[key] = value;
    i += 1;
  }
  return parsed;
}

function printHelp() {
  console.log(`Usage:
  node scripts/jimeng_digitalhuman_replay.mjs [options]

Default mode is dry-run and does not submit a paid task.

Options:
  --submit                  Submit a real task. Requires JIMENG_COOKIE or JIMENG_SESSIONID.
  --poll                    Poll queue/history after submit.
  --audio-file <path>       Upload a local audio file to VOD first and use the returned vid.
  --upload-audio-only       Upload --audio-file and exit without submitting generation.
  --video-file <path>       Upload a local reference video file to VOD first and use the returned vid.
  --upload-video-only       Upload --video-file and exit without submitting generation.
  --browser-snippet         Also write a console snippet for logged-in browser submission.
  --browser-worker          Write a console worker snippet for N logged-in browser submissions.
  --snippet-output <path>   Browser snippet output path.
  --worker-output <path>    Browser worker snippet output path.
  --count <n>               Worker task count. Default: 1
  --interval-ms <n>         Worker delay between submissions. Default: 3000
  --template <path>         Submit body template JSON.
  --output <path>           Dry-run output JSON.
  --image-uri <uri>         Uploaded ImageX URI.
  --image-width <n>         Image width.
  --image-height <n>        Image height.
  --audio-vid <vid>         Uploaded audio VOD vid.
  --audio-name <name>       Audio display name.
  --duration-ms <n>         Audio duration in milliseconds.
  --duration <n>            Video duration in seconds.
  --prompt <text>           Lip-sync prompt.
  --model-req-key <key>     Default: dreamina_lib_sync_image_quick_1.5
  --mode <mode>             Default: hq_480
  --workspace-id <id>       Optional Jimeng workspace id. Can also use JIMENG_WORKSPACE_ID.
  --web-id <id>             Optional web id used when building Cookie from JIMENG_SESSIONID.
  --env-file <path>         Env file to load. Default: ~/.agents/secrets/.env
  --session-file <path>     Read sessionid from a local file. Default: .jimeng_sessionid.local
  --seed <n>                Optional fixed seed.
`);
}
