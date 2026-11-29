// Tests live in ../test/client (outside this package). Node and Vite resolve packages
// by walking up from the importing file, so give test/client a link to our node_modules.
// A directory junction on Windows needs no admin rights; elsewhere it is a symlink.
import { existsSync, lstatSync, symlinkSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const target = resolve(here, '..', 'node_modules')
const link = resolve(here, '..', '..', 'test', 'client', 'node_modules')

if (existsSync(link) || (() => { try { return lstatSync(link).isSymbolicLink() } catch { return false } })()) {
  process.exit(0)
}
symlinkSync(target, link, process.platform === 'win32' ? 'junction' : 'dir')
console.log(`linked ${link} -> ${target}`)
