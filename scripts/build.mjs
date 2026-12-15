import { build } from 'esbuild'
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import { copyFileSync, mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const root = path.join(__dirname, '..')

mkdirSync(path.join(root, 'public', 'assets'), { recursive: true })
copyFileSync(path.join(root, 'client', 'src', 'styles.css'), path.join(root, 'public', 'styles.css'))

const indexHtml = `<!doctype html>
<html lang="ar" dir="rtl">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>ChinaDz</title>
    <link rel="preconnect" href="https://fonts.googleapis.com" />
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
    <link href="https://fonts.googleapis.com/css2?family=Tajawal:wght@400;500;700;800&display=swap" rel="stylesheet" />
    <link rel="stylesheet" href="/styles.css" />
  </head>
  <body>
    <div id="root"></div>
    <script src="/bootstrap.js"></script>
    <script type="module" src="/assets/app.js"></script>
  </body>
</html>`
writeFileSync(path.join(root, 'public', 'index.html'), indexHtml)
writeFileSync(path.join(root, 'public', 'bootstrap.js'), `window.process = window.process || { env: { NODE_ENV: 'production' } };\n`)

const esbuildArgs = [
  'client/src/main.jsx',
  '--bundle',
  '--outfile=public/assets/app.js',
  '--format=esm',
  '--platform=browser',
  '--jsx=automatic',
  '--minify'
]

function runExe(exe) {
  return new Promise((resolve, reject) => {
    const child = spawn(exe, esbuildArgs, { stdio: 'inherit', cwd: root })
    child.on('exit', (code) => (code === 0 ? resolve() : reject(new Error('esbuild exited ' + code))))
    child.on('error', reject)
  })
}

const winExe = path.join(root, 'node_modules', '@esbuild', 'win32-x64', 'esbuild.exe')

try {
  await build({
    entryPoints: [path.join(root, 'client', 'src', 'main.jsx')],
    outfile: path.join(root, 'public', 'assets', 'app.js'),
    bundle: true,
    format: 'esm',
    platform: 'browser',
    jsx: 'automatic',
    minify: true,
    logLevel: 'warning',
    absWorkingDir: root
  })
  console.log('Build done (esbuild JS API).')
} catch (err) {
  if (process.platform === 'win32' && fs.existsSync(winExe)) {
    await runExe(winExe)
    console.log('Build done (esbuild.exe fallback).')
  } else {
    throw err
  }
}
