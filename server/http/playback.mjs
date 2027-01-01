import fs from 'node:fs/promises';
import { existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { buildFfmpegHlsArgs, parseFfprobeOutput } from '../domain/playback.mjs';
import { subtitleToWebVtt } from '../domain/subtitles.mjs';

function runProcess(command, args, { timeoutMs = 10000 } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        try {
          child.kill('SIGKILL');
        } catch {
          // Ignore kill error.
        }
        reject(new Error(`${command} timed out after ${timeoutMs}ms`));
      }
    }, timeoutMs);
    timer.unref?.();

    child.stdout.on('data', (d) => {
      if (stdout.length < 2 * 1024 * 1024) stdout += d.toString('utf8');
    });
    child.stderr.on('data', (d) => {
      stderr = (stderr + d.toString('utf8')).slice(-64000);
    });
    child.on('error', (err) => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        reject(err);
      }
    });
    child.on('close', (code) => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        if (code === 0) resolve({ stdout, stderr });
        else reject(new Error(stderr || `${command} exited ${code}`));
      }
    });
  });
}

export function resolveMediaBinaries(options = {}) {
  const pick = (explicit, envKey, name) => {
    if (explicit) return explicit;
    if (process.env[envKey]) return process.env[envKey];
    const candidates = [
      path.join(os.homedir(), '.local', 'bin', name),
      `/var/packages/ffmpeg7/target/bin/${name}`,
      `/opt/homebrew/bin/${name}`,
      `/usr/local/bin/${name}`,
      `/usr/bin/${name}`,
    ];
    for (const candidate of candidates) {
      if (existsSync(candidate)) return candidate;
    }
    return `/usr/bin/${name}`;
  };

  const ffmpegBin = pick(options.ffmpegBin, 'FFMPEG_BIN', 'ffmpeg');
  let ffprobeBin = options.ffprobeBin || process.env.FFPROBE_BIN || '';
  if (!ffprobeBin) {
    // Prefer sibling ffprobe next to resolved ffmpeg first
    const sibling = path.join(path.dirname(ffmpegBin), 'ffprobe');
    if (existsSync(sibling)) {
      ffprobeBin = sibling;
    } else {
      ffprobeBin = pick(null, 'FFPROBE_BIN', 'ffprobe');
    }
  }
  return { ffmpegBin, ffprobeBin };
}

const capabilityCache = new Map();

export function probePlaybackCapabilities(ffmpegBin, ffprobeBin) {
  const key = `${ffmpegBin}::${ffprobeBin}`;
  if (!capabilityCache.has(key)) {
    const task = (async () => {
      let encoders = '';
      let bsfs = '';
      let muxers = '';
      try {
        encoders = (
          await runProcess(ffmpegBin, ['-hide_banner', '-encoders'], {
            timeoutMs: 5000,
          })
        ).stdout;
      } catch {
        return {
          videoTranscode: false,
          audioTranscode: false,
          remux: false,
          hevcMetadataBsf: false,
          ffprobeAvailable: false,
        };
      }
      try {
        bsfs = (
          await runProcess(ffmpegBin, ['-hide_banner', '-bsfs'], {
            timeoutMs: 4000,
          })
        ).stdout;
      } catch {
        // Optional probe
      }
      try {
        muxers = (
          await runProcess(ffmpegBin, ['-hide_banner', '-muxers'], {
            timeoutMs: 4000,
          })
        ).stdout;
      } catch {
        // Optional probe
      }

      const hasEncoder = (name) =>
        new RegExp(`^\\s*\\S+\\s+${name}(?:\\s|$)`, 'm').test(encoders);
      const hasBsf = (name) => new RegExp(`^\\s*${name}\\s*$`, 'm').test(bsfs);
      const hasMuxer = (name) =>
        new RegExp(`^\\s*\\S+\\s+${name}(?:\\s|$)`, 'm').test(muxers);

      let ffprobeAvailable = false;
      try {
        await runProcess(ffprobeBin, ['-version'], { timeoutMs: 3000 });
        ffprobeAvailable = true;
      } catch {
        // Keep false when ffprobe is unavailable.
      }

      const hasAac = hasEncoder('aac');
      const hasH264 = hasEncoder('libx264');
      return {
        videoTranscode: hasH264 && hasAac,
        audioTranscode: hasAac,
        remux: !muxers || (hasMuxer('hls') && hasMuxer('mp4')),
        hevcMetadataBsf: hasBsf('hevc_metadata'),
        ffprobeAvailable,
      };
    })();
    capabilityCache.set(key, task);
  }
  return capabilityCache.get(key);
}

export async function probeMediaFile(filePath, ffprobeBin) {
  const { stdout } = await runProcess(
    ffprobeBin,
    [
      '-v',
      'quiet',
      '-print_format',
      'json',
      '-show_format',
      '-show_streams',
      filePath,
    ],
    { timeoutMs: 12000 },
  );
  return parseFfprobeOutput(stdout);
}

const HLS_SEGMENT_RE = /^seg-(\d{5})\.m4s$/;

