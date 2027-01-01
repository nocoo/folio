import { createHmac, timingSafeEqual } from 'node:crypto';
import path from 'node:path';

export const QUALITY_PRESETS = Object.freeze([
  {
    id: 'auto',
    label: 'Auto (Original)',
    maxHeight: null,
    videoBitrateKbps: null,
    audioBitrateKbps: 192,
  },
  {
    id: '1080p',
    label: '1080p · 6 Mbps',
    maxHeight: 1080,
    videoBitrateKbps: 6000,
    audioBitrateKbps: 192,
  },
  {
    id: '720p',
    label: '720p · 3 Mbps',
    maxHeight: 720,
    videoBitrateKbps: 3000,
    audioBitrateKbps: 160,
  },
  {
    id: '480p',
    label: '480p · 1.2 Mbps',
    maxHeight: 480,
    videoBitrateKbps: 1200,
    audioBitrateKbps: 128,
  },
]);

export function resolveQualityPreset(id) {
  return QUALITY_PRESETS.find((p) => p.id === id) || QUALITY_PRESETS[0];
}

const DIRECT_CONTAINERS = new Set(['mp4', 'm4v', 'webm']);
const NATIVE_AUDIO_CODECS = new Set(['aac', 'mp3', 'opus', 'flac', 'vorbis']);
const BITMAP_SUB_CODECS = new Set([
  'hdmv_pgs_subtitle',
  'pgssub',
  'dvd_subtitle',
  'vobsub',
  'dvb_subtitle',
  'xsub',
]);
const TEXT_SUB_FORMATS = Object.freeze({
  subrip: 'srt',
  srt: 'srt',
  ass: 'ass',
  ssa: 'ssa',
  webvtt: 'vtt',
  mov_text: 'srt',
  text: 'srt',
});

function parseFps(raw) {
  if (!raw || typeof raw !== 'string') return null;
  const parts = raw.split('/');
  if (parts.length === 2) {
    const n = Number(parts[0]);
    const d = Number(parts[1]);
    if (Number.isFinite(n) && Number.isFinite(d) && d > 0) {
      return Math.round((n / d) * 1000) / 1000;
    }
  }
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? Math.round(n * 1000) / 1000 : null;
}

function parseBitDepth(stream) {
  const raw = Number(stream.bits_per_raw_sample);
  if (Number.isFinite(raw) && raw > 0) return raw;
  const pix = String(stream.pix_fmt || '').toLowerCase();
  if (/12le|12be|p12/.test(pix)) return 12;
  if (/10le|10be|p010|p10/.test(pix)) return 10;
  return 8;
}

function detectDolbyVision(stream) {
  const sideData = Array.isArray(stream.side_data_list)
    ? stream.side_data_list
    : [];
  for (const sd of sideData) {
    const type = String(sd?.side_data_type || '').toLowerCase();
    if (type.includes('dovi') || type.includes('dolby vision')) return true;
  }
  const tag = String(stream.codec_tag_string || '').toLowerCase();
  return tag === 'dvh1' || tag === 'dvhe' || tag === 'dav1';
}

function detectHdr(stream, isDolbyVision) {
  if (isDolbyVision) return true;
  const transfer = String(stream.color_transfer || '').toLowerCase();
  const primaries = String(stream.color_primaries || '').toLowerCase();
  return (
    transfer === 'smpte2084' ||
    transfer === 'arib-std-b67' ||
    primaries === 'bt2020'
  );
}

