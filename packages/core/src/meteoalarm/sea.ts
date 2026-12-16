export function isSea(code: string): boolean {
  return /^[A-Z]{2}8\d\d$/.test(code) && !/^AT80[1-4]$/.test(code);
}
