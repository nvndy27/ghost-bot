// A private task is a child of its run, so cancelling it is stored as "stopped_by_parent".
export const taskStatusLabel = (status: string) => status === 'stopped_by_parent' ? 'cancelled' : status.replaceAll('_', ' ')
