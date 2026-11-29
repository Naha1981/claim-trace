import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { dataPath } from './dataPaths';

const sha = (bytes: Uint8Array | string) => createHash('sha256').update(bytes).digest('hex');

/** Private content-addressed originals, never under the public/static tree. */
export class EvidenceOriginals {
  constructor(private root = dataPath('evidence-originals')) {}
  private filename(org: string, hash: string): string {
    if (!org || !/^[a-f0-9]{64}$/.test(hash)) throw Error('Invalid original evidence identity');
    return path.join(this.root, sha(org), hash);
  }
  put(org: string, expectedHash: string, bytes: Uint8Array): void {
    if (!bytes.length || bytes.length > 5 * 1024 * 1024 || sha(bytes) !== expectedHash) throw Error('Original evidence hash or size mismatch');
    const filename = this.filename(org, expectedHash);
    fs.mkdirSync(path.dirname(filename), { recursive: true, mode: 0o700 });
    let fd: number;
    try { fd = fs.openSync(filename, 'wx', 0o600); }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
      this.read(org, expectedHash); return;
    }
    try { fs.writeFileSync(fd, bytes); fs.fsyncSync(fd); }
    catch (error) { fs.closeSync(fd); fs.rmSync(filename, { force: true }); throw error; }
    fs.closeSync(fd);
  }
  read(org: string, hash: string): Buffer {
    const bytes = fs.readFileSync(this.filename(org, hash));
    if (sha(bytes) !== hash) throw Error('Original evidence integrity check failed');
    return bytes;
  }
}