export class HlsSessionManager {
  constructor({
    dataDir,
    ffmpegBin,
    maxSessions = 2,
    idleTimeoutMs = 180_000,
    lookaheadSegments = 20,
    resumeLeadSegments = 12,
  }) {
    this.baseDir = path.join(dataDir, 'cache', 'hls');
    this.getFfmpegBin =
      typeof ffmpegBin === 'function' ? ffmpegBin : () => ffmpegBin;
    this.maxSessions = maxSessions;
    this.idleTimeoutMs = idleTimeoutMs;
    this.lookaheadSegments = lookaheadSegments;
    this.resumeLeadSegments = resumeLeadSegments;
    this.sessions = new Map();
    this.reaper = setInterval(() => this.#reapIdle(), 15_000);
    this.reaper.unref?.();
  }

  async createSession({
    itemId,
    file,
    plan,
    startSec = 0,
    segmentDuration = 6,
  }) {
    // Evict oldest session if we exceed concurrency cap (protects 4-core J3455)
    while (this.sessions.size >= this.maxSessions) {
      let oldestId = null;
      let oldestTouch = Infinity;
      for (const [id, sess] of this.sessions) {
        if (sess.lastAccess < oldestTouch) {
          oldestTouch = sess.lastAccess;
          oldestId = id;
        }
      }
      if (oldestId) await this.destroy(oldestId);
      else break;
    }

    const id = randomBytes(12).toString('hex');
    const dir = path.join(this.baseDir, id);
    await fs.mkdir(dir, { recursive: true });

    const args = buildFfmpegHlsArgs({
      file,
      plan,
      outDir: dir,
      startSec,
      segmentDuration,
    });

    const child = spawn(this.getFfmpegBin(), args, {
      stdio: ['ignore', 'ignore', 'pipe'],
    });

    const session = {
      id,
      itemId,
      dir,
      child,
      startSec: Math.max(0, Number(startSec) || 0),
      plan,
      createdAt: Date.now(),
      lastAccess: Date.now(),
      highestRequestedSeg: -1,
      paused: false,
      exited: false,
      exitCode: null,
      stderr: '',
      throttleTimer: null,
    };

    child.stderr.on('data', (d) => {
      session.stderr = (session.stderr + d.toString('utf8')).slice(-4000);
    });
    child.on('exit', (code) => {
      session.exited = true;
      session.exitCode = code;
      session.paused = false;
      if (session.throttleTimer) {
        clearInterval(session.throttleTimer);
        session.throttleTimer = null;
      }
    });
    child.on('error', (err) => {
      session.exited = true;
      session.exitCode = -1;
      session.stderr = err.message;
    });

    // Bounded lookahead throttle: SIGSTOP FFmpeg once it gets > lookaheadSegments ahead of player!
    if (process.platform !== 'win32') {
      session.throttleTimer = setInterval(() => {
        void this.#checkLookahead(session);
      }, 600);
      session.throttleTimer.unref?.();
    }

    this.sessions.set(id, session);
    return session;
  }

  get(sessionId) {
    const s = this.sessions.get(sessionId);
    if (s) s.lastAccess = Date.now();
    return s || null;
  }

  async #inspectSegments(dir) {
    try {
      const entries = await fs.readdir(dir);
      let maxSeg = -1;
      let hasTempFile = false;
      for (const name of entries) {
        if (name.endsWith('.tmp')) {
          hasTempFile = true;
          continue;
        }
        const m = HLS_SEGMENT_RE.exec(name);
        if (m) {
          const n = Number(m[1]);
          if (n > maxSeg) maxSeg = n;
        }
      }
      return { maxSeg, hasTempFile };
    } catch {
      return { maxSeg: -1, hasTempFile: false };
    }
  }

