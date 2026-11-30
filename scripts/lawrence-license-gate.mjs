import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const bannedLicense =
  /(?:AGPL|BUSL|Business\s+Source|SSPL|Commons[\s-]?Clause|CC-BY-NC|noncommercial|non-commercial)/i;
export function inspectLicenses(
  lock,
  readPackage = (file) => JSON.parse(fs.readFileSync(file, "utf8")),
) {
  const banned = [],
    unknown = [];
  let scanned = 0;
  for (const [location, entry] of Object.entries(lock.packages || {})) {
    if (!location) continue;
    scanned++;
    let license = entry.license;
    if (!license) {
      try {
        const manifest = readPackage(path.join(location, "package.json"));
        license =
          manifest.license ||
          manifest.licenses?.map((item) => item.type).join(" OR ");
      } catch {
        /* Unknown must be reported, never treated as permissive. */
      }
    }
    const text =
      typeof license === "object"
        ? String(license.type || "")
        : String(license || "");
    if (bannedLicense.test(text))
      banned.push({ package: location, license: text });
    if (!text || /UNKNOWN|UNLICENSED|SEE LICENSE/i.test(text))
      unknown.push({ package: location, license: text || "UNKNOWN" });
  }
  return {
    scanned,
    banned,
    unknown,
    pass:
      scanned > 0 &&
      banned.length === 0 &&
      (!process.argv.includes("--strict") || unknown.length === 0),
    scope:
      "Locked installed dependency metadata; unknown licences are reported and block --strict release mode. This is not legal advice.",
  };
}
if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const result = inspectLicenses(
    JSON.parse(fs.readFileSync("package-lock.json", "utf8")),
  );
  fs.mkdirSync(".data/lawrence-acceptance", { recursive: true });
  fs.writeFileSync(
    ".data/lawrence-acceptance/licenses.json",
    JSON.stringify(result, null, 2),
  );
  console.log(JSON.stringify(result, null, 2));
  if (!result.pass) process.exitCode = 1;
}
