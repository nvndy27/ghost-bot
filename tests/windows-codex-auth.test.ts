import assert from 'node:assert/strict'
import { test } from 'node:test'
import { verifiedCodexBrowserLogin, WindowsCodexAuth, windowsCodexAuthEnvironment, windowsCodexCredentialConfig } from '../packages/runtime-adapters/codex/windows-codex-auth.ts'

const loginId = '2521cc96-afbc-4a9a-aa46-18cf55d148fb'
const makeUrl = (origin: string, callback = 'http://localhost:1455/auth/callback') =>
  origin + '/oauth/authorize?redirect_uri=' + encodeURIComponent(callback)
const valid = { type: 'chatgpt', loginId, authUrl: makeUrl('https://auth.openai.com') }

test('allow only official HTTPS ChatGPT login with a local callback', () => {
  assert.deepEqual(verifiedCodexBrowserLogin(valid), { loginId, authUrl: valid.authUrl })
  for (const authUrl of [
    makeUrl('https://auth.openai.com.example.org'), makeUrl('http://auth.openai.com'),
    makeUrl('https://somebody@auth.openai.com'),
    makeUrl('https://auth.openai.com', 'http://127.0.0.1.example.org:1455/auth/callback'),
    makeUrl('https://auth.openai.com', 'http://localhost:1455/unexpected'),
  ]) assert.throws(() => verifiedCodexBrowserLogin({ ...valid, authUrl }))
  assert.throws(() => verifiedCodexBrowserLogin({ ...valid, type: 'apiKey' }))
})

test('account scope rejects API-key status and never exposes email, login tokens or turn methods', async () => {
  const requests: string[] = []
  const rpc = {
    async request<T>(method: string) {
      requests.push(method)
      return (method === 'account/read'
        ? { account: { type: 'apiKey', email: 'private@example.invalid' }, requiresOpenaiAuth: true }
        : valid) as T
    },
    async close() {},
  }
  const client = new WindowsCodexAuth(rpc)
  assert.deepEqual(await client.read(), { state: 'unsupported-account', requiresOpenaiAuth: true })
  assert.deepEqual(await client.beginBrowserLogin(), { loginId, authUrl: valid.authUrl })
  await assert.rejects(client.beginBrowserLogin(), /already pending/)
  await client.cancelBrowserLogin()
  assert.deepEqual(requests, ['account/read', 'account/login/start', 'account/login/cancel'])
  assert.equal(Object.hasOwn(client, 'run'), false)
})

test('Codex child environment only uses dedicated profile and system paths', () => {
  const env = windowsCodexAuthEnvironment('C:\\isolated', 'C:\\Windows')
  assert.equal(env.CODEX_HOME, env.USERPROFILE)
  for (const name of ['OPENAI_API_KEY', 'CODEX_API_KEY', 'GHOST_BOT_DAEMON_TOKEN', 'HTTPS_PROXY']) {
    assert.equal(Object.hasOwn(env, name), false)
  }
})


test('windows review pins encrypted credentials with no plaintext fallback', () => {
  assert(windowsCodexCredentialConfig.includes('features.secret_auth_storage=true'))
  assert(windowsCodexCredentialConfig.includes('cli_auth_credentials_store="keyring"'))
  assert(windowsCodexCredentialConfig.includes('forced_login_method="chatgpt"'))
})

test('browser failure is reported only for the active login and without the raw error', async () => {
  const rpc = {
    async request<T>() { return valid as T },
    async close() {},
  }
  const client = new WindowsCodexAuth(rpc)
  const rawError = 'private text returned by provider'
  await client.beginBrowserLogin()
  client.observeBrowserLogin({ method: 'account/login/completed',
    params: { loginId: 'stale-login', success: false, error: rawError } })
  assert.equal(client.browserLoginFailed, false)
  client.observeBrowserLogin({ method: 'account/login/completed',
    params: { loginId, success: false, error: rawError } })
  assert.equal(client.browserLoginFailed, true)
  assert.equal(JSON.stringify(client).includes(rawError), false)
  await client.cancelBrowserLogin()
  await client.beginBrowserLogin()
  assert.equal(client.browserLoginFailed, false)
  client.observeBrowserLogin({ method: 'account/login/completed', params: { loginId, success: true } })
  assert.equal(client.browserLoginFailed, false)
})