  async #checkLookahead(session) {
    if (session.exited || !session.child?.pid) return;
    const { maxSeg, hasTempFile } = await this.#inspectSegments(session.dir);
    if (maxSeg < 0) return;
    const requested = Math.max(0, session.highestRequestedSeg);
    const lead = maxSeg - requested;
    // Never SIGSTOP while FFmpeg is mid-write on a .tmp file (prevents stalled segment renames).
    if (!session.paused && !hasTempFile && lead >= this.lookaheadSegments) {
      try {
        process.kill(session.child.pid, 'SIGSTOP');
        session.paused = true;
      } catch {
        // Process already exited
      }
    } else if (session.paused && lead <= this.resumeLeadSegments) {
      try {
        process.kill(session.child.pid, 'SIGCONT');
        session.paused = false;
      } catch {
        // Process already exited
      }
    }
  }

  #resumeIfPaused(session) {
    if (session.paused && !session.exited && session.child?.pid) {
      try {
        process.kill(session.child.pid, 'SIGCONT');
        session.paused = false;
      } catch {
        // Ignore
      }
    }
  }

  async waitForFile(sessionId, filename, timeoutMs = 20_000) {
    const session = this.get(sessionId);
    if (!session) return null;

    // Validate filename strictly (no path traversal)
    if (
      filename !== 'index.m3u8' &&
      filename !== 'init.mp4' &&
      !HLS_SEGMENT_RE.test(filename)
    ) {
      throw Object.assign(new Error('Invalid HLS asset name'), { status: 400 });
    }

    const segMatch = HLS_SEGMENT_RE.exec(filename);
    if (segMatch) {
      const segNum = Number(segMatch[1]);
      if (segNum > session.highestRequestedSeg) {
        session.highestRequestedSeg = segNum;
      }
      this.#resumeIfPaused(session);
    } else if (filename === 'index.m3u8') {
      // Wake FFmpeg proactively on playlist polls when lookahead drops near threshold.
      const { maxSeg } = await this.#inspectSegments(session.dir);
      const lead = maxSeg - Math.max(0, session.highestRequestedSeg);
      if (lead <= this.resumeLeadSegments) {
        this.#resumeIfPaused(session);
      }
    }

    const target = path.join(session.dir, filename);
    const deadline = Date.now() + timeoutMs;

    while (Date.now() < deadline) {
      if (!this.sessions.has(sessionId)) return null;
      try {
        const st = await fs.stat(target);
        if (st.size > 0) {
          if (filename === 'index.m3u8') {
            const text = await fs.readFile(target, 'utf8');
            const segMatches = text.match(/seg-\d{5}\.m4s/g) || [];
            // On startup wait for 2 completed segments (12s runway) or completed stream,
            // preventing single-fragment startup stutter without slowing short videos.
            if (
              segMatches.length >= 2 ||
              (segMatches.length >= 1 &&
                (session.exited ||
                  text.includes('#EXT-X-ENDLIST') ||
                  session.highestRequestedSeg >= 0))
            ) {
              return target;
            }
          } else {
            return target;
          }
        }
      } catch {
        // File not yet written
      }
      if (session.exited) {
        // Check one final time after exit
        try {
          const st = await fs.stat(target);
          if (st.size > 0) return target;
        } catch {
          return null;
        }
      }
      await new Promise((r) => setTimeout(r, 80));
    }
    return null;
  }

  async destroy(sessionId) {
    const session = this.sessions.get(sessionId);
    if (!session) return;
    this.sessions.delete(sessionId);
    if (session.throttleTimer) {
      clearInterval(session.throttleTimer);
      session.throttleTimer = null;
    }
    if (!session.exited && session.child?.pid) {
      try {
        if (session.paused) process.kill(session.child.pid, 'SIGCONT');
        session.child.kill('SIGKILL');
      } catch {
        // Ignore
      }
    }
    await fs.rm(session.dir, { recursive: true, force: true }).catch(() => {});
  }

  #reapIdle() {
    const now = Date.now();
    for (const [id, session] of this.sessions) {
      if (now - session.lastAccess > this.idleTimeoutMs) {
        void this.destroy(id);
      }
    }
  }

  async close() {
    clearInterval(this.reaper);
    await Promise.all([...this.sessions.keys()].map((id) => this.destroy(id)));
  }
}

export class EmbeddedSubtitleExtractor {
  constructor({ dataDir, ffmpegBin }) {
    this.dir = path.join(dataDir, 'cache', 'subtitles', 'embedded');
    this.getFfmpegBin =
      typeof ffmpegBin === 'function' ? ffmpegBin : () => ffmpegBin;
    this.queue = Promise.resolve();
    this.inflight = new Map();
  }

  async extractVtt({ itemId, filePath, streamIndex, mtimeMs }) {
    const cacheKey = `${itemId}-s${streamIndex}-${Math.floor(mtimeMs || 0)}`;
    const target = path.join(this.dir, `${cacheKey}.vtt`);
    try {
      const text = await fs.readFile(target, 'utf8');
      if (text.startsWith('WEBVTT')) return text;
    } catch {
      // Cache miss
    }
    if (this.inflight.has(cacheKey)) return this.inflight.get(cacheKey);

    const task = this.queue
      .catch(() => {})
      .then(async () => {
        await fs.mkdir(this.dir, { recursive: true });
        const tmp = path.join(
          this.dir,
          `${cacheKey}.${process.pid}.${Date.now()}.tmp`,
        );
        try {
          const { stdout } = await runProcess(
            this.getFfmpegBin(),
            [
              '-nostdin',
              '-hide_banner',
              '-loglevel',
              'error',
              '-i',
              filePath,
              '-vn',
              '-an',
              '-dn',
              '-map',
              `0:${streamIndex}`,
              '-f',
              'webvtt',
              'pipe:1',
            ],
            { timeoutMs: 45_000 },
          );
          const { vtt } = subtitleToWebVtt(Buffer.from(stdout, 'utf8'), 'vtt');
          await fs.writeFile(tmp, vtt, 'utf8');
          await fs.rename(tmp, target);
          return vtt;
        } catch (err) {
          await fs.rm(tmp, { force: true }).catch(() => {});
          throw err;
        }
      })
      .finally(() => {
        this.inflight.delete(cacheKey);
      });

    this.inflight.set(cacheKey, task);
    this.queue = task.catch(() => {});
    return task;
  }
}
