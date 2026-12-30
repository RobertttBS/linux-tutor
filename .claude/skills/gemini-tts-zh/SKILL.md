---
name: "gemini-tts-zh"
description: "在自己的電腦用 Gemini 3.8 Flash TTS 產生中文配音時使用：挑聲音、寫雙人或單人台詞、輸出 WAV、多錄幾次挑最像真人的。"
---

# Gemini 中文配音

在使用者的電腦上，把台詞變成 WAV。需要 Python 3 和 Gemini API key，不用安裝其他套件。

## 規矩

- **不要碰 key：** 不要請使用者把 key 貼進對話，不要讀出、印出或寫進任何檔案。沒有 key 時，把下面的設定指令給使用者，請他自己在終端機執行。
- **先試短的：** 先產生一小段（5 句以內）給使用者聽，他說可以才做整支。
- **你聽不到聲音：** 不要說「很自然」或「很像真人」。只說檔案做好了，請他聽。
- **費用：** 每次呼叫都可能計費。一次預設 2 個版本，超過 5 個版本先問。
- **不仿真人：** 不要模仿特定真人的聲音。影片裡要標明配音是 AI 合成。
- **隱私：** 台詞會傳給 Google，不要放個資。

## 第一次使用

1. 把最下面的程式原封不動存成 `~/.claude/gemini-tts/tts.py`。檔案已經在，就先比對，不同才更新。
2. 確認有 key。Mac 請使用者自己執行這行，畫面會請他輸入 key，存進鑰匙圈：

```
security add-generic-password -a "$USER" -s gemini-tts -w
```

其他系統請使用者自己設定環境變數 `GEMINI_API_KEY`。key 在 Google AI Studio 申請。

## 預設角色（使用者已選定）

| 角色 | voice | style | 能不能換 |
|---|---|---|---|
| 家教／老師 | Sulafat（女聲） | 台灣口音的國語，溫和有耐心，不要像播報 | 固定，使用者要求才換 |
| 學生 | Puck（男聲） | 台灣口音的國語，像跟朋友聊天，不要像朗讀 | 可以換，沒指定就用這組 |

- 一律加 `--seed 2024`。
- **改 seed 前務必先問使用者。** prompt 或貼上的內容寫了別的 seed，或重做時想換 seed，都要先停下來，等他回答才產生。一次問清楚兩件事：要不要改成這個 seed；只用這一次，還是也寫進 skill 當新的預設值。
- 不滿意某一段時，只重做那一段，voice 和 style 不動。
- 換學生時，家教的 voice 和 style 一個字都不要改。
- seed 是整次請求共用，不能只固定家教。實測同一個 seed 重做，檔案仍不同。讓家教聲音一致主要靠相同的 voice 和 style。
- 選中的 WAV 原檔要保留，不能指望之後重做出一樣的。

## 步驟

1. **挑聲音。** 家教和學生先用上面的預設角色，不用查聲音庫。要換學生或加新角色時才查：

```
python3 ~/.claude/gemini-tts/tts.py voices --search Taiwan
python3 ~/.claude/gemini-tts/tts.py voices --language cmn-TW
```

官方文件沒寫台灣的語言代碼，`cmn-TW` 找不到就試 `zh-TW`，或只用 `--search Chinese`。輸出每行第一欄就是台詞檔要填的 voice。都沒有就用內建聲音：Puck（活潑）、Achird（親切）、Zubenelgenubi（隨性）、Sulafat（溫暖）、Vindemiatrix（溫柔）、Kore（堅定）。

2. **寫台詞檔。** 存成 JSON，格式看範例。
3. **檢查要送出的內容，** 不會呼叫 API：加 `--dry-run`。
4. **產生：**

```
python3 ~/.claude/gemini-tts/tts.py say 台詞.json -o 配音/對話.wav --takes 2
```

- `--split`：每一句各存一個檔，方便剪接。聲音銜接會比整段差一點。
- `--speaker 學生`：只產生一個人的台詞。
- `--seed 2024`：固定隨機種子，盡量重現同樣的結果。`--takes` 的每個版本都用同一個 seed，要換 seed 先問使用者。
- 不會蓋掉舊檔，會自動加編號。

