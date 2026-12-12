# Removing Armadillo DRM from Super Granny (`prog.exe`)

A teardown of how the protected game binary was turned into a standalone, DRM‑free executable — what the protection was, how the program actually ran, and the exact pipeline used to reconstruct a clean PE.

---

## 1. The target

| | |
|---|---|
| Protected original | `prog_armadillo.exe` — 3,527,312 bytes (2011) |
| Protector | **Armadillo / SoftwarePassport** (Silicon Realms Toolworks) |
| Game | *Super Granny* (BASS audio + Direct3D8), loads a 93 MB `pack.boo` asset archive |
| Final DRM‑free output | `prog` — 5,167,104 bytes, md5 `7ff508a6432313f72de20c1408077b9c` |
| Original entry point (OEP) | `0x51a6b9` (MSVC CRT `__tmainCRTStartup`) |

On disk the protected file's real sections (`.text`, `.rdata`, `.data`, `.data1`) have **raw size 0** — they are empty and only get filled at runtime. The one section with real bytes is `.text1`, the Armadillo engine/loader stub. A ~2.6 MB `.pdata` section holds the compressed engine DLL and payload.

---

## 2. The protection stack

Armadillo is a configurable protector. By decoding the config word at runtime

```
cfg = [0x632534] ^ [0x6324d4] ^ [0x6324f0] = 0x00e38860
```

the exact feature set in this build was established:

| Feature | Bit | State | What it does |
|---|---|---|---|
| **Debug‑Blocker** | — | **ON** | The launched process forks a *second copy of itself* and debugs it. The parent is the debugger; the child runs the game. You can't attach your own debugger because the child already has one. |
| **Import Elimination** | — | **ON** | Every `call [IAT]` is rewritten to `call [token]`, where `token` is a scattered, unmapped address. There is no normal import table left. |
| **Code Splicing** | — | **ON** | ~2099 real instructions are lifted out of `.text` and replaced with a `jmp` to a trampoline (which holds the real instructions + junk + a `jmp` back). |
| CopyMem‑II | `0x4` | **OFF** | (page‑level on‑demand decryption — *not* used here) |
| Nanomites | `0x200` | **OFF** | (branch‑instruction `int3` tables — *not* used here) |

Confirming CopyMem/nanomites were **off** was a turning point: it meant there was no runtime‑only hidden table of hundreds of holes to chase. The reconstruction could be fully static once the child was dumped.

---

## 3. How the protected program actually runs

Traced from the entry point, the control flow is:

```
EP 0x5fd8bb  (engine CRT start, in .text1 — plaintext on disk)
  → __tmainCRTStartup 0x5fd6db
  → engine WinMain  FUN_005dc430(0x400000, …)
  → loader          FUN_005da440
        • decompress the game ("child") image into memory
        • CreateMutexA → role split:
              no mutex  → PARENT: CreateProcessA a 2nd copy, then
                          WaitForDebugEvent loop  (0x5e38d9) — the Debug‑Blocker
              mutex set → CHILD:  run the actual game
        • resolve imports (see §6)
  → OEP 0x51a6b9  (the real game)
```

**Import resolution** happens in two tiers, both feeding scattered `call [token]` sites:

- **~496 "by‑name" sites** — resolved once at load by Armadillo's name‑based resolver, which eagerly rewrites each call site's operand from the fake token to a real resolved IAT slot. These are cleanly reconstructable.
- **~108 "ArmAccess" sites** — routed through `ArmAccess.DLL`, Armadillo's runtime indirection layer: per‑import handle‑tracking stub wrappers that forward into a named jump table (`0x3b58xxx`) of resolved API pointers. These never expose a plain pointer and had to be resolved by hand.

Token → API is a many‑to‑one map (`DECODE(token) → index → IAT[index] → API`) where `DECODE` is a **non‑linear** scramble — proven non‑affine by a GF(2) rank test on known token/index pairs, which is why no XOR/rotate/CRC formula could reproduce it.

---

## 4. The key tooling decision

The breakthrough was realizing the whole thing could be driven **in‑sandbox under Wine**, with **Unicorn** as a CPU to step the engine without tripping anti‑debug:

- **Wine 9.0** (split‑WOW64, 32‑bit loader) + **winedbg** — to run and debug the real binary. ptrace‑attaching the live process fails (Wine's own Debug‑Blocker uses ptrace; you can't have two debuggers), but **winedbg survives** and **SIGSTOP + `/proc/pid/mem` reads are non‑invasive**.
- A custom **Unicorn "bridge"** — maps `prog.exe` at `0x400000`, runs the engine loader instruction‑by‑instruction, and **bounces every Win32 API call out to the real Wine DLL** instead of stubbing it. Unicorn is invisible to Armadillo's anti‑debug because it *is* the CPU.

QEMU‑full‑system and a two‑process Debug‑Blocker emulation were evaluated and rejected as overkill; the bridge running the **child** instance was enough.

---

## 5. Step 1 — Extract the child image

