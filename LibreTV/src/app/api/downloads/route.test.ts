import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { DELETE, POST as uploadChunk, PUT } from './[id]/route';
import { POST as createDownload } from './route';
import { SESSION_COOKIE, signSession } from '@/lib/auth';

let downloadsDirectory = '';

function request(url: string, method: string, body?: BodyInit, authenticated = true): Request {
  const headers = new Headers();
  if (authenticated) headers.set('cookie', `${SESSION_COOKIE}=${signSession().token}`);
  if (body && typeof body === 'string') headers.set('content-type', 'application/json');
  return new Request(url, { method, headers, body });
}

async function createTempDownload(filename: string): Promise<string> {
  const response = await createDownload(
    request('https://local.test/api/downloads', 'POST', JSON.stringify({ filename }))
  );
  expect(response.status).toBe(200);
  return ((await response.json()) as { id: string }).id;
}

beforeAll(() => {
  process.env.PASSWORD = 'test-password';
});

beforeEach(async () => {
  downloadsDirectory = await mkdtemp(path.join(os.tmpdir(), 'libretv-downloads-'));
  process.env.DOWNLOADS_DIR = downloadsDirectory;
});

afterEach(async () => {
  await rm(downloadsDirectory, { recursive: true, force: true });
  delete process.env.DOWNLOADS_DIR;
});

describe('/api/downloads', () => {
  it('requires an authenticated session before creating a server file', async () => {
    const response = await createDownload(
      request('https://local.test/api/downloads', 'POST', JSON.stringify({ filename: 'movie.mp4' }), false)
    );
    expect(response.status).toBe(401);
    await expect(readdir(downloadsDirectory)).resolves.toEqual([]);
  });

  it('writes and finalizes a sanitized filename without overwriting existing files', async () => {
    const ids = [await createTempDownload('../../movie.mp4'), await createTempDownload('../../movie.mp4')];
    for (const [index, id] of ids.entries()) {
      const chunk = await uploadChunk(
        request(
          `https://local.test/api/downloads/${id}`,
          'POST',
          new Uint8Array([index + 1, index + 2])
        ),
        { params: Promise.resolve({ id }) }
      );
      expect(chunk.status).toBe(204);

      const finalized = await PUT(
        request(
          `https://local.test/api/downloads/${id}`,
          'PUT',
          JSON.stringify({ filename: '../../movie.mp4' })
        ),
        { params: Promise.resolve({ id }) }
      );
      expect(finalized.status).toBe(200);
    }

    const files = (await readdir(downloadsDirectory)).sort();
    expect(files).toEqual(['_.._movie (1).mp4', '_.._movie.mp4']);
    await expect(readFile(path.join(downloadsDirectory, '_.._movie.mp4'))).resolves.toEqual(Buffer.from([1, 2]));
    await expect(readFile(path.join(downloadsDirectory, '_.._movie (1).mp4'))).resolves.toEqual(Buffer.from([2, 3]));
  });

  it('removes partial files when a download is cancelled', async () => {
    const id = await createTempDownload('movie.mp4');
    const response = await DELETE(
      request(`https://local.test/api/downloads/${id}`, 'DELETE'),
      { params: Promise.resolve({ id }) }
    );
    expect(response.status).toBe(204);
    await expect(readdir(downloadsDirectory)).resolves.toEqual([]);
  });
});
