import { randomUUID } from 'node:crypto';
import { mkdir, open } from 'node:fs/promises';
import { NextResponse } from 'next/server';
import { guardRequest } from '@/lib/api-guard';
import { getDownloadDirectory, getDownloadTempPath } from '@/lib/download-storage';

export const runtime = 'nodejs';

export async function POST(req: Request) {
  const guarded = guardRequest(req);
  if (guarded) return guarded;

  let body: { filename?: unknown };
  try {
    body = (await req.json()) as { filename?: unknown };
  } catch {
    return NextResponse.json({ error: '请求格式错误' }, { status: 400 });
  }
  if (typeof body.filename !== 'string' || !body.filename.trim()) {
    return NextResponse.json({ error: '缺少下载文件名' }, { status: 400 });
  }

  const id = randomUUID();
  try {
    await mkdir(getDownloadDirectory(), { recursive: true });
    const handle = await open(getDownloadTempPath(id), 'wx');
    await handle.close();
  } catch {
    return NextResponse.json(
      { error: '无法创建 NAS 下载文件，请确认 Downloads 目录存在且可写' },
      { status: 500 }
    );
  }
  return NextResponse.json({ id });
}
