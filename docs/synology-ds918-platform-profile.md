# Synology DS918+ Hardware & Benchmark Profile

Reference hardware, OS, toolchain, and empirical performance baseline for Folio's production target (**Synology DS918+ / DSM 7**, Apollo Lake `x86_64`).

> **Why this document exists**: Folio is developed on Apple Silicon laptops, whose single-core SIMD, process spawn latency, and memory subsystem differ by an order of magnitude from a low-power Apollo Lake NAS. Architecture, concurrency, codec, and caching decisions for media processing must be anchored to real DS918+ behavior rather than local laptop timings.

---

## 1. Hardware & OS Baseline

| Component                       | Spec / Observed Behavior                                                                                                                                             | Architectural Implication                                                                                                      |
| ------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| **Platform**                    | Synology DS918+ (DSM 7, Apollo Lake `x86_64`)                                                                                                                        | 4-bay consumer NAS                                                                                                             |
| **CPU**                         | Intel Celeron J3455 @ 1.50 GHz (4 cores / 4 threads)                                                                                                                 | Low single-thread IPC; **SSE4.2 / AES-NI only, no AVX2** — avoid AVX2-heavy encoders (e.g., WebP/AVIF) on hot paths            |
| **Kernel**                      | Linux 4.4 LTS (`x86_64` SMP)                                                                                                                                         | Older VM subsystem; multi-threaded `mmap` suffers `mmap_sem` contention and inflated RSS compared to bounded `file.readinto()` |
| **GPU / Hardware Acceleration** | DRM render node is restricted to privileged system groups and inaccessible to unprivileged user-space processes; stock `ffmpeg` is compiled with **zero `hwaccels`** | User-space runtime cannot rely on VAAPI or Quick Sync; all decode/scale work runs on CPU                                       |
| **Process Model**               | Unprivileged user-space Node.js daemon (no root privileges, no container layer required)                                                                             | Must stay self-contained with zero runtime `node_modules` and zero on-device native compilation                                |

---

## 2. Preinstalled User-Space Runtime & Native Toolchain

Audited on DSM 7 (DS918+):

### Available Binaries & Runtimes

| Tool / Runtime                              | Version / Capabilities                                                                                     | Role in Folio                                                     |
| ------------------------------------------- | ---------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| **Node.js**                                 | `v26.13.1` (built-in `node:sqlite`)                                                                        | HTTP server, WAL SQLite store, EXIF header extractor, CLI         |
| **Python 3**                                | `3.8.15` (stdlib + `ctypes`, **no Pillow**)                                                                | Persistent 4-thread `ctypes` bridge (`turbo-worker.py`)           |
| **FFmpeg**                                  | `4.1.9` — **no `image2` muxer**, **no `libx264`/`aac`**, **no `hwaccels`**; supports `-c:v mjpeg -f mjpeg` | Fallback thumbnailer for non-JPEG formats; video capability probe |
| **ImageMagick** (`convert`)                 | ImageMagick 6 Q8                                                                                           | Secondary fallback thumbnailer when `ffmpeg` fails                |
| **libjpeg-turbo CLI** (`djpeg`, `jpegtran`) | Preinstalled (`cjpeg` absent)                                                                              | Superseded by persistent `libturbojpeg` shared-library worker     |

### Available Native Shared Libraries

| Shared Library        | SONAME / Version                                                     | Status in Folio                                                                                                                                          |
| --------------------- | -------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **libjpeg-turbo**     | `libturbojpeg.so.0` (`0.2.0`)                                        | **Primary Tier 2/3 engine**: SIMD DCT scaling (`1/8`..`8/8`), `tjDecompressToYUV2`, `tjCompressFromYUV`, lossless `tjTransform`                          |
| **FFmpeg swscale**    | `libswscale.so.5` (`5.3.100`)                                        | **Optional planar YUV downscaler**: invoked only when DCT `1/8` output still exceeds `1.45×` target (e.g., Tier 1 `160px` on 4000×6000 EXIF-miss images) |
| **libwebp**           | `libwebp.so.7` (`7.1.5`), `libwebpmux.so.3`, `libwebpdemux.so.2`     | Benchmarked and **rejected** for thumbnails (+64% slower than JPEG YUV→YUV on J3455)                                                                     |
| **Other system libs** | `libjpeg.so.8`, `libpng16.so.16`, `libheif.so.1`, `libavcodec.so.58` | Available via `ctypes` for future format extensions if needed                                                                                            |

