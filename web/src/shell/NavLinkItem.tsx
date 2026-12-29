/** Is this menu item the page being shown? Path and query both count ("/requests?view=mine"). */
export function isHere(to: string, pathname: string, search: string): boolean {
  const [path, query = ""] = to.split("?");
  if (query) return pathname === path && new URLSearchParams(search).toString() === new URLSearchParams(query).toString();
  if (path === "/") return pathname === "/";
  return (pathname === path || pathname.startsWith(path + "/")) && !new URLSearchParams(search).get("view");
}
