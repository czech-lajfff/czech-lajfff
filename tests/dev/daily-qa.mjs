// Cloud-side integrity checks and review assets for daily-showcase.mjs.
// Usage: node tests/dev/daily-qa.mjs <artifact-directory>
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';

const out = resolve(process.argv[2] ?? 'test-results/daily-showcase');
const meta = JSON.parse(readFileSync(join(out, 'meta.json'), 'utf8'));
const reviewDir = join(out, 'review');
mkdirSync(reviewDir, { recursive: true });
const chapters = meta.chapters ?? [];
const reviewItems = chapters.map((chapter, index) => {
  const midpoint = typeof chapter.midpoint === 'string' ? chapter.midpoint : null;
  const midpointExists = midpoint !== null && existsSync(join(out, midpoint));
  return {
    index: index + 1,
    title: chapter.title,
    status: chapter.status,
    frames: chapter.frames,
    segment: chapter.segment ?? null,
    midpoint,
    midpointExists,
    error: chapter.error ?? null,
    visualReview: { status: 'pending', note: null },
  };
});

const videoPath = meta.video?.file ? join(out, meta.video.file) : null;
let probe = null;
let decode = { ok: false, error: 'video chybí' };
let blackSpans = [];
let ffmpegError = null;
if (videoPath && existsSync(videoPath)) {
  try {
    probe = JSON.parse(execFileSync(process.env.FFPROBE_PATH ?? 'ffprobe', [
      '-v', 'error', '-select_streams', 'v:0',
      '-show_entries', 'stream=codec_name,width,height,avg_frame_rate,r_frame_rate,nb_frames,nb_read_frames,duration,bit_rate:format=duration,size,bit_rate',
      '-of', 'json', videoPath,
    ], { encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 }));
    const scan = spawnSync(process.env.FFMPEG_PATH ?? 'ffmpeg', [
      '-hide_banner', '-loglevel', 'info', '-i', videoPath,
      '-vf', 'blackdetect=d=0.1:pix_th=0.10', '-an', '-f', 'null', '-',
    ], { encoding: 'utf8', stdio: ['ignore', 'ignore', 'pipe'], maxBuffer: 16 * 1024 * 1024 });
    decode = {
      ok: scan.status === 0 && !scan.error,
      error: scan.status === 0 && !scan.error ? null : `${scan.error?.message ?? `ffmpeg skončil ${scan.status ?? scan.signal}`}\n${scan.stderr ?? ''}`.trim(),
    };
    blackSpans = [...(scan.stderr ?? '').matchAll(/black_start:([\d.]+)\s+black_end:([\d.]+)\s+black_duration:([\d.]+)/g)]
      .map((match) => ({ startSeconds: Number(match[1]), endSeconds: Number(match[2]), durationSeconds: Number(match[3]) }));
  } catch (error) {
    decode = { ok: false, error: `${error.message}${error.stderr ? `\n${error.stderr.toString().trim()}` : ''}` };
  }
}

const midpointFiles = reviewItems.filter((item) => item.midpointExists).map((item) => item.midpoint);
let contactSheets = [];
if (midpointFiles.length) {
  try {
    const ffmpeg = process.env.FFMPEG_PATH ?? 'ffmpeg';
    const outputPattern = join(reviewDir, 'contact-sheet-%02d.jpg');
    execFileSync(ffmpeg, [
      '-hide_banner', '-loglevel', 'error', '-y',
      '-f', 'image2', '-pattern_type', 'glob', '-framerate', '1',
      '-i', join(out, 'chapter-midpoints', 'chapter-*.jpg'),
      '-vf', 'scale=426:240:force_original_aspect_ratio=decrease,pad=426:240:(ow-iw)/2:(oh-ih)/2,tile=4x3:padding=4:margin=4:color=black',
      '-frames:v', String(Math.ceil(midpointFiles.length / 12)), outputPattern,
    ], { stdio: ['ignore', 'ignore', 'pipe'], maxBuffer: 8 * 1024 * 1024 });
    contactSheets = Array.from({ length: Math.ceil(midpointFiles.length / 12) }, (_, index) =>
      `review/contact-sheet-${String(index + 1).padStart(2, '0')}.jpg`);
  } catch (error) {
    ffmpegError ??= `kontaktní list: ${error.message}${error.stderr ? `\n${error.stderr.toString().trim()}` : ''}`;
  }
}

const expectedFrames = Math.round((meta.video?.durationSeconds ?? 0) * (meta.video?.fps ?? 0));
const stream = probe?.streams?.[0] ?? null;
const countedFrames = Number(stream?.nb_frames ?? NaN);
const EXPECTED_CHAPTERS = 37;
const checks = {
  expectedChapters: EXPECTED_CHAPTERS,
  actualChapters: chapters.length,
  chapterCountMatches: chapters.length === EXPECTED_CHAPTERS,
  expectedMidpoints: EXPECTED_CHAPTERS,
  actualMidpoints: midpointFiles.length,
  midpointsComplete: midpointFiles.length === EXPECTED_CHAPTERS,
  segmentsComplete: reviewItems.length === EXPECTED_CHAPTERS && reviewItems.every((item) => item.status === 'ok' && item.segment && existsSync(join(out, item.segment))),
  expectedReferenceShots: 48,
  actualReferenceShots: (meta.shots ?? []).length,
  referenceShotsComplete: (meta.shots ?? []).length === 48,
  expectedFrames,
  countedFrames: Number.isFinite(countedFrames) ? countedFrames : null,
  frameCountMatches: Number.isFinite(countedFrames) && countedFrames === expectedFrames,
  fullDecode: decode.ok,
  noFailedChapters: (meta.failedChapters ?? []).length === 0,
  noConsoleErrors: (meta.consoleErrors ?? []).length === 0,
};
const qa = {
  createdAt: new Date().toISOString(),
  video: videoPath ? basename(videoPath) : null,
  sizeBytes: videoPath && existsSync(videoPath) ? statSync(videoPath).size : null,
  probe,
  decode,
  blackSpans,
  ffmpegError,
  checks,
  contactSheets,
  failedChapters: meta.failedChapters ?? [],
  consoleErrors: meta.consoleErrors ?? [],
};
writeFileSync(join(out, 'chapter-review-checklist.json'), JSON.stringify({
  createdAt: qa.createdAt,
  instruction: 'Vizuálně zkontrolujte každý snímek uprostřed kapitoly a doplňte visualReview.status a note.',
  chapters: reviewItems,
}, null, 2) + '\n');
writeFileSync(join(out, 'video-quality.json'), JSON.stringify(qa, null, 2) + '\n');
console.log(JSON.stringify({ checks, contactSheets, blackSpans: blackSpans.length }, null, 2));
if (Object.values(checks).some((value) => value === false) || ffmpegError) process.exitCode = 1;
