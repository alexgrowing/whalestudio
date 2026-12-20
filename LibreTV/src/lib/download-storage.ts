import path from 'node:path';

export function getDownloadDirectory(): string {
  return path.resolve(process.env.DOWNLOADS_DIR || path.join(process.cwd(), 'Downloads'));
}

export function getDownloadTempPath(id: string): string {
  return path.join(getDownloadDirectory(), `.${id}.part`);
}

export function sanitizeDownloadFilename(value: unknown): string {
  if (typeof value !== 'string') return 'video';
  const filename = value
    .trim()
    .replace(/[\u0000-\u001f\u007f/\\]/g, '_')
    .replace(/^\.+/, '')
    .replace(/\.+$/, '')
    .slice(0, 180);
  return filename || 'video';
}
