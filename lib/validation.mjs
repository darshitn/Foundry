export class Problem extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
export function check(ok, message, status = 400) {
  if (!ok) throw new Problem(status, message);
}
export function field(value, min, max, name) {
  const trimmed = typeof value === "string" ? value.trim() : undefined;
  check(
    trimmed !== undefined && trimmed.length >= min && trimmed.length <= max,
    name + " must contain " + min + "–" + max + " characters.",
  );
  return trimmed;
}
