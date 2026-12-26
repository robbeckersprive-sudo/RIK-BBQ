import { isMainThread } from 'node:worker_threads'
import { createPanel } from './ideal-panel.mjs'

if (isMainThread) {
  const panel = createPanel(process.env)
  Object.defineProperty(globalThis, Symbol.for('rookgoed.mollieTest'), {value:panel.config})
  Object.defineProperty(globalThis, Symbol.for('rookgoed.idealReady'), {value:panel.refresh})
  panel.server.listen(4497,'127.0.0.1')
}
