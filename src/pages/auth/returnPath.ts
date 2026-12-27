// Only restore paths inside the app, including activity query strings and anchors.
export function returnPath(value: string | null): string {
  if (
    !value?.startsWith('/') ||
    /^\/[/\\]/.test(value) ||
    /[\r\n\t]/.test(value)
  )
    return '/';
  // Older sign-ins may have saved the hidden cards page as their default.
  const path = new URL(value, 'https://inspireplanet.cc').pathname;
  return /^\/cards\/*$/i.test(path) ? '/' : value;
}
