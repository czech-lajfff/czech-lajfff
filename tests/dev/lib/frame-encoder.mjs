import { spawn } from 'node:child_process';

/** Push PNG or high-quality JPEG frames into one fixed-rate H.264 segment. */
export class FrameEncoder {
  constructor(output, { fps = 30, crf = 18, preset = 'slow', inputFormat = 'png', codec = 'libx264' } = {}) {
    if (!['png', 'jpeg'].includes(inputFormat)) throw new Error(`Neznámý formát snímků: ${inputFormat}`);
    const args = [
      '-hide_banner', '-loglevel', 'warning', '-y',
      '-f', 'image2pipe', '-framerate', String(fps), '-vcodec', inputFormat === 'png' ? 'png' : 'mjpeg', '-i', 'pipe:0',
      '-an', '-c:v', codec,
    ];
    if (codec === 'h264_nvenc') args.push('-preset', 'p7', '-rc', 'vbr', '-cq', String(crf), '-b:v', '0');
    else args.push('-preset', preset, '-crf', String(crf));
    args.push('-pix_fmt', 'yuv420p', '-movflags', '+faststart', output);
    this.child = spawn(process.env.FFMPEG_PATH ?? 'ffmpeg', [
      ...args,
    ], { stdio: ['pipe', 'ignore', 'pipe'] });
    this.stderr = '';
    this.stdinError = null;
    this.child.stderr.on('data', (chunk) => {
      this.stderr = (this.stderr + chunk.toString()).slice(-16000);
    });
    // Keep this listener for the stream's full lifetime. FFmpeg may close stdin
    // between writes; without it Node can terminate on an unhandled EPIPE.
    this.child.stdin.on('error', (error) => { this.stdinError ??= error; });
    this.exit = new Promise((resolve) => {
      this.child.once('error', (error) => resolve({ error, code: null, signal: null }));
      this.child.once('close', (code, signal) => resolve({ error: null, code, signal }));
    });
  }

  async write(frame) {
    if (this.stdinError) throw this.streamError(this.stdinError);
    if (this.child.stdin.destroyed || this.child.stdin.writableEnded) throw this.streamError(new Error('stdin FFmpegu už není zapisovatelný'));
    if (!this.child.stdin.write(frame)) {
      await new Promise((resolve, reject) => {
        const onDrain = () => { cleanup(); resolve(); };
        const onError = (error) => { cleanup(); reject(this.streamError(error)); };
        const cleanup = () => {
          this.child.stdin.off('drain', onDrain);
          this.child.stdin.off('error', onError);
        };
        this.child.stdin.once('drain', onDrain);
        this.child.stdin.once('error', onError);
        if (this.stdinError) onError(this.stdinError);
      });
    }
    if (this.stdinError) throw this.streamError(this.stdinError);
  }

  streamError(error) {
    return new Error(`Zápis do FFmpegu selhal: ${error.message}${this.stderr.trim() ? `\n${this.stderr.trim()}` : ''}`);
  }

  async finish() {
    this.child.stdin.end();
    const result = await this.exit;
    if (this.stdinError || result.error || result.code !== 0) {
      throw new Error(`ffmpeg skončil ${result.code ?? result.error?.message ?? result.signal}: ${this.stdinError?.message ?? ''} ${this.stderr.trim()}`.trim());
    }
    return { stderr: this.stderr, code: result.code };
  }

  async abort() {
    this.child.kill('SIGTERM');
    this.child.stdin.destroy();
    await this.exit;
  }
}

export function summarize(values) {
  if (!values.length) return { count: 0, mean: 0, median: 0, p95: 0, max: 0 };
  const sorted = [...values].sort((a, b) => a - b);
  const at = (p) => sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * p) - 1)];
  return {
    count: values.length,
    mean: +(values.reduce((sum, value) => sum + value, 0) / values.length).toFixed(2),
    median: +at(0.5).toFixed(2),
    p95: +at(0.95).toFixed(2),
    max: +sorted.at(-1).toFixed(2),
  };
}
