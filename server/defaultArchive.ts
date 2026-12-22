/**
 * Serves `local/default-archive.json` — the chat this machine opens with — at
 * `/api/default-archive`. The file is written by `npm run set-default`, is ignored by git
 * and is never part of a build, so the chat stays on this computer.
 *
 *   GET    /api/default-archive          the archive
 *   GET    /api/default-archive/status   when it was last checked against WeChat and last changed
 *   POST   /api/default-archive/sync     check WeChat for new messages now
 *   PATCH  /api/default-archive          save the names and days from the settings page
 *   POST   /api/default-archive/changes  bookmarks, notes, wishes and words, one change at a time
 *
 * While the server runs it also syncs in the background (see autoSync.ts), so the archive —
 * and `npm run share`, which re-reads the file — keeps up with WeChat on its own.
 */
import { createReadStream, existsSync, statSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Plugin } from 'vite'
import type { Profile } from '../src/types'
import { archivePaths, ChangeError, changeExtras, saveProfile } from './archiveFile'
import { readStatus } from './archiveSync'
import { autoSyncMinutes, runSyncProcess, startAutoSync, syncRunning } from './autoSync'

const root = process.cwd()
const paths = archivePaths(root)
const archivePath = paths.archive

function isSameOrigin(req: IncomingMessage) {
  const origin = req.headers.origin
  if (!origin) return true
  try {
    return new URL(origin).host === req.headers.host
  } catch {
    return false
  }
}

const MAX_BYTES = 32 * 1024 * 1024

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolveBody, reject) => {
    const chunks: Buffer[] = []
    let size = 0
    req.on('data', (chunk: Buffer) => {
      size += chunk.length
      if (size > MAX_BYTES) {
        reject(new Error('too large'))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => resolveBody(Buffer.concat(chunks).toString('utf8')))
    req.on('error', reject)
  })
}

function sendJson(res: ServerResponse, status: number, body: unknown) {
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('Cache-Control', 'no-store')
  res.end(JSON.stringify(body))
}

function statusBody() {
  return {
    ...readStatus(root),
    /** changes whenever the file is rewritten, by anyone */
    archiveMtime: existsSync(archivePath) ? statSync(archivePath).mtimeMs : 0,
    autoMinutes: autoSyncMinutes(),
    running: syncRunning(),
  }
}

async function handle(req: IncomingMessage, res: ServerResponse) {
  // other websites must not be able to read or change the chat through the visitor's browser
  if (!isSameOrigin(req) || (req.headers['sec-fetch-site'] && req.headers['sec-fetch-site'] !== 'same-origin')) {
    res.statusCode = 403
    res.end()
    return
  }
  const path = new URL(req.url ?? '/', 'http://localhost').pathname

  if (path === '/status' && req.method === 'GET') return sendJson(res, 200, statusBody())

  if (path === '/sync' && req.method === 'POST') {
    if (!existsSync(archivePath)) return sendJson(res, 404, { error: '还没有默认档案' })
    const result = await runSyncProcess(root)
    return sendJson(res, result.status === 'error' ? 500 : 200, { result, status: statusBody() })
  }

  if (path === '/changes' && req.method === 'POST') {
    if (!req.headers['content-type']?.includes('application/json')) return sendJson(res, 400, { error: '只接受 JSON' })
    try {
      const body = JSON.parse(await readBody(req)) as { ops?: unknown }
      // whoever sits at this computer is the person the archive belongs to
      return sendJson(res, 200, await changeExtras(paths, body.ops, 'me'))
    } catch (error) {
      const refused = error instanceof ChangeError || error instanceof SyntaxError
      return sendJson(res, refused ? 400 : 500, { error: error instanceof ChangeError ? error.message : '保存失败' })
    }
  }

  if (path === '/' && req.method === 'PATCH') {
    // JSON only: a cross-site form can't send that without a preflight this server never answers
    if (!req.headers['content-type']?.includes('application/json')) return sendJson(res, 400, { error: '只接受 JSON' })
    try {
      const change = JSON.parse(await readBody(req)) as { profile?: Profile; extras?: unknown }
      // a tab from before changes were sent one by one would overwrite what the other person added
      if (change.extras) return sendJson(res, 409, { error: '页面是旧版本，请刷新后再改' })
      if (!change.profile || typeof change.profile !== 'object') return sendJson(res, 400, { error: '没有要保存的内容' })
      await saveProfile(archivePath, change.profile)
      return sendJson(res, 200, { ok: true })
    } catch (error) {
      return sendJson(res, 500, { error: error instanceof Error ? error.message : '保存失败' })
    }
  }

  if (path !== '/' || req.method !== 'GET' || !existsSync(archivePath)) {
    // "nothing set" is the normal case, so answer quietly instead of logging a 404 in the console
    res.statusCode = 204
    res.end()
    return
  }
  res.statusCode = 200
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('Cache-Control', 'no-store')
  createReadStream(archivePath).pipe(res)
}

export function defaultArchivePlugin(): Plugin {
  const middleware = (req: IncomingMessage, res: ServerResponse) => void handle(req, res)
  const start = (log: (line: string) => void) => {
    if (existsSync(archivePath)) startAutoSync(root, log)
  }
  return {
    name: 'local-default-archive',
    configureServer(server) {
      server.middlewares.use('/api/default-archive', middleware)
      start((line) => server.config.logger.info(line, { timestamp: true }))
    },
    configurePreviewServer(server) {
      server.middlewares.use('/api/default-archive', middleware)
      start((line) => server.config.logger.info(line, { timestamp: true }))
    },
  }
}
