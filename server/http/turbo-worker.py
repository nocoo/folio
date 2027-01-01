#!/usr/bin/env python3
"""Persistent single-process multi-thread libturbojpeg thumbnail daemon.

Protocol (NDJSON over stdin/stdout):
  Startup:  {"ready": true, "workers": N, "swscale": bool, "lib": "..."}
  Request:  {"id": 1, "src": "/abs/in.jpg", "dst": "/abs/out.jpg", "w": 560, "q": 75}
  Response: {"id": 1, "ok": true, "w": 500, "h": 750, "bytes": 45120}
            {"id": 1, "ok": false, "error": "..."}
"""

import ctypes
import json
import os
import struct
import sys
import threading
from concurrent.futures import ThreadPoolExecutor

TJFLAG_FASTUPSAMPLE = 256
TJFLAG_FASTDCT = 2048
TJXOPT_TRIM = 4
TJSAMP_420 = 2

# EXIF Orientation (1..8) -> libturbojpeg TJXOP transform op
ORIENT_TO_TJXOP = {
    2: 1,  # TJXOP_HFLIP
    3: 4,  # TJXOP_ROT180
    4: 2,  # TJXOP_VFLIP
    5: 3,  # TJXOP_TRANSPOSE
    6: 5,  # TJXOP_ROT90
    7: 6,  # TJXOP_TRANSVERSE
    8: 7,  # TJXOP_ROT270
}

# libturbojpeg subsampling -> FFmpeg AVPixelFormat (for optional libswscale planar YUV downscale)
SAMP_TO_AV = {
    0: 5,  # TJSAMP_444 -> AV_PIX_FMT_YUV444P
    1: 4,  # TJSAMP_422 -> AV_PIX_FMT_YUV422P
    2: 0,  # TJSAMP_420 -> AV_PIX_FMT_YUV420P
    3: 8,  # TJSAMP_GRAY -> AV_PIX_FMT_GRAY8
}
AV_PIX_FMT_YUV420P = 0
SWS_FAST_BILINEAR = 1


class TJScalingFactor(ctypes.Structure):
    _fields_ = [("num", ctypes.c_int), ("denom", ctypes.c_int)]


class TJRegion(ctypes.Structure):
    _fields_ = [
        ("x", ctypes.c_int),
        ("y", ctypes.c_int),
        ("w", ctypes.c_int),
        ("h", ctypes.c_int),
    ]


class TJTransform(ctypes.Structure):
    _fields_ = [
        ("r", TJRegion),
        ("op", ctypes.c_int),
        ("options", ctypes.c_int),
        ("data", ctypes.c_void_p),
        ("customFilter", ctypes.c_void_p),
    ]


def load_turbojpeg():
    candidates = []
    env_lib = os.environ.get("TURBOJPEG_LIB")
    if env_lib:
        candidates.append(env_lib)
    candidates.extend([
        "/usr/lib/libturbojpeg.so.0",
        "/usr/lib/x86_64-linux-gnu/libturbojpeg.so.0",
        "/usr/lib/aarch64-linux-gnu/libturbojpeg.so.0",
        "/usr/local/lib/libturbojpeg.so.0",
        "/opt/homebrew/lib/libturbojpeg.dylib",
        "/usr/local/opt/jpeg-turbo/lib/libturbojpeg.dylib",
    ])
    for lib_path in candidates:
        if not lib_path or not os.path.exists(lib_path):
            continue
        try:
            lib = ctypes.CDLL(lib_path)
            return lib, lib_path
        except OSError:
            continue
    return None, None


def load_swscale():
    candidates = [
        "/usr/lib/libswscale.so.5",
        "/usr/lib/libswscale.so.6",
        "/usr/lib/libswscale.so.7",
        "/usr/lib/x86_64-linux-gnu/libswscale.so.5",
        "/usr/lib/x86_64-linux-gnu/libswscale.so.6",
        "/usr/lib/x86_64-linux-gnu/libswscale.so.7",
    ]
    for lib_path in candidates:
        if not os.path.exists(lib_path):
            continue
        try:
            lib = ctypes.CDLL(lib_path)
            lib.sws_getContext.argtypes = [
                ctypes.c_int, ctypes.c_int, ctypes.c_int,
                ctypes.c_int, ctypes.c_int, ctypes.c_int,
                ctypes.c_int, ctypes.c_void_p, ctypes.c_void_p, ctypes.c_void_p,
            ]
            lib.sws_getContext.restype = ctypes.c_void_p
            lib.sws_scale.argtypes = [
                ctypes.c_void_p,
                ctypes.POINTER(ctypes.c_void_p), ctypes.POINTER(ctypes.c_int),
                ctypes.c_int, ctypes.c_int,
                ctypes.POINTER(ctypes.c_void_p), ctypes.POINTER(ctypes.c_int),
            ]
            lib.sws_scale.restype = ctypes.c_int
            lib.sws_freeContext.argtypes = [ctypes.c_void_p]
            return lib
        except (OSError, AttributeError):
            continue
    return None