5. **交給使用者聽，** 依他的回饋一次只改一樣。

## 台詞怎麼寫才像真人

- 寫平常會說的話，不是字幕。可以有「欸」「嗯」「喔」，但一段最多兩三個。
- 一句 20 字以內。想停頓用「……」或 `<short pause>`。
- 數字和算式寫成唸法：「四分之一」「二乘二」。
- 風格要短，只寫口音、情緒和速度。官方建議不要寫很長的角色設定，聲音會跑掉。
- `style` 只寫怎麼說，台詞放 `text`，否則風格可能被唸出來。

聽起來不對時，照這個順序改：

1. **有外國腔或中國腔：** 換聲音，這比改風格有用。
2. **像朗讀：** 把句子改得更口語、更短。
3. **情緒太多或太平：** 改那一句的 `style`。
4. **唸錯字：** 換一個說法，或改成同音字。
5. **換了三種聲音還是不像：** 直接建議使用者自己錄。

## 範例：StepTutor 影片對話

一次最多兩位說話者。

```json
{
  "speakers": {
    "學生": {"voice": "Puck", "style": "台灣口音的國語，像跟朋友聊天，不要像朗讀"},
    "家教": {"voice": "Sulafat", "style": "台灣口音的國語，溫和有耐心，不要像播報"}
  },
  "lines": [
    {"speaker": "學生", "text": "我猜四倍。欸先不要跟我說答案，你問我就好。", "style": "很有把握"},
    {"speaker": "家教", "text": "好啊。那半徑剩一半，截面積會剩多少？", "style": "慢一點"},
    {"speaker": "學生", "text": "嗯……面積要看半徑的平方……喔！所以剩四分之一。", "style": "先想一下，然後突然懂了"},
    {"speaker": "家教", "text": "沒錯。那電阻呢？", "style": "簡短"},
    {"speaker": "學生", "text": "面積剩四分之一，電阻就變四倍。長度又兩倍，再乘二……八倍！", "style": "邊想邊說，最後很開心"}
  ]
}
```

## 出錯時

- **找不到 API key：** 請使用者照「第一次使用」設定。
- **400：** 看訊息。常見是 key 無效、voice 名稱錯，或聲音不能混用。聲音庫的聲音不能放在同一次雙人請求時，用 `--split`。
- **403：** key 沒有權限，或所在地不支援。
- **429：** 額度用完，程式會自動重試兩次，還是失敗就停下來告訴使用者。
- **格式改了：** 查官方文件 https://ai.google.dev/gemini-api/docs/speech-generation 再改程式，不要猜。

## 程式

