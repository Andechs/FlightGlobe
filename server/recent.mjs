/** Liegt die Recherche weniger als drei Monate zurück? */
export function isRecent(retrieved, now = new Date()) {
  const expiry = new Date(retrieved);
  expiry.setMonth(expiry.getMonth() + 3);
  return expiry > now;
}
