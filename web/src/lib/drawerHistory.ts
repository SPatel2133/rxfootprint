/**
 * Lets the browser's Back button close the drawer. Opening adds a history entry
 * marked as the drawer's. Closing goes back over that entry, so Back never has to
 * be pressed twice. A drawer opened from a link has no such entry of its own.
 *
 * Next.js wraps pushState and keeps its router in step with it.
 */
const MARK = { rxDrawer: true };

/** The browser is on a history entry that the drawer added. */
export const onDrawerEntry = (): boolean => window.history.state?.rxDrawer === true;

export const pushDrawerEntry = (url = window.location.href) => window.history.pushState({ ...MARK }, "", url);

/** Changes the address and keeps the mark, if there is one. */
export const replaceUrl = (url: string) => window.history.replaceState(onDrawerEntry() ? { ...MARK } : null, "", url);

/** False when there is no entry to go back over. Then the caller must close the drawer itself. */
export function leaveDrawerEntry(): boolean {
  if (!onDrawerEntry()) return false;
  window.history.back(); // the popstate that follows closes the drawer
  return true;
}