### Absent or Unusable Components

| Component            | Finding                                                                                                                                                     |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `gcc` / `cc` / `ldd` | **Not installed** — shipping C/N-API addons or compiling during deployment is unsupported                                                                   |
| `cjpeg`              | **Not installed** (`djpeg` exists, `cjpeg` does not)                                                                                                        |
| Python `Pillow`      | **Not installed** — helper worker must use stdlib + `ctypes` only                                                                                           |
| `synothumb`          | **Not a standalone CLI transcoder** — binary inspection confirms it is an internal `synoindexutils` IPC daemon / `LibRaw` helper tied to Synology's indexer |

---

## 3. Representative Archive Corpus Profile

All benchmarks were measured against an isolated 24-image representative studio corpus (**122 MB total**, 8 images per size tier) on a DS918+:

| Tier       | Count  | File Size Range | Typical Dimensions        | EXIF Thumbnail Hits | DRI Markers |
| ---------- | ------ | --------------- | ------------------------- | ------------------- | ----------- |
| **Small**  | 8      | 0.51–1.04 MB    | `1064×1600` – `1200×2002` | 4 / 8               | 1 / 8       |
| **Medium** | 8      | 3.98–5.39 MB    | `3413×5120` – `4000×6000` | 4 / 8               | 4 / 8       |
| **Large**  | 8      | 8.51–12.69 MB   | `3413×5120` – `6016×4016` | 6 / 8               | 7 / 8       |
| **Total**  | **24** | **122 MB**      | —                         | **14 / 24 (58%)**   | **12 / 24** |

Key structural observations from the corpus:

- **Chroma subsampling**: `18` are `4:4:4`, `4` are `4:2:0`, `2` are `4:2:2`. Keeping the source subsampling via `tjDecompressToYUV2` → `tjCompressFromYUV` avoids an entire YUV→RGB→YUV conversion pass.
- **Progressive / MPF**: `0 / 24` progressive JPEGs, `0 / 24` Multi-Picture Format (MPF) previews.
- **Embedded EXIF thumbnails**: All `14` EXIF-bearing samples carry `107×160` (`4.0–9.9 KB`, avg `6.1 KB`) APP1 thumbnails ending within the first **11,154 bytes** (`< 12 KB`). A single `20 KB` head read (with `64 KB` fallback) captures 100% of them without reading multi-megabyte image payloads.
- **libturbojpeg DCT scaling factors**: `[(1,8), (1,4), (3,8), (1,2), (5,8), (3,4), (7,8), (1,1)]`. For `w=560` Tier 2 targets, `1/8` of `3413–4000px` lands at `427–500px` and `3/8`–`1/2` of `1200px` lands at `450–600px` — meaning **zero pixel-domain resampling** is required for virtually the entire archive.

---

## 4. Empirical Experiments & Rejected Alternatives

All compute benchmarks below were executed on the DS918+ with a warmed OS page cache across the same 24-file corpus so CPU/memory costs are directly comparable.

### 4.1 Where Time Goes During JPEG Thumbnailing (J3455)

Single-threaded `libturbojpeg` YUV→YUV (`w~560`, 24 images, wall `3415.3 ms`):

| Phase                    | Sum Across 24 Images | Share     |
| ------------------------ | -------------------- | --------- |
| File read                | `123 ms`             | 3.6%      |
| **Huffman + DCT decode** | **`3,159 ms`**       | **93.4%** |
| YUV→JPEG encode          | `81 ms`              | 2.4%      |
| Disk write               | `19 ms`              | 0.6%      |

> **Core takeaway**: On J3455, thumbnailing is **>93% decode-bound**. Speedups come from skipping decode altogether (EXIF fast path), eliminating duplicate widths (`480` + `640` → unified `560`), using DCT-domain scaling (`1/8`..`1/1`), and avoiding per-image process forks (`ffmpeg` startup overhead).

### 4.2 Concurrency, I/O Strategy, Codec & Memory Comparison (24 Images, Tier 2)