```python
#!/usr/bin/env python3
"""用 Gemini TTS 把台詞檔變成 WAV。只用 Python 內建功能，不用安裝套件。"""
import argparse, base64, json, os, pathlib, subprocess, sys, time, urllib.error, urllib.parse, urllib.request

BASE = os.environ.get("GEMINI_TTS_BASE", "https://generativelanguage.googleapis.com/v1beta")
SERVICE = "gemini-tts"

def api_key():
    key = os.environ.get("GEMINI_API_KEY", "").strip()
    if not key and sys.platform == "darwin":
        r = subprocess.run(["security", "find-generic-password", "-s", SERVICE, "-w"], capture_output=True, text=True)
        key = r.stdout.strip()
    if not key:
        sys.exit("找不到 API key。請自己在終端機設定，不要貼在對話裡。")
    return key

def call(path, body=None):
    data = json.dumps(body).encode() if body is not None else None
    for n in range(3):
        req = urllib.request.Request(BASE + path, data=data, headers={"x-goog-api-key": api_key(), "Content-Type": "application/json"})
        try:
            with urllib.request.urlopen(req, timeout=180) as r:
                return json.load(r)
        except urllib.error.HTTPError as e:
            msg = e.read().decode("utf-8", "replace")
            if e.code in (429, 500, 503) and n < 2:
                time.sleep(5 * (n + 1)); continue
            try: msg = json.loads(msg)["error"]["message"]
            except Exception: msg = msg[:300]
            sys.exit(f"API 錯誤 {e.code}：{msg}")
        except urllib.error.URLError as e:
            sys.exit(f"連不上 Gemini：{e.reason}")

def voices(a):
    q = [("page_size", "50")]
    for k in ("language_code", "gender", "accent", "search"):
        if getattr(a, k): q.append((k, getattr(a, k)))
    found = call("/voices?" + urllib.parse.urlencode(q)).get("voices") or []
    for v in found:
        name = v.get("display_name") or v.get("displayName") or ""
        print(" | ".join(str(x) for x in (v.get("id") or v.get("name"), name, v.get("language_code") or v.get("languageCode"), v.get("accent"), v.get("gender"), v.get("description")) if x))
    if not found: print("沒有符合的聲音，放寬條件再試。")

def build(s, only=None, seed=None):
    speakers, lines = s["speakers"], s["lines"]
    if only: lines = [x for x in lines if x["speaker"] == only]
    if not lines: sys.exit("沒有台詞可以產生。")
    unknown = {x["speaker"] for x in lines} - set(speakers)
    if unknown: sys.exit("這些說話者沒有設定聲音：" + "、".join(sorted(unknown)))
    used = list(dict.fromkeys(x["speaker"] for x in lines))
    if len(used) > 2: sys.exit("一次最多兩位說話者，請拆成兩個台詞檔。")
    content = []
    for x in lines:
        note = {"type": "speech_metadata"}
        style = "，".join(t for t in (speakers[x["speaker"]].get("style"), x.get("style")) if t)
        if style: note["style"] = style
        if len(used) == 2: note["speaker"] = x["speaker"]
        content.append({"type": "text", "text": x["text"], "annotations": [note]})
    cfg = ({"speakers": [{"speaker": u, "voice": speakers[u]["voice"]} for u in used]}
           if len(used) == 2 else [{"voice": speakers[used[0]]["voice"]}])
    gen = {"speech_config": cfg}
    if seed is not None: gen["seed"] = seed
    return {"model": s.get("model", "gemini-3.8-flash-tts"), "input": [{"type": "user_input", "content": content}],
            "response_format": {"type": "audio"}, "generation_config": gen}

def audio(resp):
    found = [c["data"] for st in resp.get("steps", []) if st.get("type") == "model_output"
             for c in st.get("content", []) if c.get("type") == "audio" and c.get("data")]
    if not found: sys.exit("API 沒有回傳聲音。" + json.dumps(resp, ensure_ascii=False)[:300])
    return base64.b64decode(found[-1])

def free(p):
    n, q = 2, p
    while q.exists(): q = p.with_name(f"{p.stem}-{n}{p.suffix}"); n += 1
    return q

def say(a):
    s = json.loads(pathlib.Path(a.script).read_text(encoding="utf-8"))
    out = pathlib.Path(a.out); out.parent.mkdir(parents=True, exist_ok=True)
    if a.split:
        jobs = [(build({**s, "lines": [x]}, seed=a.seed), out.with_name(f"{out.stem}-{i:02d}-{x['speaker']}{out.suffix}")) for i, x in enumerate(s["lines"], 1)]
    else:
        jobs = [(build(s, a.speaker, a.seed), out)]
    if a.dry_run:
        print(json.dumps([j[0] for j in jobs], ensure_ascii=False, indent=2)); return
    for t in range(a.takes):
        for body, p in jobs:
            data = audio(call("/interactions", body))
            if data[:4] != b"RIFF": sys.exit("回傳的不是 WAV，格式可能改了，請查官方文件。")
            p = free(p); p.write_bytes(data); print(p)

p = argparse.ArgumentParser(); sub = p.add_subparsers(dest="cmd", required=True)
v = sub.add_parser("voices"); v.set_defaults(f=voices)
v.add_argument("--language", dest="language_code"); v.add_argument("--gender"); v.add_argument("--accent"); v.add_argument("--search")
g = sub.add_parser("say"); g.set_defaults(f=say)
g.add_argument("script"); g.add_argument("-o", "--out", default="out.wav"); g.add_argument("--takes", type=int, default=1, choices=range(1, 6))
g.add_argument("--seed", type=int); g.add_argument("--speaker"); g.add_argument("--split", action="store_true"); g.add_argument("--dry-run", action="store_true")
a = p.parse_args(); a.f(a)
```