def parse_exif_orientation(buf, length):
    limit = min(length, 65536)
    if limit < 4 or buf[0] != 0xFF or buf[1] != 0xD8:
        return 1
    off = 2
    while off + 4 < limit:
        if buf[off] != 0xFF:
            off += 1
            continue
        while off < limit and buf[off] == 0xFF:
            off += 1
        if off >= limit:
            break
        marker = buf[off]
        off += 1
        if marker == 0xDA or marker == 0xD9:
            break
        if marker == 0x01 or (0xD0 <= marker <= 0xD7):
            continue
        if off + 2 > limit:
            break
        size = (buf[off] << 8) | buf[off + 1]
        if size < 2 or off + size > limit:
            break
        if marker == 0xE1 and size >= 16 and bytes(buf[off + 2:off + 8]) == b"Exif\x00\x00":
            tiff = off + 8
            tiff_end = off + size
            b0, b1 = buf[tiff], buf[tiff + 1]
            if b0 == 0x49 and b1 == 0x49:
                endian = "<"
            elif b0 == 0x4D and b1 == 0x4D:
                endian = ">"
            else:
                return 1
            ifd0 = tiff + struct.unpack_from(endian + "I", buf, tiff + 4)[0]
            if ifd0 < tiff or ifd0 + 2 > tiff_end:
                return 1
            count = struct.unpack_from(endian + "H", buf, ifd0)[0]
            for i in range(count):
                e = ifd0 + 2 + i * 12
                if e + 12 > tiff_end:
                    break
                tag = struct.unpack_from(endian + "H", buf, e)[0]
                if tag == 0x0112:
                    val = struct.unpack_from(endian + "H", buf, e + 8)[0]
                    return val if 1 <= val <= 8 else 1
            return 1
        off += size
    return 1


def pad_up(val, align):
    return (val + align - 1) & ~(align - 1)


def yuv_plane_layout(w, h, sub, pad=4):
    # Matches libjpeg-turbo tjPlaneWidth / tjPlaneHeight / tjBufSizeYUV2 layout.
    y_stride = pad_up(w, pad)
    y_h = h
    if sub == 3:  # GRAY
        return [(0, y_stride, y_h)]
    if sub == 0:  # 444
        cw, ch = w, h
    elif sub == 1:  # 422
        cw, ch = (w + 1) // 2, h
    elif sub == 2:  # 420
        cw, ch = (w + 1) // 2, (h + 1) // 2
    else:
        return None
    c_stride = pad_up(cw, pad)
    y_size = y_stride * y_h
    c_size = c_stride * ch
    return [
        (0, y_stride, y_h),
        (y_size, c_stride, ch),
        (y_size + c_size, c_stride, ch),
    ]


