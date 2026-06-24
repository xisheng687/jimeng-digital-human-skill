---
name: jimeng-digital-human
description: Use when Codex needs to generate Jimeng/Dreamina digital-human talking-head videos that the official dreamina CLI does not expose, especially Jimeng web Digital Human quick/master/basic modes using a logged-in web sessionid, an input image or video, and speech audio. Trigger for 即梦数字人, Dreamina/Jimeng digital human, 数字人快速模式, 大师模式, 基础模式, lip-sync image/video, or scripts that should consume Jimeng account credits instead of Volcengine/BytePlus API quota.
---

# Jimeng Digital Human

Use this skill for Jimeng web Digital Human modes that are missing from the official `dreamina` CLI. Prefer the official `dreamina` CLI for normal image/video tasks such as `image2video`, `frames2video`, `multimodal2video`, `query_result`, and `user_credit`.

## What This Skill Does

This skill wraps the Jimeng web mweb route:

`upload local audio/video -> /mweb/v1/aigc_draft/generate -> poll history -> download generated mp4`

It uses Jimeng account credits through the logged-in web account. It does not use Volcengine or BytePlus AK/SK billing.

Never store or print the user's raw `sessionid` in reports, manifests, logs, or final answers. Prefer storing it in `~/.agents/secrets/.env` as `JIMENG_SESSIONID=...`. The scripts auto-load that file. For one-off use, `JIMENG_SESSIONID`, `JIMENG_COOKIE`, or a local `.jimeng_sessionid.local` file also works.

## Mode Selection

Use the current verified modes:

| User intent | Input | Mode | model_req_key | benefit_type | Cost observed |
|---|---|---|---|---|---:|
| Image-based digital human talking segment | image + audio | quick | `dreamina_lib_sync_image_quick_1.5` | `lip_sync_avatar_omni_15_quick` | ~2 credits/sec |
| Higher quality image-based talking segment | image + audio | master | `dreamina_lib_sync_image_master_1.0` | `lip_sync_avatar_master_free_trial_vip` | ~8 credits/sec |
| Video-based lip-sync talking segment | video + audio | basic | `dreamina_lib_sync_base` | `lip_sync_avatar_std` | ~0.5 credits/sec |

Current Jimeng config exposes image input for quick/master and video input for basic. Do not assume image+basic or video+quick/master exist unless re-verified from the web config.

## Scripts

Bundled scripts:

- `scripts/jimeng_digitalhuman_replay.mjs`: single-task submit/poll/download.
- `scripts/jimeng_digitalhuman_batch.mjs`: manifest-based batch wrapper.
- `references/digitalhuman_image_quick_template.json`: sanitized request template with no login secrets.
- `references/modes-and-costs.md`: current SOP notes, costs, and examples.

Before submitting paid tasks, run `dreamina user_credit` if available and record the before balance.

Do not run a real `--submit` task unless the user has clearly asked to spend Jimeng credits for this task or has approved the specific paid test/batch. Use dry-run first when in doubt.

## Single Task Examples

Set the web session for the current shell:

```bash
export JIMENG_SESSIONID='paste_sessionid_here'
```

Preferred persistent setup:

```bash
mkdir -p ~/.agents/secrets
chmod 700 ~/.agents/secrets
printf 'JIMENG_SESSIONID=your_jimeng_sessionid_here\n' >> ~/.agents/secrets/.env
chmod 600 ~/.agents/secrets/.env
```

Image quick mode:

```bash
node ~/.agents/skills/jimeng-digital-human/scripts/jimeng_digitalhuman_replay.mjs \
  --reference-type image \
  --audio-file assets/speech_audio_001.mp3 \
  --image-uri your_uploaded_image_uri \
  --model-req-key dreamina_lib_sync_image_quick_1.5 \
  --mode hq_480 \
  --supported-modes hq,hq_480 \
  --benefit-type lip_sync_avatar_omni_15_quick \
  --submit --poll \
  --output jimeng_digitalhuman_runs/quick_body.json \
  --download-dir jimeng_digitalhuman_runs/results
```

Image master mode:

```bash
node ~/.agents/skills/jimeng-digital-human/scripts/jimeng_digitalhuman_replay.mjs \
  --reference-type image \
  --audio-file assets/speech_audio_001.mp3 \
  --image-uri your_uploaded_image_uri \
  --model-req-key dreamina_lib_sync_image_master_1.0 \
  --mode hq \
  --supported-modes hq \
  --benefit-type lip_sync_avatar_master_free_trial_vip \
  --submit --poll \
  --output jimeng_digitalhuman_runs/master_body.json \
  --download-dir jimeng_digitalhuman_runs/results
```

Video basic mode:

```bash
node ~/.agents/skills/jimeng-digital-human/scripts/jimeng_digitalhuman_replay.mjs \
  --reference-type video \
  --video-file assets/avatar_video_9x16.mp4 \
  --audio-file assets/speech_audio_001.mp3 \
  --model-req-key dreamina_lib_sync_base \
  --mode standard \
  --supported-modes standard \
  --benefit-type lip_sync_avatar_std \
  --submit --poll \
  --output jimeng_digitalhuman_runs/basic_body.json \
  --download-dir jimeng_digitalhuman_runs/results
```

For dry-run request body generation, omit `--submit --poll`. Dry-run does not spend credits.

## Batch

Use a JSON manifest for batches. Keep concurrency low first; `2` is verified.

```json
{
  "concurrency": 2,
  "reference_type": "video",
  "model_req_key": "dreamina_lib_sync_base",
  "mode": "standard",
  "supported_modes": "standard",
  "benefit_type": "lip_sync_avatar_std",
  "items": [
    {
      "id": "sample_001",
      "video_file": "assets/avatar_video_9x16.mp4",
      "audio_file": "assets/speech_audio_001.mp3"
    }
  ]
}
```

Run:

```bash
node ~/.agents/skills/jimeng-digital-human/scripts/jimeng_digitalhuman_batch.mjs \
  --manifest batch/jimeng_digitalhuman_manifest.json \
  --concurrency 2 \
  --base-dir /path/to/project
```

## Recording Requirements

For every real paid test or batch, record in the project report:

- test time
- route name and mode
- whether it consumed Jimeng credits
- before and after credit balance
- input image/video/audio paths
- core request parameters: `reference_type`, `model_req_key`, `mode`, `benefit_type`
- `submit_id`, `history_record_id`, uploaded `audio_vid` and `video_vid` when relevant
- output video path
- pass/fail reason and SOP judgment

Also inspect output with `ffprobe` and, when quality matters, make a small contact sheet with `ffmpeg`.

## Production Judgment

Use image quick mode when the user has an input image. Use video basic mode when a stable 9:16 input video exists and low cost matters. Use master mode only for high-quality samples or comparison because it is much more expensive.

For a complete talking-head video with an intro segment, combine this skill with the official CLI route:

`digital human talking segment -> extract first frame -> dreamina frames2video seedance2.0mini intro segment using talking first frame as tail frame -> stitch`

Video basic mode inherits the input video's framing and motion. If the input video is not 9:16, the generated output may not be 9:16 either.