export function parseFfprobeOutput(raw) {
  const data = typeof raw === 'string' ? JSON.parse(raw) : raw || {};
  const format = data.format || {};
  const streams = Array.isArray(data.streams) ? data.streams : [];

  const durationRaw = Number(format.duration);
  const durationSec =
    Number.isFinite(durationRaw) && durationRaw > 0
      ? Math.round(durationRaw * 100) / 100
      : 0;
  const bitrateRaw = Number(format.bit_rate);
  const bitrate =
    Number.isFinite(bitrateRaw) && bitrateRaw > 0 ? Math.trunc(bitrateRaw) : 0;

  let video = null;
  const audioTracks = [];
  const subtitleTracks = [];

  for (const s of streams) {
    const type = s.codec_type;
    const disp = s.disposition || {};
    if (type === 'video' && !disp.attached_pic && !video) {
      const codec = String(s.codec_name || '').toLowerCase();
      const tag = String(s.codec_tag_string || '').replace(/\[.*?\]/g, '');
      const isDolbyVision = detectDolbyVision(s);
      const isHdr = detectHdr(s, isDolbyVision);
      const width = Number(s.width) || 0;
      const height = Number(s.height) || 0;
      video = {
        streamIndex: Number(s.index ?? 0),
        codec,
        profile: String(s.profile || ''),
        pixFmt: String(s.pix_fmt || ''),
        bitDepth: parseBitDepth(s),
        width,
        height,
        fps: parseFps(s.avg_frame_rate) || parseFps(s.r_frame_rate),
        tag: tag && tag !== '0' ? tag : '',
        colorSpace: String(s.color_space || ''),
        colorTransfer: String(s.color_transfer || ''),
        colorPrimaries: String(s.color_primaries || ''),
        isHdr,
        isDolbyVision,
      };
    } else if (type === 'audio') {
      const tags = s.tags || {};
      audioTracks.push({
        index: audioTracks.length,
        streamIndex: Number(s.index ?? 0),
        codec: String(s.codec_name || '').toLowerCase(),
        channels: Number(s.channels) || 2,
        channelLayout: String(s.channel_layout || ''),
        sampleRate: Number(s.sample_rate) || 0,
        bitrate: Number(s.bit_rate) || 0,
        lang: String(tags.language || tags.LANGUAGE || '').toLowerCase(),
        title: String(tags.title || tags.TITLE || '').trim(),
        isDefault: Boolean(disp.default),
      });
    } else if (type === 'subtitle') {
      const tags = s.tags || {};
      const codec = String(s.codec_name || '').toLowerCase();
      const isBitmap = BITMAP_SUB_CODECS.has(codec);
      const fmt = TEXT_SUB_FORMATS[codec] || (isBitmap ? 'bitmap' : codec);
      subtitleTracks.push({
        index: subtitleTracks.length,
        streamIndex: Number(s.index ?? 0),
        codec,
        format: fmt,
        lang: String(tags.language || tags.LANGUAGE || '').toLowerCase(),
        title: String(tags.title || tags.TITLE || '').trim(),
        isDefault: Boolean(disp.default),
        isForced: Boolean(disp.forced),
        isBitmap,
        webReady: !isBitmap && Boolean(TEXT_SUB_FORMATS[codec]),
      });
    }
  }

  return {
    durationSec,
    bitrate,
    formatName: String(format.format_name || ''),
    video,
    audioTracks,
    subtitleTracks,
  };
}

export function isAudioCodecNative(codec, clientCaps = {}) {
  const c = String(codec || '').toLowerCase();
  if (!c) return false;
  if (NATIVE_AUDIO_CODECS.has(c)) {
    if (c === 'opus' && clientCaps.opus === false) return false;
    return true;
  }
  if (c === 'ac3' && clientCaps.ac3) return true;
  if (c === 'eac3' && clientCaps.eac3) return true;
  return false;
}

export function isVideoCodecSupported(video, clientCaps = {}) {
  if (!video || !video.codec) return false;
  const c = video.codec.toLowerCase();
  if (c === 'h264' || c === 'avc') {
    // 10-bit H.264 (Hi10P anime) is not decoded by most browser hardware decoders.
    return (video.bitDepth || 8) <= 8;
  }
  if (c === 'hevc' || c === 'h265') {
    if (!clientCaps.hevc) return false;
    if ((video.bitDepth || 8) > 8 && clientCaps.hevc10 === false) return false;
    return true;
  }
  if (c === 'vp9') return clientCaps.vp9 !== false;
  if (c === 'av1') return Boolean(clientCaps.av1);
  return false;
}

export function selectBestAudioTrack(
  audioTracks = [],
  clientCaps = {},
  preferredIndex = null,
) {
  if (!audioTracks.length) return null;
  if (
    preferredIndex !== null &&
    preferredIndex !== undefined &&
    Number.isInteger(Number(preferredIndex))
  ) {
    const picked = audioTracks.find((t) => t.index === Number(preferredIndex));
    if (picked) return picked;
  }

  // Prefer default track if natively playable; otherwise look for a compatible fallback track
  // (e.g. AC-3 5.1 companion track on Safari, or AAC stereo track) before choosing default.
  const defaultTrack = audioTracks.find((t) => t.isDefault) || audioTracks[0];
  if (isAudioCodecNative(defaultTrack.codec, clientCaps)) {
    return defaultTrack;
  }
  const sameLangNative = audioTracks.find(
    (t) =>
      isAudioCodecNative(t.codec, clientCaps) &&
      (!defaultTrack.lang || !t.lang || t.lang === defaultTrack.lang),
  );
  if (sameLangNative) return sameLangNative;
  const anyNative = audioTracks.find((t) =>
    isAudioCodecNative(t.codec, clientCaps),
  );
  if (anyNative) return anyNative;
  return defaultTrack;
}

