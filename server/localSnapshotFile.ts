import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

/** Single-file publication on the tested Linux filesystem, NOT a domain
 * transaction, interprocess lock, trusted backup or power-loss guarantee.
 * Post-publication errors are explicitly uncertain: never roll back blindly.
 */
export function writeLocalSnapshot(filename: string, text: string, createOnly = false): void {
  let fd: number | undefined; let directory: number | undefined;
  let staged = false; let publishing = false;
  const parent = path.dirname(filename);
  const temp = path.join(parent, `.ct-core-${randomUUID()}.tmp`);
  try {
    fs.mkdirSync(parent, { recursive: true, mode: 0o700 });
    // Refuse known unsafe destinations. This is not a lock against parent swaps.
    if (!fs.lstatSync(parent).isDirectory()) throw Error();
    try {
      const target = fs.lstatSync(filename);
      if (!target.isFile() || createOnly) throw Error();
    } catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
    directory = fs.openSync(parent, fs.constants.O_RDONLY | fs.constants.O_DIRECTORY | fs.constants.O_NOFOLLOW);
    fd = fs.openSync(temp, 'wx', 0o600); staged = true;
    fs.writeFileSync(fd, text, 'utf8');
    fs.fsyncSync(fd);
    const closing = fd; fd = undefined; fs.closeSync(closing);
    publishing = true;
    if (createOnly) {
      // link is exclusive at the destination; rename would overwrite a racer.
      fs.linkSync(temp, filename);
      fs.unlinkSync(temp); staged = false;
    } else {
      fs.renameSync(temp, filename); staged = false;
    }
    fs.fsyncSync(directory);
    const closingDirectory = directory; directory = undefined; fs.closeSync(closingDirectory);
  } catch {
    throw Error(publishing
      ? 'LOCAL_STATE_COMMIT_UNCERTAIN: snapshot publication attempted but completion could not be confirmed; inspect before retry'
      : 'LOCAL_STATE_WRITE_FAILED: snapshot publication failed; previous destination was not replaced');
  } finally {
    if (fd !== undefined) { try { fs.closeSync(fd); } catch { /* preserve original failure */ } }
    if (directory !== undefined) { try { fs.closeSync(directory); } catch { /* preserve original failure */ } }
    // Never remove an unrelated path after a failed exclusive staging open.
    if (staged) { try { fs.unlinkSync(temp); } catch { /* orphan .tmp is not recovery state */ } }
  }
}
