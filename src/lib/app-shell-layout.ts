/** Keep the expanded desktop navigation compact while retaining a clear icon rail. */
export function desktopSidebarWidthClass(collapsed: boolean): string {
  return collapsed ? "w-16" : "w-60";
}
