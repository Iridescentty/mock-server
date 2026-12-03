export function isSharePath(pathname: string) {
  return /^\/docs\/share(\/|$)/.test(pathname);
}
