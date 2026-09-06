// Shared by the build transform and lookup. Source dictionaries and callers keep
// readable English keys; only shipped dictionaries use the compact form.
export function localeMessageKey(key: string): string {
  if (key.length < 18) return key;
  let first = 2166136261;
  let second = 5381;
  for (let index = 0; index < key.length; index++) {
    const character = key.charCodeAt(index);
    first = Math.imul(first ^ character, 16777619);
    second = Math.imul(second, 33) ^ character;
  }
  return `@${(first >>> 0).toString(36)}:${(second >>> 0).toString(36)}`;
}