| Variant                                                        | Wall Time                | Per Image          | Avg Output    | Peak / Steady RSS      | Decision                                    |
| -------------------------------------------------------------- | ------------------------ | ------------------ | ------------- | ---------------------- | ------------------------------------------- |
| Old `ffmpeg` `w=480` (2 workers, spawn/img)                    | `4,405.4–5,402.5 ms`     | `183.6–225.1 ms`   | `26.5 KB`     | Spikes per fork        | Replaced (baseline)                         |
| Old `ffmpeg` `w=480` + `w=640` double-transcode                | `8,989.4 ms`             | `374.6 ms`         | —             | Spikes per fork        | Eliminated by canonical tiers               |
| `libturbojpeg` YUV→YUV (`1t`, `read()`)                        | `3,415.3 ms`             | `142.3 ms`         | `51.6 KB`     | —                      | Baseline single thread                      |
| `libturbojpeg` YUV→YUV (`2t`, `read()`)                        | `1,771.4 ms`             | `73.8 ms`          | `51.6 KB`     | —                      | Scales ~1.93×                               |
| `libturbojpeg` YUV→YUV (`3t`, `mmap`)                          | `1,829.0 ms`             | `76.2 ms`          | `47.3 KB`     | `113.4 MB`             | Rejected (`mmap_sem` stall)                 |
| `libturbojpeg` YUV→YUV (`4t`, `mmap ACCESS_COPY`)              | `1,375.2 ms`             | `57.3 ms`          | `47.3 KB`     | `113.4 MB`             | Rejected (higher RSS, Linux 4.4 `mmap_sem`) |
| `libturbojpeg` RGB→420 (`4t`, `mmap`)                          | `1,435.1 ms`             | `59.8 ms`          | `40.8 KB`     | `113.4 MB`             | Slower than YUV→YUV                         |
| `libturbojpeg` → `libwebp` (`4t`)                              | `2,289.8 ms`             | `95.4 ms`          | `25.2 KB`     | `147.3 MB`             | **Rejected** (+64% slower on J3455)         |
| 4-process `ProcessPoolExecutor` (`readinto`)                   | `1,386.0 ms`             | `57.7 ms`          | `44.5 KB`     | Multi-process overhead | **Rejected** (slower + higher RAM than 4t)  |
| **Single-process 4t `readinto` YUV→YUV (initial buffers)**     | `1,325.2 ms`             | `55.2 ms`          | `44.5 KB`     | `96.1 MB`              | Fast, buffer cap tuned down                 |
| **Production 4t `readinto` (`BASE_IN=2MB`, `MAX_RETAIN=6MB`)** | **`1,380.8–1,481.6 ms`** | **`57.5–61.7 ms`** | **`47.3 KB`** | **`26.5 MB`**          | **Selected** (best speed/RAM balance)       |

Notes:

- **Why single-process 4 threads beats 4 processes**: `ctypes.CDLL` releases Python's GIL around C calls (`tjDecompressToYUV2`, `tjCompressFromYUV`, `sws_scale`), achieving **2.35×–2.5×** multi-core speedup on 4-core J3455 with zero IPC serialization overhead and only one Python interpreter in RAM.
- **Why bounded `file.readinto()` beats `mmap` and `read()`**: Linux 4.4's `mmap_sem` degrades parallel `mmap` scalability and leaves mapped pages resident; naive `f.read()` peaked at `147.3 MB` RSS; capping reusable thread-local `bytearray` buffers at `BASE_IN_CAP = 2 MB` and shrinking back after transient reads `> 6 MB` cut steady-state worker RSS by **72%** (`93.4 MB` → **`26.5 MB`**).

### 4.3 Pure Node.js v26 EXIF Extraction Microbenchmarks

| Method                                                   | Corpus            | Wall Time      | Per Image      |
| -------------------------------------------------------- | ----------------- | -------------- | -------------- |
| Async `FileHandle.read` (64 KB)                          | 14 EXIF hits      | `12.12 ms`     | `0.866 ms`     |
| Async `FileHandle.read` (64 KB)                          | All 24 images     | `21.45 ms`     | `0.894 ms`     |
| **Sync `fs.readSync` (20 KB head read, 64 KB fallback)** | **14 EXIF hits**  | **`1.839 ms`** | **`0.131 ms`** |
| **Sync `fs.readSync` (20 KB head read)**                 | **All 24 images** | **`1.254 ms`** | **`0.052 ms`** |

---

## 5. Production 3-Tier Engine End-to-End Verification (DS918+)

Measured by running Folio's production thumbnail modules directly on the DS918+ against the 24-sample corpus:

