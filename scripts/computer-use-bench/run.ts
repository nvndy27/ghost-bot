import { homedir } from 'node:os'
import { resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { AntigravityAcpAdapter } from '../../packages/runtime-adapters/antigravity/antigravity-acp.ts'
import { ClaudePlanCliAdapter } from '../../packages/runtime-adapters/claude/claude-plan-cli.ts'
import { openClaudePictures } from '../../packages/runtime-adapters/claude/claude-picture-chat.ts'
import { CodexAppServerAdapter } from '../../packages/runtime-adapters/codex/codex-app-server.ts'
import { openCodexPictures } from '../../packages/runtime-adapters/codex/codex-picture-chat.ts'
import { ModelError, type PictureChat } from '../../packages/computer-use/src/desktop/contracts.ts'
import { findCli } from './find-cli.ts'
import { loadCases, runBench, summarize } from './bench.ts'

const { values } = parseArgs({ options: { cases: { type: 'string' }, provider: { type: 'string' }, model: { type: 'string' }, coords: { type: 'string', default: 'pixel' },
  effort: { type: 'string', default: 'low' }, pilot: { type: 'boolean', default: false }, live: { type: 'boolean', default: false } } })
const { cases: dir, provider, model, effort } = values
const coords = values.coords === 'norm1000' ? 'norm1000' : values.coords === 'pixel' ? 'pixel' : null
if (!dir || !model || !coords || !provider || !['claude', 'codex', 'antigravity'].includes(provider)) {
  console.error('Use: --cases <folder> --provider claude|codex|antigravity --model <id> [--coords pixel|norm1000] [--effort low] [--pilot] [--live]')
  process.exit(1)
}
const cases = (await loadCases(resolve(dir))).filter(c => c.pilot === values.pilot)
if (!values.live) {
  console.log(`Would send ${cases.length} questions with a picture to ${provider} ${model}. Nothing was sent. Add --live to use your plan's quota.`)
  process.exit(0)
}

const home = homedir()
let finish = async () => {}
let open: () => Promise<PictureChat>
if (provider === 'claude') {
  const command = findCli('claude')
  const status = await new ClaudePlanCliAdapter(command, home).connect()
  if (!status.ready) throw new ModelError('signed-out', status.detail)
  const known = status.models.find(m => m.id === model || m.exact === model)
  if (!known) throw new Error(`Your plan offers: ${status.models.map(m => m.id).join(', ')}`)
  open = () => openClaudePictures(command, home, known.exact ?? known.id, known.efforts.includes(effort) ? effort : known.defaultEffort)
} else if (provider === 'codex') {
  const adapter = new CodexAppServerAdapter({ permissionEvidence: { sandboxEnforced: true, approvalEnforced: true, sensitiveActionsEnforced: true, verifiedModes: ['read-only'] } })
  finish = () => adapter.close()
  const known = (await adapter.listModels()).map(m => m.id)
  if (!known.includes(model)) { await finish(); throw new Error(`Your plan offers: ${known.join(', ')}`) }
  open = () => openCodexPictures(adapter, model, effort)
} else {
  const adapter = new AntigravityAcpAdapter(findCli('agy'), true, home)
  finish = () => adapter.disconnect()
  const status = await adapter.connect()
  if (!status.ready) throw new ModelError('signed-out', status.detail)
  if (!status.models.some(m => m.id === model)) { await finish(); throw new Error(`Your plan offers: ${status.models.map(m => m.id).join(', ')}`) }
  open = () => adapter.openPictures(model, effort)
}

const { rows, stopped } = await runBench({ dir: resolve(dir), cases, coords, name: `${provider}-${model}-${effort}`, open,
  onRow: (row, done, total) => console.log(`${String(done).padStart(3)}/${total}  ${row.verdict.padEnd(14)} ${row.ms} ms  ${row.caseId}`) })
await finish()
const s = summarize(rows)
console.log(`\n${provider} ${model}, ${coords}: ${s.hits}/${s.present} right (${Math.round(s.low95 * 100)}–${Math.round(s.high95 * 100)}% likely), ` +
  `"not there" ${s.correctAbsent}/${s.absent}, half within ${(s.medianMs / 1000).toFixed(1)} s${s.slow ? ' (slow)' : ''}. Use for: ${{ click: 'click and type', look: 'look only', off: 'nothing yet' }[s.rating]}.`)
if (stopped) { console.error(`Stopped early: ${stopped}\nThe answers so far are kept; run the same command again to go on.`); process.exit(2) }
