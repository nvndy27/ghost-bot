import assert from 'node:assert/strict'
import test from 'node:test'
import { AppSettingsPatchSchema } from '../packages/shared-types/ipc.ts'

test('a settings patch holds only what was changed', () => {
  for (const patch of [
    { personalization: { responseStyle: 'concise' } },
    { personalization: { defaultInstructions: 'Trả lời ngắn' } },
    { general: { launchBehavior: 'new-session' } },
    { permissions: {} },
    { privacy: { retentionDays: 7 } },
    { appearance: { theme: 'dark' }, memory: { enabled: false }, knowledge: {}, mcp: {} },
  ]) assert.deepEqual(AppSettingsPatchSchema.parse(patch), patch)
})

test('a settings patch still refuses values out of bounds', () => {
  for (const patch of [
    { personalization: { responseStyle: 'loud' } },
    { personalization: { defaultInstructions: 'x'.repeat(2001) } },
    { general: { launchBehavior: 'never' } },
    { permissions: { defaultPermissionMode: 'full-access' } },
    { privacy: { retentionDays: 0 } },
    { unknown: {} },
  ]) assert.equal(AppSettingsPatchSchema.safeParse(patch).success, false, JSON.stringify(patch).slice(0, 60))
})
