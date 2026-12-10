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
  check(
    typeof value === "string" &&
      value.trim().length >= min &&
      value.trim().length <= max,
    name + " must contain " + min + "–" + max + " characters.",
  );
  return value.trim();
}
