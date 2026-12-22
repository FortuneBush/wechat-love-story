/** Bundles a TypeScript module from server/ and imports it, for scripts that run without Vite. */
import { mkdir, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

export async function loadServerModule(root, name) {
  const { build } = await import('esbuild')
  const result = await build({
    entryPoints: [join(root, 'server', `${name}.ts`)],
    bundle: true,
    format: 'esm',
    platform: 'node',
    packages: 'external',
    write: false,
    logLevel: 'error',
  })
  // inside the project, so the bundle's imports (silk-wasm, …) resolve from node_modules
  const dir = join(root, 'node_modules', '.cache')
  await mkdir(dir, { recursive: true })
  const file = join(dir, `vca-${name}-${process.pid}.mjs`)
  await writeFile(file, result.outputFiles[0].text)
  try {
    return await import(pathToFileURL(file).href)
  } finally {
    await rm(file, { force: true })
  }
}
