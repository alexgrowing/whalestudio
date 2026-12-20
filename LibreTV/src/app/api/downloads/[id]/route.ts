import { link, open, rm, stat, unlink } from 'node:fs/promises';
import path from 'node:path';
import { NextResponse } from 'next/server';
import { guardRequest } from '@/lib/api-guard';
import { getDownloadDirectory, getDownloadTempPath, sanitizeDownloadFilename } from '@/lib/download-storage';

export const runtime = 'nodejs';

type RouteContext = { params: Promise<{ id: string }> };

function isValidId(id: string): boolean {
  return /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i.test(id);
}

async function getTempPath(
  req: Request,
  ctx: RouteContext
): Promise<{ response: NextResponse } | { path: string }> {
  const guarded = guardRequest(req);
  if (guarded) return { response: guarded };
  const { id } = await ctx.params;
  if (!isValidId(id)) {
    return { response: NextResponse.json({ error: '无效的下载任务' }, { status: 400 }) };
  }
  return { path: getDownloadTempPath(id) };
}

export async function POST(req: Request, ctx: RouteContext) {
  const result = await getTempPath(req, ctx);
  if (!('path' in result)) return result.response;
  if (!req.body) return NextResponse.json({ error: '下载分片为空' }, { status: 400 });

  const data = await req.arrayBuffer();
  if (data.byteLength === 0) return NextResponse.json({ error: '下载分片为空' }, { status: 400 });
  let handle: Awaited<ReturnType<typeof open>> | undefined;
  try {
    handle = await open(result.path, 'r+');
    const bytes = new Uint8Array(data);
    const { size } = await handle.stat();
    let offset = 0;
    while (offset < bytes.byteLength) {
      const { bytesWritten } = await handle.write(bytes, offset, bytes.byteLength - offset, size + offset);
      if (bytesWritten === 0) throw new Error('下载分片未能写入');
      offset += bytesWritten;
    }
  } catch {
    return NextResponse.json({ error: '写入 NAS 下载文件失败' }, { status: 500 });
  } finally {
    await handle?.close();
  }
  return new NextResponse(null, { status: 204 });
}

export async function PUT(req: Request, ctx: RouteContext) {
  const result = await getTempPath(req, ctx);
  if (!('path' in result)) return result.response;

  let body: { filename?: unknown };
  try {
    body = (await req.json()) as { filename?: unknown };
  } catch {
    return NextResponse.json({ error: '请求格式错误' }, { status: 400 });
  }
  const filename = sanitizeDownloadFilename(body.filename);
  let size: number;
  try {
    size = (await stat(result.path)).size;
  } catch {
    return NextResponse.json({ error: '下载临时文件不存在，请重新下载' }, { status: 404 });
  }
  if (size === 0) return NextResponse.json({ error: '下载文件为空，无法保存' }, { status: 400 });

  const extension = path.extname(filename);
  const stem = filename.slice(0, filename.length - extension.length);
  let finalPath = path.join(getDownloadDirectory(), filename);
  for (let suffix = 1; suffix <= 10000; suffix++) {
    try {
      await link(result.path, finalPath);
      await unlink(result.path);
      return NextResponse.json({ filename: path.basename(finalPath) });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') {
        return NextResponse.json({ error: '完成 NAS 文件保存失败' }, { status: 500 });
      }
      finalPath = path.join(getDownloadDirectory(), `${stem} (${suffix})${extension}`);
    }
  }
  return NextResponse.json({ error: '无法为下载文件分配不重复的文件名' }, { status: 500 });
}

export async function DELETE(req: Request, ctx: RouteContext) {
  const result = await getTempPath(req, ctx);
  if (!('path' in result)) return result.response;
  try {
    await rm(result.path, { force: true });
  } catch {
    return NextResponse.json({ error: '清理 NAS 临时下载文件失败' }, { status: 500 });
  }
  return new NextResponse(null, { status: 204 });
}
