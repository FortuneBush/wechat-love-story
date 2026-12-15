/**
 * Serves `local/default-archive.json` — the chat this machine opens with — at
 * `/api/default-archive`. The file is written by `npm run set-default`, is ignored by git
 * and is never part of a build, so the chat stays on this computer.
 *
 * PUT replaces it: the page does that after pulling new messages from WeChat, so the next
 * visit (and `npm run share`, which re-reads the file) shows them too.
 */
import { createReadStream, existsSync } from 'node:fs'
import { rename, writeFile } from 'node:fs/promises'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { resolve } from 'node:path'
import type { Plugin } from 'vite'

const archivePath = resolve(process.cwd(), 'local', 'default-archive.json')

function isSameOrigin(req: IncomingMessage) {
  const origin = req.headers.origin
  if (!origin) return true
  try {
    return new URL(origin).host === req.headers.host
  } catch {
    return false
  }
}

const MAX_BYTES = 512 * 1024 * 1024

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

async function replaceArchive(req: IncomingMessage, res: ServerResponse) {
  // JSON only: a cross-site form can't send that without a preflight this server never answers
  if (!req.headers['content-type']?.includes('application/json') || !existsSync(archivePath)) {
    res.statusCode = 400
    res.end()
    return
  }
  try {
    const payload = JSON.parse(await readBody(req)) as { version?: unknown; rows?: unknown; profile?: unknown }
    if (payload.version !== 1 || !Array.isArray(payload.rows) || !payload.rows.length || typeof payload.profile !== 'object') {
      res.statusCode = 400
      res.end()
      return
    }
    // write next to it, then swap, so a reader never sees half a file
    const temp = `${archivePath}.${process.pid}.tmp`
    await writeFile(temp, JSON.stringify(payload))
    await rename(temp, archivePath)
    res.statusCode = 204
  } catch {
    res.statusCode = 500
  }
  res.end()
}

function handle(req: IncomingMessage, res: ServerResponse) {
  // other websites must not be able to read the chat through the visitor's browser
  if (!isSameOrigin(req) || (req.headers['sec-fetch-site'] && req.headers['sec-fetch-site'] !== 'same-origin')) {
    res.statusCode = 403
    res.end()
    return
  }
  if (req.method === 'PUT') {
    void replaceArchive(req, res)
    return
  }
  if (req.method !== 'GET' || !existsSync(archivePath)) {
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
  return {
    name: 'local-default-archive',
    configureServer(server) {
      server.middlewares.use('/api/default-archive', handle)
    },
    configurePreviewServer(server) {
      server.middlewares.use('/api/default-archive', handle)
    },
  }
}