export function inferResolutionLabel(height, fallback = null) {
  const h = Number(height) || 0;
  if (h >= 2000) return '4K';
  if (h >= 1300) return '2K';
  if (h >= 900) return '1080p';
  if (h >= 600) return '720p';
  if (h > 0) return 'SD';
  return fallback;
}

export function decidePlaybackPlan({
  item,
  probe = null,
  clientCaps = {},
  capabilities = {},
  quality = 'auto',
  audioIndex = null,
}) {
  const preset = resolveQualityPreset(quality);
  const ext = (
    item?.container || path.extname(item?.filename || '').replace(/^\./, '')
  ).toLowerCase();
  const reasons = [];

  const video = probe?.video || null;
  const audioTracks = probe?.audioTracks || [];
  const selectedAudio = selectBestAudioTrack(
    audioTracks,
    clientCaps,
    audioIndex,
  );
  const hasExplicitAudioSwitch =
    audioIndex !== null &&
    audioIndex !== undefined &&
    selectedAudio &&
    selectedAudio.index !== 0;

  const canRemux = capabilities.remux !== false;
  const canAudioTranscode = Boolean(
    capabilities.audioTranscode || capabilities.videoTranscode,
  );
  const canVideoTranscode = Boolean(capabilities.videoTranscode);

  // Fallback when ffprobe is unavailable: rely on container heuristic.
  if (!video) {
    if (DIRECT_CONTAINERS.has(ext) && preset.id === 'auto') {
      return {
        mode: 'direct',
        protocol: 'progressive',
        videoAction: 'copy',
        audioAction: 'copy',
        audioTrackIndex: null,
        videoTag: null,
        stripDolbyVision: false,
        quality: preset.id,
        maxHeight: null,
        targetBitrateKbps: null,
        nasCpuHint: '~0% CPU',
        reasons: ['Direct container playback'],
      };
    }
    if (canVideoTranscode) {
      return {
        mode: 'transcode',
        protocol: 'hls',
        videoAction: 'transcode',
        audioAction: 'transcode',
        audioTrackIndex: null,
        videoTag: null,
        stripDolbyVision: false,
        quality: preset.id,
        maxHeight: preset.maxHeight || 1080,
        targetBitrateKbps: preset.videoBitrateKbps || 6000,
        nasCpuHint: 'CPU transcode',
        reasons: ['Fallback compatibility transcode (media probe unavailable)'],
      };
    }
    return {
      mode: 'external_only',
      protocol: 'external',
      videoAction: 'none',
      audioAction: 'none',
      audioTrackIndex: null,
      videoTag: null,
      stripDolbyVision: false,
      quality: preset.id,
      maxHeight: null,
      targetBitrateKbps: null,
      nasCpuHint: '0% CPU',
      reasons: ['Container requires FFmpeg remux/transcode or external player'],
    };
  }

  const videoCodecOk = isVideoCodecSupported(video, clientCaps);
  const isHevc = video.codec === 'hevc' || video.codec === 'h265';
  const needsHvc1Retag = isHevc && video.tag.toLowerCase() !== 'hvc1';
  const stripDolbyVision =
    isHevc &&
    video.isDolbyVision &&
    !clientCaps.dolbyVision &&
    Boolean(capabilities.hevcMetadataBsf);
  const audioNative = !selectedAudio
    ? true
    : isAudioCodecNative(selectedAudio.codec, clientCaps);
  const containerDirect = DIRECT_CONTAINERS.has(ext);
  const downscaleRequested =
    preset.maxHeight !== null &&
    (video.height > preset.maxHeight ||
      (probe?.bitrate &&
        probe.bitrate > preset.videoBitrateKbps * 1000 * 1.15));

  // Tier 1: Direct Play (0% NAS CPU, Range 206, original file)
  if (
    !downscaleRequested &&
    containerDirect &&
    videoCodecOk &&
    !needsHvc1Retag &&
    !stripDolbyVision &&
    audioNative &&
    !hasExplicitAudioSwitch
  ) {
    reasons.push('Container, video, and audio are natively supported');
    return {
      mode: 'direct',
      protocol: 'progressive',
      videoAction: 'copy',
      audioAction: 'copy',
      audioTrackIndex: selectedAudio?.index ?? null,
      videoTag: null,
      stripDolbyVision: false,
      quality: 'auto',
      maxHeight: null,
      targetBitrateKbps: probe?.bitrate
        ? Math.round(probe.bitrate / 1000)
        : null,
      nasCpuHint: '~0% CPU',
      reasons,
    };
  }

  // Tier 2: Zero-Transcode HLS-fMP4 Remux (< 0.5% NAS CPU)
  if (!downscaleRequested && videoCodecOk && audioNative && canRemux) {
    if (!containerDirect) reasons.push(`Remux ${ext.toUpperCase()} to fMP4`);
    if (needsHvc1Retag) reasons.push('Re-tag HEVC hev1 → hvc1 for Safari/MSE');
    if (stripDolbyVision) reasons.push('Strip DoVi RPU to HDR10 base layer');
    if (hasExplicitAudioSwitch)
      reasons.push(`Selected audio track #${selectedAudio.index + 1}`);
    return {
      mode: 'remux',
      protocol: 'hls',
      videoAction: 'copy',
      audioAction: 'copy',
      audioTrackIndex: selectedAudio?.index ?? null,
      videoTag: isHevc ? 'hvc1' : null,
      stripDolbyVision,
      quality: 'auto',
      maxHeight: null,
      targetBitrateKbps: probe?.bitrate
        ? Math.round(probe.bitrate / 1000)
        : null,
      nasCpuHint: '< 0.5% CPU',
      reasons,
    };
  }

  // Tier 3: Video Copy + Audio-Only Transcode (< 1.5% NAS CPU, saves audio bandwidth on TrueHD/DTS)
  if (!downscaleRequested && videoCodecOk && canRemux && canAudioTranscode) {
    if (!containerDirect) reasons.push(`Remux ${ext.toUpperCase()} to fMP4`);
    if (needsHvc1Retag) reasons.push('Re-tag HEVC hev1 → hvc1');
    if (stripDolbyVision) reasons.push('Strip DoVi RPU to HDR10 base layer');
    if (selectedAudio) {
      reasons.push(
        `Transcode ${selectedAudio.codec.toUpperCase()} audio → AAC 192k`,
      );
    }
    return {
      mode: 'audio_transcode',
      protocol: 'hls',
      videoAction: 'copy',
      audioAction: 'transcode',
      audioTrackIndex: selectedAudio?.index ?? null,
      videoTag: isHevc ? 'hvc1' : null,
      stripDolbyVision,
      quality: 'auto',
      maxHeight: null,
      targetBitrateKbps: probe?.bitrate
        ? Math.round(probe.bitrate / 1000)
        : null,
      nasCpuHint: '< 1.5% CPU',
      reasons,
    };
  }

  // Tier 4: Full Compatibility / Bandwidth-Saver Transcode (H.264 + AAC HLS-fMP4)
  if (canVideoTranscode) {
    if (downscaleRequested) {
      reasons.push(`Bandwidth cap: ${preset.label}`);
    } else if (!videoCodecOk) {
      reasons.push(
        `Client cannot hardware-decode ${video.codec.toUpperCase()}${video.bitDepth > 8 ? ` ${video.bitDepth}-bit` : ''}`,
      );
    }
    const maxHeight = preset.maxHeight || Math.min(1080, video.height || 1080);
    const targetBitrateKbps = preset.videoBitrateKbps || 6000;
    return {
      mode: 'transcode',
      protocol: 'hls',
      videoAction: 'transcode',
      audioAction: 'transcode',
      audioTrackIndex: selectedAudio?.index ?? null,
      videoTag: null,
      stripDolbyVision: false,
      quality: preset.id,
      maxHeight,
      targetBitrateKbps,
      nasCpuHint: 'CPU transcode',
      reasons,
    };
  }

  // Final fallback when server FFmpeg lacks needed encoders
  reasons.push(
    'Server FFmpeg lacks required audio/video encoders; use IINA, Infuse, or VLC',
  );
  return {
    mode: 'external_only',
    protocol: 'external',
    videoAction: 'none',
    audioAction: 'none',
    audioTrackIndex: selectedAudio?.index ?? null,
    videoTag: null,
    stripDolbyVision: false,
    quality: preset.id,
    maxHeight: null,
    targetBitrateKbps: null,
    nasCpuHint: '0% CPU',
    reasons,
  };
}

