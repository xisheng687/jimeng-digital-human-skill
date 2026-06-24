# Jimeng Digital Human Modes And Costs

Verified on 2026-06-24 with short digital-human talking-head test files.

## Verified Modes

| Input | Mode | model_req_key | benefit_type | Observed result |
|---|---|---|---|---|
| image + audio | quick | `dreamina_lib_sync_image_quick_1.5` | `lip_sync_avatar_omni_15_quick` | 8s succeeded, 16 credits |
| image + audio | master | `dreamina_lib_sync_image_master_1.0` | `lip_sync_avatar_master_free_trial_vip` | 8s succeeded, 64 credits |
| video + audio | basic | `dreamina_lib_sync_base` | `lip_sync_avatar_std` | 8s succeeded, 4 credits |
| video + audio | basic | `dreamina_lib_sync_base` | `lip_sync_avatar_std` | 10s succeeded, 5 credits |

## Cost Estimates

With a 1900 RMB/year plan and 6160 credits/month:

- yearly credits: 73920
- 1 credit: about 0.0257 RMB
- 100 credits: about 2.57 RMB

Observed generation rates:

- basic digital human: ~0.5 credits/sec
- quick digital human: ~2 credits/sec
- master digital human: ~8 credits/sec
- Seedance 2.0 Mini intro segment: ~6 credits/sec

Example 5s intro + 30s digital-human talking segment:

- basic talking: 30 * 0.5 + 5 * 6 = 45 credits, about 1.16 RMB
- quick talking: 30 * 2 + 5 * 6 = 90 credits, about 2.31 RMB
- master talking: 30 * 8 + 5 * 6 = 270 credits, about 6.94 RMB

## Practical Notes

- Basic mode is a video lip-sync route: it reuses the input video's pose, framing, expression, and motion, then aligns the mouth to the uploaded audio.
- Quick mode is an image-to-talking-human route: it animates a still image with generated subtle motion and lip sync.
- Master mode is image-based like quick mode, with higher cost.
- Basic mode can be cheaper than quick mode, but requires a good input video. Use a standard 9:16 input video to avoid nonstandard output dimensions.
- Do not mix Jimeng web-session credits with Volcengine/BytePlus OmniHuman AK/SK routes unless the user explicitly asks to test those separate billing systems.
