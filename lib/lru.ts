/** Keep an in-memory Map from growing forever (12-05): drop the oldest entries past `max`. */
export function cap<K, V>(m: Map<K, V>, max: number) {
  while (m.size > max) { const k = m.keys().next().value as K; m.delete(k); }
}
