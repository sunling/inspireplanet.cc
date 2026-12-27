// Only restore paths inside the app, including activity query strings and anchors.
export function returnPath(value: string | null): string {
  if (
    !value?.startsWith('/') ||
    /^\/[/\\]/.test(value) ||
    /[\r\n\t]/.test(value)
  )
    return '/cards';
  return value;
}