export function normalizeHlsPlaylist(manifestText) {
  if (!manifestText || typeof manifestText !== 'string') return '';
  if (manifestText.includes('#EXT-X-START:')) return manifestText;
  const lines = manifestText.split(/\r?\n/);
  const versionIdx = lines.findIndex((l) => l.startsWith('#EXT-X-VERSION:'));
  const startTag = '#EXT-X-START:TIME-OFFSET=0.0,PRECISE=YES';
  if (versionIdx !== -1) {
    lines.splice(versionIdx + 1, 0, startTag);
    return lines.join('\n');
  }
  const headerIdx = lines.findIndex((l) => l.startsWith('#EXTM3U'));
  if (headerIdx !== -1) {
    lines.splice(headerIdx + 1, 0, startTag);
    return lines.join('\n');
  }
  return `${startTag}\n${manifestText}`;
}

export function buildFfmpegHlsArgs({
  file,
  plan,
  outDir,
  startSec = 0,
  segmentDuration = 6,
}) {
  const safeStart = Math.max(0, Number(startSec) || 0);
  const args = [
    '-nostdin',
    '-hide_banner',
    '-loglevel',
    'error',
    '-fflags',
    '+genpts+discardcorrupt',
  ];

  if (safeStart > 0) {
    args.push('-ss', safeStart.toFixed(3));
  }

  args.push('-i', file, '-map', '0:v:0');
  if (plan.audioTrackIndex !== null && plan.audioTrackIndex !== undefined) {
    args.push('-map', `0:a:${plan.audioTrackIndex}?`);
  } else {
    args.push('-map', '0:a:0?');
  }
  args.push(
    '-sn',
    '-dn',
    '-avoid_negative_ts',
    'make_zero',
    '-max_muxing_queue_size',
    '2048',
    '-muxdelay',
    '0',
    '-muxpreload',
    '0',
  );

  if (plan.videoAction === 'copy') {
    args.push('-c:v', 'copy');
    if (plan.videoTag) {
      args.push('-tag:v', plan.videoTag);
    }
    if (plan.stripDolbyVision) {
      args.push('-bsf:v', 'hevc_metadata=remove_dovi=1');
    }
  } else {
    const capH = plan.maxHeight || 1080;
    const rate = plan.targetBitrateKbps || 6000;
    args.push(
      '-vf',
      `scale=-2:'min(${capH},ih)':flags=fast_bilinear`,
      '-c:v',
      'libx264',
      '-preset',
      'veryfast',
      '-crf',
      '22',
      '-maxrate',
      `${rate}k`,
      '-bufsize',
      `${rate * 2}k`,
      '-pix_fmt',
      'yuv420p',
      '-force_key_frames',
      `expr:gte(t,n_forced*${segmentDuration})`,
      '-sc_threshold',
      '0',
      '-threads',
      '2',
    );
  }

  if (plan.audioAction === 'copy') {
    args.push('-c:a', 'copy');
  } else {
    const audioRate = plan.mode === 'transcode' ? 160 : 192;
    args.push(
      '-c:a',
      'aac',
      '-ac',
      '2',
      '-ar',
      '48000',
      '-b:a',
      `${audioRate}k`,
      '-af',
      'aresample=async=1:min_hard_comp=0.100000:first_pts=0',
    );
  }

  args.push(
    '-f',
    'hls',
    '-hls_time',
    String(segmentDuration),
    '-hls_list_size',
    '0',
    '-hls_playlist_type',
    'event',
    '-hls_segment_type',
    'fmp4',
    '-hls_fmp4_init_filename',
    'init.mp4',
    '-hls_flags',
    'independent_segments+temp_file',
    '-hls_segment_filename',
    path.join(outDir, 'seg-%05d.m4s'),
    path.join(outDir, 'index.m3u8'),
  );

  return args;
}

