# Linux 核心導讀

給學過作業系統的大學生與碩士生：從課本走到真正的工程。原始碼固定在 Linux `v7.4`，arm64。

全部章節見 [OUTLINE.md](OUTLINE.md)，沒驗證到的項目見 [UNCONFIRMED.md](UNCONFIRMED.md)，規則見 [SPEC.md](SPEC.md)。

閱讀和作答不用安裝任何東西。要自己跑頁面上的實驗，先照 [SPEC.md](SPEC.md) §1 建立原始碼磁碟映像（需要 Apple 晶片的 Mac）。

線上閱讀：https://robertttbs.github.io/linux-tutor/ 。每一回都有選擇題，學到哪裡看[學習進度](codestory/index.html)。也可以[用語音上課](#語音上課claude-code-或-antigravity實驗版)。

網站版（測試中）：https://linux-tutor.robertttbs.workers.dev 。內容相同，另外可以用自己的 Gemini API key 在瀏覽器裡語音上課。

授權：工具程式與網站外殼 MIT，教材正文與題庫 CC BY-SA 4.0，實驗程式 GPL-2.0，範圍見 [LICENSE](LICENSE)。頁面裡引用的 Linux kernel 原始碼（v7.4）版權屬原作者，授權是 GPL-2.0。

本網站為非官方教學筆記，與 Linux Foundation 無關；Linux 為 Linus Torvalds 之註冊商標。

## 建議閱讀順序

先讀共同基礎，再依興趣選一條路線。路線內照箭頭順序讀。

### 共同基礎（全部路線必讀）
[Ch1 系統全貌與讀原始碼](codestory/01-overview/index.html) → [Ch2 資料結構](codestory/02-data-structures/index.html) → [Ch3 開機](codestory/03-boot/index.html) → [Ch4 process 與 thread](codestory/04-process/index.html) → [Ch5 system call](codestory/05-syscall/index.html) → [Ch8 中斷](codestory/08-interrupts/index.html) → [Ch9 同步](codestory/09-synchronization/index.html) → [Ch10 RCU 與 per-CPU](codestory/10-rcu-percpu/index.html) → [Ch6 排程器](codestory/06-scheduler/index.html)

Ch3 趕時間可以先跳過。

### 除錯工具（建議基礎之後就讀）
[Ch17 追蹤與除錯](codestory/17-tracing-debug/index.html)

### 路線
- **記憶體**：[Ch11 實體記憶體](codestory/11-page-alloc/index.html) → [Ch12 虛擬記憶體](codestory/12-virtual-memory/index.html) → [Ch13 page cache 與回收](codestory/13-reclaim/index.html)
- **儲存與 I/O**：[Ch11 實體記憶體](codestory/11-page-alloc/index.html) → [Ch12 虛擬記憶體](codestory/12-virtual-memory/index.html) → [Ch13 page cache 與回收](codestory/13-reclaim/index.html) → [Ch14 VFS 與 block](codestory/14-vfs-block/index.html) → [Ch15 device model](codestory/15-device-model/index.html) → [Ch22 io_uring](codestory/22-io-uring/index.html)
- **網路**：[Ch7 多核排程](codestory/07-multicore/index.html) → [Ch11 實體記憶體](codestory/11-page-alloc/index.html) → [Ch16 時間與 timer](codestory/16-time-timer/index.html) → [Ch18 網路收發](codestory/18-net-path/index.html) → [Ch19 TCP/IP](codestory/19-tcp-socket/index.html) → [Ch20 XDP](codestory/20-xdp/index.html) → [Ch21 eBPF](codestory/21-ebpf/index.html)
- **虛擬化與容器**：[Ch11 實體記憶體](codestory/11-page-alloc/index.html) → [Ch12 虛擬記憶體](codestory/12-virtual-memory/index.html) → [Ch13 page cache 與回收](codestory/13-reclaim/index.html) → [Ch23 cgroup 與 namespace](codestory/23-cgroup-namespace/index.html) → [Ch15 device model](codestory/15-device-model/index.html) → [Ch18 網路收發](codestory/18-net-path/index.html) → [Ch24 KVM 與 virtio](codestory/24-kvm-virtio/index.html)
- **driver 開發**：[Ch11 實體記憶體](codestory/11-page-alloc/index.html) → [Ch15 device model](codestory/15-device-model/index.html) → [Ch16 時間與 timer](codestory/16-time-timer/index.html)

### 收尾：把修改送進 upstream
[Ch25 開發流程](codestory/25-dev-process/index.html) → [Ch26 除錯案例](codestory/26-debug-cases/index.html)

Ch26 需要 Ch9、Ch17、Ch25。

## 章節表

