import assert from 'node:assert/strict'
import test from 'node:test'
import { errorText } from '../apps/desktop/src/state/userText.ts'

test('errors read as one plain sentence', () => {
  assert.equal(errorText(new Error("Error invoking remote method 'ghost:bots:update': Error: Name is taken"), 'x'), 'Name is taken')
  assert.equal(errorText(new Error("Error invoking remote method 'ghost:x': Error: EACCES: permission denied, open 'C:\\a'"), 'x'), 'Ghost Bot is not allowed to do that here. Check the folder permissions.')
  assert.equal(errorText(new Error('ENOENT: no such file or directory'), 'x'), 'That file or folder no longer exists.')
  assert.equal(errorText(new Error('WORKSPACE_UNAUTHORIZED: Select the folder'), 'x'), 'Select the folder')
  assert.equal(errorText(undefined, 'Could not save.'), 'Could not save.')
  assert.equal(errorText('socket hang up', 'x'), 'The connection was lost. Check the network, then try again.')
})