export function signPlaybackToken(
  itemId,
  secret,
  ttlSec = 4 * 3600,
  nowMs = Date.now(),
) {
  const exp = Math.floor(nowMs / 1000) + Math.max(60, Math.trunc(ttlSec));
  const payload = `${itemId}.${exp}`;
  const sig = createHmac('sha256', String(secret))
    .update(payload)
    .digest('base64url');
  return `${payload}.${sig}`;
}

export function verifyPlaybackToken(token, itemId, secret, nowMs = Date.now()) {
  if (!token || typeof token !== 'string' || !secret) return false;
  const parts = token.split('.');
  if (parts.length !== 3) return false;
  const [tokItem, expRaw, sig] = parts;
  if (tokItem !== itemId) return false;
  const exp = Number(expRaw);
  if (!Number.isFinite(exp) || exp < Math.floor(nowMs / 1000)) return false;
  const expected = createHmac('sha256', String(secret))
    .update(`${tokItem}.${expRaw}`)
    .digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function buildExternalPlayerUrls(streamUrl) {
  const enc = encodeURIComponent(streamUrl);
  return {
    iina: `iina://weblink?url=${enc}`,
    infuse: `infuse://x-callback-url/play?url=${enc}`,
    vlc: `vlc://${streamUrl}`,
  };
}
