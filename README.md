# 即梦数字人口播 Skill

把即梦网页端「数字人」能力封装成可脚本化流程：用参考图或参考视频加一段音频，提交到即梦数字人快速/大师/基础模式，自动轮询任务并下载口播视频。

> 非官方项目：本仓库依赖即梦网页端内部接口，可能会随即梦网页版本变化而失效。真实提交会消耗你的即梦账号积分。

## 这是做什么的

即梦官方 `dreamina` CLI 已经覆盖了很多图片、视频、首尾帧生成能力，但目前并不直接暴露网页端「生成 -> 数字人」里的快速模式、大师模式和基础模式。这个 Skill 补齐的就是这块能力：复用你自己的即梦网页登录态，走网页 mweb 接口，消耗即梦账号积分，而不是火山引擎或 BytePlus 的 API 额度。

适合的场景：

- 老师照片 + 克隆音频 -> 数字人口播视频
- 老师参考视频 + 克隆音频 -> 低成本对口型视频
- 批量生成口播视频，并记录任务 ID、积分消耗、输入素材和输出路径

## 支持模式

| 模式 | 输入 | 适合场景 | 实测成本量级 |
|---|---|---|---:|
| 快速模式 | 参考图 + 音频 | 只有人物照片，需要生成自然口播 | 约 2 积分/秒 |
| 大师模式 | 参考图 + 音频 | 高质量抽样或对照 | 约 8 积分/秒 |
| 基础模式 | 参考视频 + 音频 | 已有稳定人物视频，只替换口型 | 约 0.5 积分/秒 |

基础模式本质上更像「参考视频对口型」：它会继承参考视频的动作、机位、比例和表情。若要发短视频，建议准备标准 9:16 参考视频。

## 前置条件

- 你有即梦/Dreamina 中文区账号，并且网页端已登录。
- 账号里有可用即梦积分。
- 本机可运行 Node.js 18+。
- 推荐安装 `ffmpeg`/`ffprobe` 用于检查生成视频规格。
- 推荐安装官方 `dreamina` CLI，用于查询积分和继续使用即梦官方已暴露的图片/视频能力。
- 你能从浏览器复制 `sessionid` cookie。
- 参考图模式目前需要你提供已经上传到即梦/ImageX 的 `image_uri`；参考视频和音频支持本地文件上传。

这个项目不包含任何官方私有 API Key，也不使用火山引擎/BytePlus AK/SK。

## 安装

安装到 Codex/Agent 常用 Skills 目录：

```bash
mkdir -p ~/.agents/skills
git clone https://github.com/xisheng687/jimeng-digital-human-skill.git ~/.agents/skills/jimeng-digital-human
chmod +x ~/.agents/skills/jimeng-digital-human/scripts/*.mjs
```

如果你的 Agent 默认读取 Codex Skills，也可以安装到 `~/.codex/skills/jimeng-digital-human`。也可以把仓库 clone 到任意目录，直接调用 `scripts/` 里的脚本。

## 5 分钟最小路径

新手建议先跑「参考视频 + 音频 + 基础模式」，因为视频和音频都支持本地上传，不需要额外准备 `image_uri`。

1. 安装仓库。
2. 在即梦网页复制 `sessionid` 并写入 `~/.agents/secrets/.env`。
3. 准备两个本地文件：`assets/teacher_reference_9x16.mp4` 和 `assets/teacher_audio_001.mp3`。
4. 先运行批量 dry-run，确认 manifest 和请求体能生成。
5. 确认积分余额后，再去掉 `--dry-run` 真实提交。

## 配置登录态