def main():
    tj, lib_path = load_turbojpeg()
    if tj is None:
        sys.stderr.write("libturbojpeg not found\n")
        sys.exit(2)

    tj.tjInitDecompress.restype = ctypes.c_void_p
    tj.tjInitCompress.restype = ctypes.c_void_p
    tj.tjInitTransform.restype = ctypes.c_void_p
    tj.tjDestroy.argtypes = [ctypes.c_void_p]
    tj.tjFree.argtypes = [ctypes.c_void_p]
    tj.tjGetScalingFactors.argtypes = [ctypes.POINTER(ctypes.c_int)]
    tj.tjGetScalingFactors.restype = ctypes.POINTER(TJScalingFactor)
    tj.tjDecompressHeader3.argtypes = [
        ctypes.c_void_p, ctypes.c_void_p, ctypes.c_ulong,
        ctypes.POINTER(ctypes.c_int), ctypes.POINTER(ctypes.c_int),
        ctypes.POINTER(ctypes.c_int), ctypes.POINTER(ctypes.c_int),
    ]
    tj.tjBufSizeYUV2.argtypes = [ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_int]
    tj.tjBufSizeYUV2.restype = ctypes.c_ulong
    tj.tjDecompressToYUV2.argtypes = [
        ctypes.c_void_p, ctypes.c_void_p, ctypes.c_ulong,
        ctypes.c_void_p, ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_int,
    ]
    tj.tjCompressFromYUV.argtypes = [
        ctypes.c_void_p, ctypes.c_void_p, ctypes.c_int, ctypes.c_int, ctypes.c_int,
        ctypes.c_int, ctypes.POINTER(ctypes.c_void_p), ctypes.POINTER(ctypes.c_ulong),
        ctypes.c_int, ctypes.c_int,
    ]
    tj.tjTransform.argtypes = [
        ctypes.c_void_p, ctypes.c_void_p, ctypes.c_ulong, ctypes.c_int,
        ctypes.POINTER(ctypes.c_void_p), ctypes.POINTER(ctypes.c_ulong),
        ctypes.POINTER(TJTransform), ctypes.c_int,
    ]

    nf = ctypes.c_int(0)
    sf_ptr = tj.tjGetScalingFactors(ctypes.byref(nf))
    scales = sorted(
        [(sf_ptr[i].num, sf_ptr[i].denom) for i in range(nf.value) if sf_ptr[i].num <= sf_ptr[i].denom],
        key=lambda x: x[0] / x[1],
    )

    sws = load_swscale()
    workers = max(1, min(4, int(os.environ.get("FOLIO_THUMB_WORKERS") or (os.cpu_count() or 2))))

    def choose_dct_size(w, h, target_max):
        best = scales[0]
        threshold = int(target_max * 0.85)
        for num, denom in scales:
            sw = (w * num + denom - 1) // denom
            sh = (h * num + denom - 1) // denom
            if max(sw, sh) >= threshold:
                best = (num, denom)
                break
        else:
            best = (1, 1)
        num, denom = best
        return (w * num + denom - 1) // denom, (h * num + denom - 1) // denom

    tls = threading.local()
    BASE_IN_CAP = 2 * 1024 * 1024
    MAX_RETAIN_IN = 6 * 1024 * 1024
    BASE_YUV_CAP = 1 * 1024 * 1024
    MAX_RETAIN_YUV = 2 * 1024 * 1024

    def get_tls():
        if not hasattr(tls, "dec"):
            tls.dec = tj.tjInitDecompress()
            tls.enc = tj.tjInitCompress()
            tls.xform = tj.tjInitTransform()
            tls.in_buf = bytearray(BASE_IN_CAP)
            tls.yuv = ctypes.create_string_buffer(BASE_YUV_CAP)
            tls.yuv_cap = BASE_YUV_CAP
            tls.dst_yuv = ctypes.create_string_buffer(512 * 1024)
            tls.dst_yuv_cap = 512 * 1024
        return tls

    def downscale_yuv(st, src_buf, sw, sh, sub, target_max):
        if sws is None or sub not in SAMP_TO_AV:
            return None
        layout = yuv_plane_layout(sw, sh, sub, 4)
        if layout is None:
            return None
        scale = target_max / float(max(sw, sh))
        dw = max(16, int(round(sw * scale)) & ~1)
        dh = max(16, int(round(sh * scale)) & ~1)
        dst_sub = 3 if sub == 3 else TJSAMP_420
        dst_fmt = SAMP_TO_AV[dst_sub]
        dst_layout = yuv_plane_layout(dw, dh, dst_sub, 4)
        dst_sz = tj.tjBufSizeYUV2(dw, 4, dh, dst_sub)
        if dst_sz > st.dst_yuv_cap:
            st.dst_yuv = ctypes.create_string_buffer(dst_sz)
            st.dst_yuv_cap = dst_sz

        src_base = ctypes.addressof(src_buf)
        dst_base = ctypes.addressof(st.dst_yuv)
        src_ptrs = (ctypes.c_void_p * 4)()
        src_strides = (ctypes.c_int * 4)()
        for idx, (off, stride, _) in enumerate(layout):
            src_ptrs[idx] = src_base + off
            src_strides[idx] = stride

        dst_ptrs = (ctypes.c_void_p * 4)()
        dst_strides = (ctypes.c_int * 4)()
        for idx, (off, stride, _) in enumerate(dst_layout):
            dst_ptrs[idx] = dst_base + off
            dst_strides[idx] = stride

        ctx = sws.sws_getContext(
            sw, sh, SAMP_TO_AV[sub],
            dw, dh, dst_fmt,
            SWS_FAST_BILINEAR, None, None, None,
        )
        if not ctx:
            return None
        try:
            sws.sws_scale(ctx, src_ptrs, src_strides, 0, sh, dst_ptrs, dst_strides)
        finally:
            sws.sws_freeContext(ctx)
        return st.dst_yuv, dw, dh, dst_sub

    def process_job(job):
        req_id = job["id"]
        src_path = job["src"]
        dst_path = job["dst"]
        target_max = int(job.get("w") or 560)
        quality = int(job.get("q") or (82 if target_max >= 1200 else 75))
        st = get_tls()
        tmp_path = "%s.%d.%s.tmp" % (dst_path, os.getpid(), req_id)
        try:
            sz = os.path.getsize(src_path)
            if sz <= 0:
                raise RuntimeError("Empty source file")
            if sz > len(st.in_buf):
                st.in_buf = bytearray(sz)
            with open(src_path, "rb", buffering=0) as f:
                n = f.readinto(memoryview(st.in_buf)[:sz])
            if not n:
                raise RuntimeError("Failed to read source")

            orientation = parse_exif_orientation(st.in_buf, n)
            c_in = (ctypes.c_char * n).from_buffer(st.in_buf)
            w = ctypes.c_int()
            h = ctypes.c_int()
            sub = ctypes.c_int()
            cs = ctypes.c_int()
            if tj.tjDecompressHeader3(
                st.dec, c_in, n,
                ctypes.byref(w), ctypes.byref(h), ctypes.byref(sub), ctypes.byref(cs),
            ) != 0:
                raise RuntimeError("Invalid JPEG header")

            sw, sh = choose_dct_size(w.value, h.value, target_max)
            sval = sub.value
            yuv_sz = tj.tjBufSizeYUV2(sw, 4, sh, sval)
            if yuv_sz > st.yuv_cap:
                st.yuv = ctypes.create_string_buffer(yuv_sz)
                st.yuv_cap = yuv_sz

            if tj.tjDecompressToYUV2(
                st.dec, c_in, n, st.yuv, sw, 4, sh,
                TJFLAG_FASTDCT | TJFLAG_FASTUPSAMPLE,
            ) != 0:
                raise RuntimeError("JPEG decompress failed")

            enc_buf, ew, eh, esub = st.yuv, sw, sh, sval
            if max(sw, sh) > int(target_max * 1.45):
                scaled = downscale_yuv(st, st.yuv, sw, sh, sval, target_max)
                if scaled is not None:
                    enc_buf, ew, eh, esub = scaled

            out_ptr = ctypes.c_void_p()
            out_sz = ctypes.c_ulong(0)
            if tj.tjCompressFromYUV(
                st.enc, enc_buf, ew, 4, eh, esub,
                ctypes.byref(out_ptr), ctypes.byref(out_sz),
                quality, TJFLAG_FASTDCT,
            ) != 0:
                raise RuntimeError("JPEG compress failed")

            try:
                xop = ORIENT_TO_TJXOP.get(orientation)
                if xop is not None:
                    xform = TJTransform()
                    xform.op = xop
                    xform.options = TJXOPT_TRIM
                    rot_ptr = ctypes.c_void_p()
                    rot_sz = ctypes.c_ulong(0)
                    rc = tj.tjTransform(
                        st.xform, out_ptr, out_sz, 1,
                        ctypes.byref(rot_ptr), ctypes.byref(rot_sz),
                        ctypes.byref(xform), 0,
                    )
                    if rc == 0 and rot_sz.value > 0:
                        try:
                            out_bytes = ctypes.string_at(rot_ptr.value, rot_sz.value)
                            if orientation in (5, 6, 7, 8):
                                ew, eh = eh, ew
                        finally:
                            tj.tjFree(rot_ptr)
                    else:
                        out_bytes = ctypes.string_at(out_ptr.value, out_sz.value)
                else:
                    out_bytes = ctypes.string_at(out_ptr.value, out_sz.value)
            finally:
                tj.tjFree(out_ptr)

            os.makedirs(os.path.dirname(dst_path), exist_ok=True)
            with open(tmp_path, "wb") as f:
                f.write(out_bytes)
            os.replace(tmp_path, dst_path)

            if len(st.in_buf) > MAX_RETAIN_IN:
                st.in_buf = bytearray(BASE_IN_CAP)
            if st.yuv_cap > MAX_RETAIN_YUV:
                st.yuv = ctypes.create_string_buffer(BASE_YUV_CAP)
                st.yuv_cap = BASE_YUV_CAP

            return {"id": req_id, "ok": True, "w": ew, "h": eh, "bytes": len(out_bytes)}
        except Exception as err:
            try:
                if os.path.exists(tmp_path):
                    os.unlink(tmp_path)
            except OSError:
                pass
            return {"id": req_id, "ok": False, "error": str(err)}

    write_lock = threading.Lock()

    def send(payload):
        line = json.dumps(payload, separators=(",", ":")) + "\n"
        with write_lock:
            sys.stdout.write(line)
            sys.stdout.flush()

    send({
        "ready": True,
        "workers": workers,
        "swscale": sws is not None,
        "lib": lib_path,
    })

    with ThreadPoolExecutor(max_workers=workers) as executor:
        for raw_line in sys.stdin:
            raw_line = raw_line.strip()
            if not raw_line:
                continue
            try:
                job = json.loads(raw_line)
            except Exception:
                continue

            req_id = job.get("id")

            def _done(fut, _id=req_id):
                try:
                    send(fut.result())
                except Exception as exc:
                    send({"id": _id, "ok": False, "error": str(exc)})

            executor.submit(process_job, job).add_done_callback(_done)


if __name__ == "__main__":
    main()
