// Give each failing browser assertion a source link in GitHub's checks view.
// This monitor leaves Node's default exception handling and exit status intact.
import { relative } from "node:path";

process.on("uncaughtExceptionMonitor", error => {
  const file = relative(process.cwd(), process.argv[1] ?? "");
  if (!/^qa\/[\w-]+\.mjs$/.test(file)) return;
  const line = error.stack?.split(file + ":")[1]?.match(/^\d+/)?.[0] ?? 1;
  const message = String(error.message).slice(0, 600)
    .replaceAll("%", "%25").replaceAll("\r", "%0D").replaceAll("\n", "%0A");
  console.error(`::error file=${file},line=${line}::${message}`);
});
