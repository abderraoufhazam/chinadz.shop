import { spawn } from 'node:child_process'
import { copyFileSync, mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const root = path.join(__dirname, '..')
const esbuild = path.join(root, 'node_modules', '@esbuild', 'win32-x64', 'esbuild.exe')

mkdirSync(path.join(root, 'client', 'dist', 'assets'), { recursive: true })
copyFileSync(path.join(root, 'client', 'src', 'styles.css'), path.join(root, 'client', 'dist', 'styles.css'))

const indexHtml = `<!doctype html>
<html lang="ar" dir="rtl">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>ChinaDz</title>
    <link rel="stylesheet" href="/styles.css" />
  </head>
  <body>
    <div id="root"></div>
    <script>window.process = window.process || { env: { NODE_ENV: 'production' } };</script>
    <script type="module" src="/assets/app.js"></script>
  </body>
</html>`
writeFileSync(path.join(root, 'client', 'dist', 'index.html'), indexHtml)

const args = [
  'client/src/main.jsx',
  '--bundle',
  '--outfile=client/dist/assets/app.js',
  '--format=esm',
  '--platform=browser',
  '--jsx=automatic',
  '--minify'
]

const child = spawn(esbuild, args, { stdio: 'inherit', cwd: root })
child.on('exit', (code) => process.exit(code ?? 0))
child.on('error', (err) => { console.error(err); process.exit(1) })
