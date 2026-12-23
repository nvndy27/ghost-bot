import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import {
  activeAccountEnv, describeIdentity, programAccountEnv, readAccounts, writeAccounts,
} from '../packages/shared-types/accounts.ts'
import { claudeEnv } from '../packages/runtime-adapters/claude/claude-plan-cli.ts'

const empty = { active: null, added: [] }

test('an added account gets its own home; the usual sign-in gets nothing added', async t => {
  const root = await mkdtemp(join(tmpdir(), 'ghost-accounts-'))
  const before = process.env.GHOST_BOT_ACCOUNTS_DIR
  t.after(async () => {
    if (before === undefined) delete process.env.GHOST_BOT_ACCOUNTS_DIR
    else process.env.GHOST_BOT_ACCOUNTS_DIR = before
    await rm(root, { recursive: true, force: true })
  })
  process.env.GHOST_BOT_ACCOUNTS_DIR = root
  assert.deepEqual(activeAccountEnv('claude'), {})

  const added = [{ id: '0a1b2c3d', label: 'Work' }]
  writeAccounts(root, { codex: { active: '0a1b2c3d', added }, claude: { active: '0a1b2c3d', added }, antigravity: { active: null, added } })
  assert.deepEqual(activeAccountEnv('codex'), { CODEX_HOME: join(root, 'codex', '0a1b2c3d') })
  assert.deepEqual(activeAccountEnv('antigravity'), {})
  assert.equal(claudeEnv(join(root, 'claude'), root).CLAUDE_CONFIG_DIR, join(root, 'claude', '0a1b2c3d'))
  assert.deepEqual(programAccountEnv('C:\\tools\\claude.exe'), { CLAUDE_CONFIG_DIR: join(root, 'claude', '0a1b2c3d') })
  assert.deepEqual(programAccountEnv('/usr/bin/bash'), {})
})

test('a damaged or hostile list falls back to the usual sign-in', async t => {
  const root = await mkdtemp(join(tmpdir(), 'ghost-accounts-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  await writeFile(join(root, 'accounts.json'), 'not json')
  assert.deepEqual(readAccounts(root).claude, empty)
  await writeFile(join(root, 'accounts.json'), JSON.stringify({ claude: { active: '../..', added: [{ id: '../..', label: 'x' }] } }))
  assert.deepEqual(readAccounts(root).claude, empty)
})

test('each CLI report becomes "email · plan", and a signed-out one nothing', () => {
  assert.equal(describeIdentity('claude', '{"loggedIn":true,"email":"a@b.co","subscriptionType":"pro"}'), 'a@b.co · Claude Pro')
  assert.equal(describeIdentity('claude', '{"loggedIn":false}'), null)
  assert.equal(describeIdentity('codex', '{"account":{"type":"chatgpt","email":"a@b.co","planType":"free"}}'), 'a@b.co · ChatGPT free')
  assert.equal(describeIdentity('codex', '{"account":null}'), null)
  assert.equal(describeIdentity('antigravity', 'Signed in as a@b.co (Google OAuth).'), 'a@b.co')
  assert.equal(describeIdentity('antigravity', 'Error: not signed in'), null)
})