Running the engine's loader in the bridge decompresses and lands the real game at `0x400000`, which is then dumped (`inlined.exe` — the OEP image with splices present). Getting the bridge to faithfully execute the engine required a chain of fidelity fixes, each a real bug:

- **Guest TEB** — the engine's SEH prologue (`push fs:[0]`) was clobbering the host thread's exception list → gave the guest its own TEB.
- **GDT with real segment descriptors** — Unicorn ignores `FS_BASE` in 32‑bit mode; had to install a GDT with DS/ES/SS/GS flat + FS→TEB (and *not* reload CS, which faults).
- **Page‑granular 1:1 memory mapping** with a mapped‑page bitmap to avoid `UC_ERR_MAP` overlaps.
- **DLL pages mapped non‑executable** so any fetch into a DLL faults and bounces to the real API, instead of Unicorn executing Wine's code.
- **Measured stdcall cleanup** — instead of guessing each API's arg count, the bridge measures the real `ret N` the callee performs, so the guest `esp` stays correct.
- **Identity spoofing** — `GetModuleHandle(NULL)`→`0x400000`, `GetModuleFileName(NULL)`→`prog.exe`'s path, so Armadillo found "its own" image (otherwise: *"Cannot locate protected program data"*).
- **Green‑thread scheduler** — the fingerprint/init code spawns worker threads (WMI/COM); a single‑Unicorn‑context cooperative scheduler runs them with real OS/COM semantics. (A nasty bug here: `uc_mem_write` corrupting host‑backed memory — fixed by writing guest memory via direct host pointers.)
- **SEH exception dispatch** — faults the program is built to catch (its own `__try` blocks, Armadillo's `0F 3F`/illegal‑instruction probes) are dispatched to the guest's `fs:[0]` handler chain, mimicking Windows.
- **Missing DLLs built from source** — `zlibwapi.dll` (zlib with the stdcall `ZLIB_WINAPI` convention) and `LIBBZ2.dll` were compiled with MinGW so the game's dynamic loads succeeded.

---

## 6. Step 2 — Un‑splice the code

Code splicing is reversed in three passes (in `cap/`):

1. **`inline.py` / `splice_insns`** — for each of the **2099** splice sites, follow the `jmp` to the out‑of‑image trampoline, disassemble the real instructions up to the `jmp`‑back terminator, and record them → `recon.pkl`.
2. **`dorc`** — strip Armadillo's junk padding, which comes as *cancelling pairs* (`push X`/`pop X`, `not`/`not`, `xchg r,r`/`xchg r,r`, `bswap`/`bswap`) plus standalone no‑ops.
3. **`build_text.py`** — place each reconstruction back at its site and NOP‑fill the gap left where the splice region was larger than the recovered instructions → `text_inlined_fixed.bin`.

This `.text` then replaces the dumped image's code → `inlined_fixed.exe`.

---

## 7. Step 3 — Reconstruct the imports (the hard part)

The eliminated imports had to be turned back into a normal import table. The authoritative data came from **Armadillo's own resolver**, observed in the bridge:

- The eager pass walks a **604‑entry site table** and rewrites each `call [token]` → `call [real IAT slot]`. Capturing those patches gives **site → slot**.
- The by‑name resolver's binds give **slot → API** (ground truth for ~496 sites).
- For the **ArmAccess‑managed slots**, each stub was traced to the named jump table (`0x3b58xxx` / `0x3b824xx`), whose entries are real resolved API pointers. Where a stub's forward was ambiguous (handle managers, `*ptr+0x64` dispatchers), the **call‑site context in the dumped `.text`** disambiguated it — e.g. a complete memory‑mapped‑file lifecycle cross‑validated five indices at once:

  ```
  CreateFileA → CreateFileMappingA → MapViewOfFile → UnmapViewOfFile → CloseHandle
  ```

Final tally: **604 call sites**, **541 distinct tokens**, **~226 distinct imports across 15 DLLs** (KERNEL32, USER32, GDI32, ADVAPI32, SHELL32, comdlg32, SHLWAPI, WS2_32, RPCRT4, ole32, WINMM, BASS, zlibwapi, LIBBZ2, d3d8). Every site's resolution was recorded with a confidence rating; the handful of initially‑uncertain ones (e.g. `_setmbcp`'s `GetACP` vs `GetOEMCP`) were pinned to confidence 5 by decompiling the enclosing function.

Note: Scylla/ImpREC can't do this part. Those tools walk an IAT of resolved pointers and name them; Import Elimination specifically leaves no such table, so the ArmAccess subset is a manual, resolver‑tracing job.

---

## 8. Step 4 — Rebuild the PE

`build_final_fixed.py` assembles the standalone binary from `inlined_fixed.exe`:

- Append a new **`.nimp` section** holding a real import directory + ILT/IAT + hint‑name tables for the ~226 APIs, and point the PE Import data‑directory at it.
- Rewrite all **604** `call [token]` operands to their correct new IAT slots (each validated against the on‑disk token before patching).
- Set `AddressOfEntryPoint` = OEP `0x51a6b9`.
- Zero the stale Authenticode **SECURITY** directory; fix `SizeOfImage` and the section count.

