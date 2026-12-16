import { execFileSync } from 'node:child_process'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

function sourceRevision() {
  try {
    const revision = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim()
    const dirty = execFileSync('git', ['status', '--porcelain'], { encoding: 'utf8' }).trim()
    return revision + (dirty ? '-dirty' : '')
  } catch {
    return 'source-revision-unavailable'
  }
}

export default defineConfig({
  plugins: [react()],
  define: { __APP_REVISION__: JSON.stringify(sourceRevision()) },
})