| 章 | 連載 | 逐步圖解 |
|---|---|---|
| Ch1 系統全貌與讀原始碼的方法 | [連載](codestory/01-overview/index.html) | [圖解](codeviz/01-overview/intro.html) |
| Ch2 kernel 的資料結構 | [連載](codestory/02-data-structures/index.html) | [圖解](codeviz/02-data-structures/intro.html) |
| Ch3 開機 | [連載](codestory/03-boot/index.html) | [圖解](codeviz/03-boot/intro.html) |
| Ch4 process 與 thread | [連載](codestory/04-process/index.html) | [圖解](codeviz/04-process/intro.html) |
| Ch5 系統呼叫與 exception entry | [連載](codestory/05-syscall/index.html) | [圖解](codeviz/05-syscall/intro.html) |
| Ch6 排程器 | [連載](codestory/06-scheduler/index.html) | [圖解](codeviz/06-scheduler/intro.html) |
| Ch7 多核排程 | [連載](codestory/07-multicore/index.html) | [圖解](codeviz/07-multicore/intro.html) |
| Ch8 中斷與延遲執行 | [連載](codestory/08-interrupts/index.html) | [圖解](codeviz/08-interrupts/intro.html) |
| Ch9 同步 | [連載](codestory/09-synchronization/index.html) | [圖解](codeviz/09-synchronization/intro.html) |
| Ch10 RCU 與 per-CPU | [連載](codestory/10-rcu-percpu/index.html) | [圖解](codeviz/10-rcu-percpu/intro.html) |
| Ch11 實體記憶體配置 | [連載](codestory/11-page-alloc/index.html) | [圖解](codeviz/11-page-alloc/intro.html) |
| Ch12 虛擬記憶體與缺頁 | [連載](codestory/12-virtual-memory/index.html) | [圖解](codeviz/12-virtual-memory/intro.html) |
| Ch13 page cache、回收與 OOM | [連載](codestory/13-reclaim/index.html) | [圖解](codeviz/13-reclaim/intro.html) |
| Ch14 VFS 與 block 層 | [連載](codestory/14-vfs-block/index.html) | [圖解](codeviz/14-vfs-block/intro.html) |
| Ch15 device model 與 driver | [連載](codestory/15-device-model/index.html) | [圖解](codeviz/15-device-model/intro.html) |
| Ch16 時間與 timer | [連載](codestory/16-time-timer/index.html) | [圖解](codeviz/16-time-timer/intro.html) |
| Ch17 追蹤與除錯 | [連載](codestory/17-tracing-debug/index.html) | [圖解](codeviz/17-tracing-debug/intro.html) |
| Ch18 網路收發路徑 | [連載](codestory/18-net-path/index.html) | [圖解](codeviz/18-net-path/intro.html) |
| Ch19 TCP/IP 與 socket | [連載](codestory/19-tcp-socket/index.html) | [圖解](codeviz/19-tcp-socket/intro.html) |
| Ch20 XDP 與 AF_XDP | [連載](codestory/20-xdp/index.html) | [圖解](codeviz/20-xdp/intro.html) |
| Ch21 eBPF | [連載](codestory/21-ebpf/index.html) | [圖解](codeviz/21-ebpf/intro.html) |
| Ch22 io_uring 與非同步 I/O | [連載](codestory/22-io-uring/index.html) | [圖解](codeviz/22-io-uring/intro.html) |
| Ch23 cgroup、namespace 與容器 | [連載](codestory/23-cgroup-namespace/index.html) | [圖解](codeviz/23-cgroup-namespace/intro.html) |
| Ch24 虛擬化：KVM 與 virtio | [連載](codestory/24-kvm-virtio/index.html) | [圖解](codeviz/24-kvm-virtio/intro.html) |
| Ch25 kernel 開發流程 | [連載](codestory/25-dev-process/index.html) | [圖解](codeviz/25-dev-process/intro.html) |
| Ch26 實戰除錯案例 | [連載](codestory/26-debug-cases/index.html) | [圖解](codeviz/26-debug-cases/intro.html) |

## 線上選擇題與學習進度

每一節開頭有一題「先想一想」，最後有一題「確認一下」。直接在頁面上作答，不需要帳號，也不需要安裝任何東西。

- 答錯時會說明這個想法哪裡不對，再換一題。
- 答對或答錯都可以按「重新作答」，清掉那一節再做一次。
- 每一節會標成「學過」「待複習」或「沒學過」，你也可以自己改。
- 全書進度和待複習的清單在[學習進度](codestory/index.html)。
- 作答和進度只存在你的瀏覽器，不會送出去。

## 語音上課：Claude Code 或 Antigravity（實驗版）

這兩個工具本身就有即時語音，所以**不需要 API key，也不用設定 `tutor/.env`**。家教直接在通話裡和你對話，同時在頁面標出正在講的程式碼、圖或動畫步驟，並出選擇題。

需要 Node 22.12 以上，以及下表其中一個工具。

1. 把這個 repo clone 到自己的電腦。
2. 用其中一個工具開這個資料夾，再開語音：

   | 工具 | 怎麼開語音 |
   |---|---|
   | Claude 桌面版 | 開一個 Claude Code session，按「Talk to Claude」 |
   | Antigravity | 開一個本機對話，訊息框留空，按「Start Voice mode」 |

3. 說「開始學習」。家教會說出你上次的進度，再給你最多 2 個選擇。第一次用時，會從第 1 章第 1 回開始建議。也可以直接說「上第 2 章第 1 回」。

選好之後，家教會自己啟動本機服務並打開頁面，你不用先開 http://localhost:4174/ 。
正確的頁面網址結尾是 `?tutor=claude`（Antigravity 也一樣），面板標題是「語音上課」。如果面板標題是「語音家教」，而且有「開始」按鈕，那是 API key 版。這時對家教說「用直接互動的方式上課」。

作答、跳節、動畫和筆記的說明見 [tutor/README.md](https://github.com/RobertttBS/linux-tutor/blob/main/tutor/README.md)。

沒有這兩個工具時，可以用自己的 Gemini API key 上課，步驟見 [API key 版](https://github.com/RobertttBS/linux-tutor/blob/main/tutor/README.md#api-key-版)。