| Workload                                                   | Baseline (Old `ffmpeg` 2w)                               | Folio `v0.4.0` 3-Tier Engine                                 | Speedup / Savings                                                |
| ---------------------------------------------------------- | -------------------------------------------------------- | ------------------------------------------------------------ | ---------------------------------------------------------------- |
| **Tier 1 EXIF hit (14 imgs, pure sync extract)**           | `192.3–365.7 ms/img`                                     | **`0.131 ms/img`** (`1.839 ms` / 14)                         | **`1,468× – 2,783×`**                                            |
| **Tier 1 EXIF hit via `Thumbnails.resolve` (warm LRU)**    | `192.3–365.7 ms/img`                                     | **`0.14 ms/img`** (`1.96 ms` / 14)                           | **`1,374× – 2,612×`**                                            |
| **Album first-frame `/previews` batch (24 imgs, 14 hits)** | Blocked on full `ffmpeg` decode                          | **`14.09 ms` total** (`0.59 ms/img`)                         | **`> 150×` time-to-first-frame**                                 |
| **Tier 1 All 24 (`w=160`: 14 EXIF + 10 DCT+`swscale`)**    | `4,614.6 ms` (`192.3 ms/img`)                            | **`545.8 ms`** (`22.7 ms/img`)                               | **`8.5×`**                                                       |
| **Tier 2 Unified `w=560` cold (24 imgs)**                  | `4,405.4 ms` (`480` only) / **`8,989.4 ms`** (`480+640`) | **`1,380.8–1,481.6 ms`** (`57.5–61.7 ms/img`, avg `47.3 KB`) | **`3.0×–3.2×`** single tier / **`6.5×`** vs old double-transcode |
| ↳ Tier 2 cold breakdown: Small (8) / Med (8) / Large (8)   | `57.5` / `242.1` / `349.3 ms/img`                        | **`13.0`** / **`59.6`** / **`127.2 ms/img`**                 | `4.4×` / `4.1×` / `2.7×` pure compute                            |
| **Tier 2 disk cache warm (24 imgs)**                       | —                                                        | **`5.22 ms`** (`0.22 ms/img`)                                | **`> 840×`**                                                     |
| **Tier 3 HD Preview `w=1600` (16 med+large)**              | Raw originals avg **`7.23 MB/img`**                      | **`312.3 KB/img`** (`1,980.4 ms` / 16 = `123.8 ms/img`)      | **`23.7×` transfer reduction**                                   |
| **Steady-state worker memory (4 threads)**                 | Per-fork `ffmpeg` spikes                                 | **`26.5 MB` RSS**                                            | Bounded, zero leak                                               |

---

## 6. Design Guardrails for Future Folio Changes

When designing new backend, media, or frontend features targeting Synology DS918+:

1. **Zero-fork hot paths**: Never spawn `ffmpeg` or `convert` per HTTP image request on the primary path. Keep compute in long-lived workers or in-process Node.js header parsers.
2. **Use DSM's preinstalled SIMD shared libraries via `ctypes`**: Never introduce npm native addons (`sharp`, `canvas`, etc.) or build steps assuming `gcc`/`libc` compatibility with DSM 7.
3. **Never add redundant thumbnail widths**: Snap all thumbnail requests to canonical tiers (`160`, `560`, `1600`). Every additional width multiplies cold decode work on J3455.
4. **Stay in JPEG YUV→YUV on J3455**: Do not switch thumbnails to WebP or AVIF without re-benchmarking on Apollo Lake (no AVX2 makes modern encoders disproportionately slow).
5. **Respect Linux 4.4 memory & VM limits**: Prefer bounded `file.readinto()` buffers (`2 MB` baseline, release `> 6 MB`) over `mmap` or unbounded allocations; target `< 40 MB` steady-state helper RSS.
6. **Protect the 4-core CPU from browse stampedes**: Maintain the 3-level priority queue (`HIGH` visible / `NORMAL` standard / `LOW` prewarm), wire `res.once('close')` to `AbortController` to cancel scrolled-past requests, keep frontend viewport concurrency capped (`6`), and emit `immutable` `Cache-Control` headers on `?v=<mtimeMs>` URLs.
7. **Probe video/hardware capabilities explicitly**: Never assume VAAPI, Quick Sync, `libx264`, or `aac` in user-space DSM processes; preserve cached capability probes and clean `415` JSON + original-file download fallbacks.
