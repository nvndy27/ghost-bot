import { createRequire } from 'node:module'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

/** A page script of one file in tests/fixtures, with the app's own React and components. Its exports are `globalThis[name]`. */
export async function buildStage(file: string, name: string): Promise<string> {
  const desktop = createRequire(join(process.cwd(), 'apps/desktop/package.json'))
  const { build } = await import(pathToFileURL(desktop.resolve('vite')).href) as { build: (options: object) => Promise<{ output: { code: string }[] }[]> }
  const [made] = await build({ configFile: false, root: join(process.cwd(), 'apps/desktop'), logLevel: 'error', define: { 'process.env.NODE_ENV': '"production"' },
    esbuild: { jsx: 'automatic' }, resolve: { dedupe: ['react', 'react-dom'], alias: ['react-dom/client', 'react-dom', 'react/jsx-runtime', 'react'].map(find => ({ find: new RegExp(`^${find}$`), replacement: desktop.resolve(find) })) },
    build: { write: false, target: 'es2022', lib: { entry: join(process.cwd(), 'tests/fixtures', file), formats: ['iife'], name } } })
  return `${made!.output[0]!.code}\n;globalThis.${name} = ${name}`
}
