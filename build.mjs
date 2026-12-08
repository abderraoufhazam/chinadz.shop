import { build } from 'vite'

await build({
  configFile: 'vite.config.js',
  configLoader: 'native',
  logLevel: 'info'
})
