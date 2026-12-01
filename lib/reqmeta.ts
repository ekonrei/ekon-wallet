/** Who is making the request, for the signing audit trail. */
export function reqMeta(h: Headers) {
  const ip = (h.get("x-forwarded-for") || h.get("x-real-ip") || "").split(",")[0].trim() || null;
  const ua = (h.get("user-agent") || "").slice(0, 300) || null;
  return { ip, ua };
}
