/** Why adding a worktree, a clone or a project failed, in words the person can act on. */
export type NewKind = 'worktree' | 'open' | 'clone' | 'project'

export function createError(kind: NewKind, message: string): string {
  if (/not allowed to do that here|permission denied|EACCES|EPERM/i.test(message)) return 'Ghost Bot cannot write in that folder. Choose another place.'
  if (/spawn git|git.*(not found|ENOENT)|is not recognized/i.test(message)) return 'Git is not installed on this computer. Install Git, then try again.'
  if (kind === 'clone') return /address/i.test(message) ? 'Paste a GitHub link such as https://github.com/owner/repo.'
    : /already exists and is not an empty/i.test(message) ? 'A folder with that name already has files in it. Choose another place.'
    : 'Could not download. Check the link, your connection, and that you are allowed to see the repository.'
  if (kind !== 'worktree') {
    if (/already (registered|added|a project)|another project/i.test(message)) return 'That folder is already a project in Ghost Bot.'
    if (/exist/i.test(message)) return 'A folder with that name is already there. Choose another name.'
    if (/invalid|regex|could not do that/i.test(message)) return projectNameProblem('') ?? ''
    return message ? `Could not create the project: ${message}` : 'Could not create the project.'
  }
  if (/already (checked out|used by worktree)/i.test(message)) return 'That branch is already open in another folder.'
  if (/not a valid (branch|ref) ?name|check-ref-format/i.test(message)) return BRANCH_RULE
  if (/already exists/i.test(message)) return 'The folder for this branch already exists beside the project.'
  return 'Could not create the worktree. Check that the branch and its folder are not already in use.'
}

const BRANCH_RULE = 'That is not a valid branch name. Spaces and characters such as ~ ^ : ? * [ \\ are not allowed.'

/** Git's own rules for a branch name (git check-ref-format), checked while typing. Empty is not a problem yet. */
export function branchNameProblem(name: string): string | null {
  const value = name.trim()
  if (!value) return null
  if (/[\s~^:?*[\\\x00-\x1f\x7f]/.test(value) || value.includes('..') || value.includes('@{') || value === '@'
    || /^[-/.]|[/.]$|\/\/|\.lock$|\/\./.test(value) || /\.lock\//.test(value)) return BRANCH_RULE
  return null
}

/** The names the main process accepts for a new project folder. Empty asks for one. */
export function projectNameProblem(name: string): string | null {
  return /^[\p{L}\p{N}_][\p{L}\p{N}_ .-]{0,63}$/u.test(name.trim()) ? null
    : 'Use 1 to 64 letters, numbers, spaces, dots, dashes or underscores, starting with a letter, number or underscore.'
}