在 Chrome 里打开 [即梦网页](https://jimeng.jianying.com/) 并登录，然后复制 `sessionid`：

1. 打开 Chrome 开发者工具。
2. 进入 `Application`。
3. 左侧选择 `Cookies`。
4. 选择 `https://jimeng.jianying.com`。
5. 找到名称为 `sessionid` 的 Cookie。
6. 只复制 `Value`，不要复制整行 Cookie。

把它写入本机 secrets 文件：

```bash
mkdir -p ~/.agents/secrets
chmod 700 ~/.agents/secrets
printf 'JIMENG_SESSIONID=你的_sessionid\n' > ~/.agents/secrets/.env
chmod 600 ~/.agents/secrets/.env
```

脚本会自动读取 `~/.agents/secrets/.env`。不要把这个文件提交到 GitHub。

如果你已经有完整 Cookie，也可以在 `.env` 中写 `JIMENG_COOKIE=...`。一般更推荐只写 `JIMENG_SESSIONID=...`。

登录态失效时，上传或提交接口通常会返回未登录/鉴权失败；重新从浏览器复制新的 `sessionid` 即可。

## 关于 image_uri

参考图快速/大师模式需要 `--image-uri`，它是即梦/ImageX 上传后的图片 URI，不是本地图片路径。

当前脚本已经支持本地音频和本地参考视频上传，但尚未封装本地图片上传。因此：

- 如果你已经从网页 HAR 或其他脚本拿到了图片 `image_uri`，可以用快速/大师模式。
- 如果你只有本地文件，新手建议先用「参考视频 + 音频 + 基础模式」。
- 后续可以继续扩展图片上传能力，把本地图片转成 `image_uri`。

## 单条使用

参考视频 + 音频，基础模式：

```bash
node ~/.agents/skills/jimeng-digital-human/scripts/jimeng_digitalhuman_replay.mjs \
  --reference-type video \
  --video-file assets/teacher_reference_9x16.mp4 \
  --audio-file assets/teacher_audio_001.mp3 \
  --model-req-key dreamina_lib_sync_base \
  --mode standard \
  --supported-modes standard \
  --benefit-type lip_sync_avatar_std \
  --submit --poll \
  --output jimeng_digitalhuman_runs/basic_body.json \
  --download-dir jimeng_digitalhuman_runs/results
```

参考图 + 音频，快速模式：

```bash
node ~/.agents/skills/jimeng-digital-human/scripts/jimeng_digitalhuman_replay.mjs \
  --reference-type image \
  --image-uri your_uploaded_image_uri \
  --audio-file assets/teacher_audio_001.mp3 \
  --model-req-key dreamina_lib_sync_image_quick_1.5 \
  --mode hq_480 \
  --supported-modes hq,hq_480 \
  --benefit-type lip_sync_avatar_omni_15_quick \
  --submit --poll \
  --output jimeng_digitalhuman_runs/quick_body.json \
  --download-dir jimeng_digitalhuman_runs/results
```

去掉 `--submit --poll` 就是 dry-run，只生成请求体，不消耗积分。

注意：dry-run 不会上传本地音频/视频；它只验证请求体结构和参数组合。真实上传和真实扣费只会在带 `--submit` 时发生。

## 批量使用

创建 `batch/manifest.json`：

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
      "id": "teacher_001",
      "video_file": "assets/teacher_reference_9x16.mp4",
      "audio_file": "assets/teacher_audio_001.mp3"
    }
  ]
}
```

运行：

```bash
node ~/.agents/skills/jimeng-digital-human/scripts/jimeng_digitalhuman_batch.mjs \
  --manifest batch/manifest.json \
  --base-dir "$PWD" \
  --dry-run \
  --concurrency 2
```

确认 dry-run 成功后，检查积分余额，再真实提交：

```bash
dreamina user_credit
node ~/.agents/skills/jimeng-digital-human/scripts/jimeng_digitalhuman_batch.mjs \
  --manifest batch/manifest.json \
  --base-dir "$PWD" \
  --concurrency 2
```

建议真实提交从并发 1-2 开始，确认账号和素材稳定后再提高。

输出通常在：

- dry-run/批量摘要：`jimeng_digitalhuman_runs/<run_id>/summary.json`
- 单条请求体：`jimeng_digitalhuman_runs/<run_id>/*_body.json`
- 生成视频：`jimeng_digitalhuman_runs/results/<run_id>/`

## 给 Agent 的一句话安装提示

你可以把下面这句话发给自己的 Codex、Claude Code 或其他 Agent：

> 请安装 GitHub 仓库 `xisheng687/jimeng-digital-human-skill` 到 `~/.agents/skills/jimeng-digital-human`，然后按照 README 创建 `~/.agents/secrets/.env`，用 `$jimeng-digital-human` 生成即梦数字人口播视频。

也可以直接给 Agent 这条可执行安装命令：

```bash
mkdir -p ~/.agents/skills && git clone https://github.com/xisheng687/jimeng-digital-human-skill.git ~/.agents/skills/jimeng-digital-human && chmod +x ~/.agents/skills/jimeng-digital-human/scripts/*.mjs
```

## 安全提醒

- 不要提交 `~/.agents/secrets/.env`。
- 不要把 `sessionid`、Cookie、上传 token、HAR 响应、生成结果视频、个人素材提交到公开仓库。
- Cookie 泄露基本等同于账号登录态泄露，请把 `~/.agents/secrets/.env` 当作密码文件保管。
- 这个项目依赖网页端内部接口，可能会随即梦网页版本变化而失效。
- 真实提交会消耗即梦账号积分，批量任务前请先 dry-run。
- 批量并发可能触发排队、限流或风控，也可能快速消耗积分。
- 请确认你拥有参考人物肖像、声音和素材的使用授权。

## License

MIT
