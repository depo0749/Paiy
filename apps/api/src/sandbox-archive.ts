import { normalizeProjectPath } from './project-files.js';

export type SandboxFile = { path: string; content: string };
export type SandboxArchiveFile = { path: string; content: string | Buffer };

function writeOctal(header: Buffer, offset: number, length: number, value: number): void {
  const encoded = value.toString(8).padStart(length - 1, '0') + '\0';
  header.write(encoded, offset, length, 'ascii');
}

export function createTar(files: SandboxArchiveFile[]): Buffer {
  const blocks: Buffer[] = [];
  for (const file of files) {
    if (normalizeProjectPath(file.path) !== file.path) throw new Error('INVALID_TAR_ENTRY_PATH');
    const content = Buffer.isBuffer(file.content) ? file.content : Buffer.from(file.content, 'utf8');
    let name = file.path;
    let prefix = '';
    if (Buffer.byteLength(name, 'utf8') > 100) {
      let splitAt = name.lastIndexOf('/');
      while (splitAt > 0 && (Buffer.byteLength(name.slice(splitAt + 1), 'utf8') > 100 ||
          Buffer.byteLength(name.slice(0, splitAt), 'utf8') > 155)) {
        splitAt = name.lastIndexOf('/', splitAt - 1);
      }
      if (splitAt < 1) throw new Error('PROJECT_FILE_PATH_TOO_LONG_FOR_SANDBOX');
      prefix = name.slice(0, splitAt);
      name = name.slice(splitAt + 1);
    }

    const header = Buffer.alloc(512);
    header.write(name, 0, 100, 'ascii');
    writeOctal(header, 100, 8, 0o444);
    writeOctal(header, 108, 8, 65534);
    writeOctal(header, 116, 8, 65534);
    writeOctal(header, 124, 12, content.length);
    writeOctal(header, 136, 12, 0);
    header.fill(0x20, 148, 156);
    header.write('0', 156, 1, 'ascii');
    header.write('ustar\0', 257, 6, 'ascii');
    header.write('00', 263, 2, 'ascii');
    header.write('paiy', 265, 4, 'ascii');
    header.write('paiy', 297, 4, 'ascii');
    if (prefix) header.write(prefix, 345, 155, 'ascii');
    const checksum = header.reduce((sum, byte) => sum + byte, 0);
    header.write(checksum.toString(8).padStart(6, '0') + '\0 ', 148, 8, 'ascii');
    blocks.push(header, content);
    const remainder = content.length % 512;
    if (remainder) blocks.push(Buffer.alloc(512 - remainder));
  }
  blocks.push(Buffer.alloc(1024));
  return Buffer.concat(blocks);
}

