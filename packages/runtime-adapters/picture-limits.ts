/** Whether a CLI's own words say the plan has nothing left, so that another provider can be offered. */
export const limitReached = (text: string): boolean =>
  /\b(usage|rate|weekly|session|5-hour|five-hour|opus|sonnet|quota)[ -]?limit|limit (reached|exceeded|will reset)|hit your .{0,30}limit|out of (usage|quota)|quota (exceeded|exhausted)|resource.?exhausted/i.test(text)
