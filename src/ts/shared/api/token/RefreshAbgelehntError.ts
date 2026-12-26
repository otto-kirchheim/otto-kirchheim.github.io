/** Der Server lehnt das Refresh-Token ab (oder es fehlt): nur dann wird abgemeldet. */
export default class RefreshAbgelehntError extends Error {
  override name = 'RefreshAbgelehntError';
}
