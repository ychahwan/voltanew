/** Keep the expanded desktop navigation compact while retaining a clear icon rail. */
export function desktopSidebarWidthClass(collapsed: boolean): string {
  return collapsed ? "w-16" : "w-60";
}

/** Standard centered content width, shared by full-width operational pages. */
export const appPageContainerClass = "mx-auto w-full max-w-[1600px] space-y-6";
