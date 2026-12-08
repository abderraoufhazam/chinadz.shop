import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const root = path.join(__dirname, '..')
const dataDir = path.join(root, 'node_modules', 'geoalgeria', 'data')

const wilayas = JSON.parse(fs.readFileSync(path.join(dataDir, 'wilayas.json'), 'utf8')).wilayas
const communes = [
  ...JSON.parse(fs.readFileSync(path.join(dataDir, 'communes_w1_w23.json'), 'utf8')),
  ...JSON.parse(fs.readFileSync(path.join(dataDir, 'communes_w24_w48.json'), 'utf8')),
  ...JSON.parse(fs.readFileSync(path.join(dataDir, 'communes_w49_w69.json'), 'utf8'))
]

const WILAYAS = wilayas.map((w) => ({ code: w.code, name: w.name_ar }))

const COMMUNES = {}
for (const c of communes) {
  const key = c.wilaya_code
  if (!COMMUNES[key]) COMMUNES[key] = []
  COMMUNES[key].push(c.name_ar)
}
for (const k in COMMUNES) COMMUNES[k].sort((a, b) => a.localeCompare(b, 'ar'))

const out = `// تم التوليد تلقائيًا من حزمة geoalgeria (69 ولاية / 1541 بلدية)
export const WILAYAS = ${JSON.stringify(WILAYAS)};

export const COMMUNES = ${JSON.stringify(COMMUNES)};
`

const outDir = path.join(root, 'client', 'src', 'data')
fs.mkdirSync(outDir, { recursive: true })
fs.writeFileSync(path.join(outDir, 'algeria.js'), out, 'utf8')
console.log('Generated:', WILAYAS.length, 'wilayas,', communes.length, 'communes')
