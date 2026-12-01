/** ?from=YYYY-MM-DD&to=YYYY-MM-DD&tz=<minutes from getTimezoneOffset()> → ISO range in the client's own time zone. */
export function rangeFromQuery(sp: URLSearchParams) {
  const tz = Math.max(-840, Math.min(840, Number(sp.get("tz")) || 0));
  const day = (s: string | null, fallback: Date) => {
    const m = s && /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : fallback.toISOString().slice(0, 10);
    return Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)) - 1, Number(m.slice(8, 10)));
  };
  const now = new Date();
  const from = day(sp.get("from"), new Date(now.getTime() - 29 * 86400000)) + tz * 60000;
  const to = day(sp.get("to"), now) + 86400000 + tz * 60000;
  return { from: new Date(from).toISOString(), to: new Date(Math.max(to, from + 86400000)).toISOString() };
}
