# Before / after: one real chapter rewritten goal-first

Source: zephyr_tutor `codestory/03-boot`, 第 1 回「從上電第一條指令到切進 PSP」 (Cortex-M3, `qemu_cortex_m3`).
"Before" is the first published version; "after" follows `style.md` and passes `build.js` / `check.js`.

## Chapter level

**Before** — `series.json` gives a question, and the answer lists everything the chapter touches:

```json
"question": "CPU 剛上電時硬體讀了向量表哪兩個字，組語又為什麼要把堆疊從 MSP 切到 PSP？",
"answer": "硬體從向量表載入指向 z_main_stack 頂端的 MSP 與 z_arm_reset；組語用 BASEPRI 遮蔽中斷，把 PSP 指到 …"
```

Two questions joined by 「又」, an answer the reader cannot hold in their head, and a fifth section 「驗收：跳進
z_prep_c 時的 CPU 狀態」 that is not a step toward anything.

**After** — one goal, the state when done, and the last section becomes the chapter's `verify()`:

```json
"goal": "讓 CPU 能安全地執行第一行 C 程式。",
"done": "MSP 指向 z_main_stack 頂端、BASEPRI 擋住一般中斷、C 程式改用 PSP 在 z_interrupt_stacks 上跑，CPU 停在 z_prep_c 第一行。"
```

```js
.verify('<p>在 QEMU 用 GDB 停在 <code>z_prep_c</code> 第一行，執行 <code>info registers pc msp psp control basepri</code>：</p>' +
  '<p><code>pc 0x1d30 &lt;z_prep_c&gt;</code>、<code>msp 0x20001058</code>、<code>psp 0x20000b58</code>、<code>control 0x2</code>、<code>basepri 0x20</code></p>' +
  '<p>對照總目標：PSP 有堆疊、一般中斷被擋住、MSP 仍在 z_main_stack 頂端等著交給中斷。<b>CPU 已能安全執行 C。</b></p>')
```

Section titles, before → after:

| before (code / question) | after (goal) |
|---|---|
| CPU 剛上電，第一個堆疊和第一條指令從哪裡來？ | 讓 CPU 找到第一條指令 |
| MSP 明明已經有值了，reset.S 為什麼又設一次？ | 確保堆疊是我們指定的 |
| 開機還沒準備好，怎麼擋住中斷？ | 開機期間擋住中斷 |
| （PSP 切換） | 把 MSP 空出來給中斷用 |
| 驗收：跳進 z_prep_c 時的 CPU 狀態 | → chapter `verify()` |

## Section level: §2

### Bad

```js
.section('MSP 明明已經有值了，reset.S 為什麼又設一次？', { lead: 'B1 關掉的 #if 很多，真正執行的只有兩行' })
.p('打開 <code>reset.S</code>，你會看到一大堆 <code>#if</code>。在 <code>B1</code> 的 <code>.config</code> 裡，' +
   '<code>INIT_ARCH_HW_AT_BOOT</code>、<code>SOC_EARLY_RESET_HOOK</code>、<code>PM_S2RAM</code> 都沒有開，所以這些區塊不會被編譯進去。' +
   '剩下最先執行的，就是重設 MSP 的兩行。')
.code({ /* ldr r0, =z_main_stack + …; msr msp, r0 */ })
.p('第一行把 z_main_stack 頂端的位址載入 r0，第二行把它寫進 MSP。值跟向量表第 0 格一模一樣。')
.p('為什麼要重寫？原始碼註解列了三種情況：開了 PM_S2RAM、開了 INIT_ARCH_HW_AT_BOOT（…），或開了 INIT_STACKS。…')
.fig({ /* RAM: three stacks, MSP at z_main_stack:end */ })
.p('另外，<code>z_arm_reset</code> 還有一個別名 <code>__start</code>。…')
.conclude('在 B1 上 reset.S 第一件事是把 MSP 重設為 z_main_stack 頂端；這個值與向量表相同，重設是為了 3 種情況：…')
```

What goes wrong:

1. The title names a file and asks a question; it does not say what this step achieves.
2. It opens with the source file (「打開 reset.S」), not with a problem. The reader meets three config names before
   knowing why they should care.
3. Main line carries detail the goal does not need: which `#if`s are off, the three config options, the `__start` alias.
4. The reason (MSP may be stale when someone jumps straight in) arrives **after** the code, so the reader could not
   have guessed the code.
5. The result has no measured value.

### Good

```js
.section('確保堆疊是我們指定的', {
  goal: '不管 CPU 是怎麼被啟動的，MSP 都指向 <code>z_main_stack</code> 頂端。',
  problem: '上一節的向量表已經把 MSP 設好了，為什麼還要再設？因為不是每次啟動都經過向量表。' +
    'bootloader 或 debugger 可能直接跳到 <code>z_arm_reset</code>，這時 MSP 是舊值；省電喚醒也一樣。' +
    '所以 <code>z_arm_reset</code> 的第一件事，就是不靠硬體，自己再設一次。' })
.p('程式只有兩行：')
.code({ /* same window */ })
.p('第一行把 z_main_stack 頂端的位址載入 r0，第二行把它寫進 MSP。值跟向量表第 0 格一模一樣。')
.p('在 B1，這兩行只是把同一個值再寫一次，但它讓後面的程式不必假設「是誰啟動我的」。')
.fig({ /* same figure */ })
.aside('打開 reset.S 會看到一大堆 #if。B1 的 .config 沒開 INIT_ARCH_HW_AT_BOOT、SOC_EARLY_RESET_HOOK、PM_S2RAM …' +
       '另外 z_arm_reset 有別名 __start，因為有些 bootloader 會找這兩個符號直接跳進來。', { kind: 'deep' })
.conclude('MSP 一定指向 z_main_stack 頂端，不論 CPU 是從向量表還是被別的程式跳進來。',
  { proof: '執行完 <code>msr msp, r0</code> 後 <code>p/x $msp</code> → <code>0x20001058</code>（與向量表第 0 格相同）' })
```

Why it works: after reading only the goal and problem, the reader can guess "load the stack top, write it to MSP" —
and the code is exactly that. With `?main` (deep asides removed) the section is still complete.

## Explain-before-use, from §1 of the same chapter

Before, `.word` appeared in the code block and the text went straight to 「第一，`.word z_main_stack + …` 是第 0 格」.
After, one paragraph comes first:

> 先看 `.word`：它是組譯器指令，不是 CPU 指令，不會被執行。意思是「在這個位置放一個 32 位元的值」，像 `z_arm_reset`
> 這種符號會由組譯器和 linker 換成真實位址。所以向量表只是一張**位址表**，不是程式。