Validation confirmed the Windows/Wine loader resolves **all** imports with zero "procedure not found" failures.

---

## 9. Step 5 — The `bad_alloc` bug, and fixing the *generator*

The first rebuilt binary ran through startup but aborted with an uncaught `std::bad_alloc`. Reproduced deterministically under `winedbg`:

```
operator new(0xbb71175a)   ← ~3 GB request → allocation fails → bad_alloc → abort
```

It happened in the **`pack.boo` directory parser** (`0x4121a0`). The node parsed *correctly* (child count, flags, stream position all matched the real archive) — the only wrong value was the allocation size, read from an **uninitialized stack slot**.

Root cause was **not** runtime state — it was a bug in the un‑splicer. At `0x412240` the real instruction is:

```
push 0x3c        ; 6a 3c   — pushes 60 (the node size) as the operator new argument
```

`build_text.py`'s `is_junk()` had over‑classified lone `push`/`pop`/`neg`/`xchg` as junk. Armadillo uses those opcodes only as *cancelling pairs* (harmless if left in place), but a lone one right after a splice is **real code**. The gap‑fill walker skipped the real `push 0x3c` and NOP'd it → `operator new` read whatever garbage was on the stack.

A diff of the shipped binary against the clean reconstruction found this pattern at **14 sites**:
- **11** were real instructions wrongly clobbered (argument pushes, two epilogue `pop` sequences that were silently corrupting the stack, two `neg eax` idioms — several are even branch targets) → **restored** (19 bytes).
- **3** were genuine orphan junk (`iretd`, two `xchg ax,dx`) → correctly left as NOP.

The fix was applied to the **generator**, not just the output:

```python
# before — ate real instructions:
if m in ('xchg','bswap','push','pop','pushal','popal','pushfd','popfd'): return True
...
if m in ('not','neg','inc','dec','clc','stc','cld','std','cmc','salc'): return True

# after — only genuine no-ops / orphan filler:
if m in ('xchg','bswap'): return True
if m in ('iret','iretd','iretq','retf'): return True
```

Re‑running the full pipeline with the fixed `is_junk` NOP‑fills only the 3 genuine‑junk sites (5 bytes), touches none of the 11 real instructions, and regenerates a binary **byte‑identical** (same md5 `7ff508a6…`) to the hand‑validated one.

---

## 10. Validation

Under Wine + winedbg in the sandbox:

- The huge‑allocation tripwire **never fires** — no 3 GB request.
- The `pack.boo` loader runs to completion and returns to `0x40c314`.
- No unhandled exception; the one C++ exception during loading is the loader's own, caught and unwound normally.
- Execution proceeds to GPU init, where the **headless** sandbox (no graphics device) stops it — past the pack load, which is where the old build died.

On the user's real hardware (Proton + GPU), this is where the game window comes up. The original `prog_armadillo.exe` runs on that same Proton setup, confirming the environment is capable; the DRM‑free build now reaches the same point.

---

## 11. Honest notes / lessons

- **The anti‑analysis half was the sophisticated part; the "ordinary" half (a clean full image) was the last blocker.** Armadillo/SoftwarePassport was thoroughly documented and defeated by the RE scene years ago (Yason's *Art of Unpacking*, AndreaGeddon's Armadillo analyses, Ferrie's *Anti‑unpacker tricks*) — this work re‑derived the known techniques via emulation rather than inventing anything new.
- **winedbg + Unicorn in‑sandbox** was the enabling capability; a lot of effort was wasted earlier assuming the only path was a debugger on the user's machine.
- **Two slot‑address spaces** (where call sites point vs. where the by‑name resolver writes) caused several wrong import bindings before the per‑token site→slot→API chain was nailed down. The `GetProcessHeap` vs `SetFileAttributesA` mix‑up at `idx 131` (a NULL heap handle → first crash) was one of these.
- **The crash was a build defect, not a runtime mystery.** Chasing it as "runtime hole restoration" was a long detour; it was always the un‑splicer eating `push 0x3c`.

---

## 12. Deliverable & regeneration

**Output:** `prog` (rename to `prog.exe` to run) — Armadillo parent/engine removed, 2099 splices re‑inlined, imports rebuilt into `.nimp`, 604 call sites patched, OEP set.

**Pipeline (reproducible):**

```
cap/inline.py        # splice sites → recon.pkl
cap/build_text.py    # recon + fixed is_junk + NOP-fill gaps → text_inlined_fixed.bin
                     # → apply onto dumped image → inlined_fixed.exe
rebuild/build_final_fixed.py
                     # add .nimp import table, patch 604 sites, set OEP → prog.exe
```

Everything needed to re‑derive the correct binary is in the fixed scripts — re‑running the pipeline produces the same crash‑free `prog.exe` byte‑for‑byte.
