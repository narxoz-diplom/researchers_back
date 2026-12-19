import {
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  createCipheriv,
  createDecipheriv,
  hkdfSync,
  randomBytes,
  randomUUID,
} from 'crypto';
import { mkdir, readdir, readFile, rm, stat, writeFile } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';
import { ErrorCode } from '../../common/errors/error-codes';

const KEY_SHAPE = /^[0-9a-f-]{36}$/;

/**
 * Users' files and results, each encrypted with AES-256-GCM under a random name.
 * They live outside the database, so they are in no backup and a deleted file is gone.
 */
@Injectable()
export class LabStorageService {
  private readonly logger = new Logger(LabStorageService.name);

  constructor(private readonly config: ConfigService) {}

  async put(data: Buffer): Promise<string> {
    const name = randomUUID();
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.key(), iv);
    // The name is signed too: one file cannot be put in place of another.
    cipher.setAAD(Buffer.from(name));
    const body = Buffer.concat([cipher.update(data), cipher.final()]);
    await mkdir(this.folder(), { recursive: true, mode: 0o700 });
    await writeFile(
      join(this.folder(), name),
      Buffer.concat([iv, cipher.getAuthTag(), body]),
      { mode: 0o600, flag: 'wx' },
    );
    return name;
  }

  putJson(value: unknown): Promise<string> {
    return this.put(Buffer.from(JSON.stringify(value)));
  }

  async get(name: string): Promise<Buffer> {
    let raw: Buffer;
    try {
      raw = await readFile(this.path(name));
    } catch {
      throw new NotFoundException(ErrorCode.LAB_FILE_GONE);
    }
    const decipher = createDecipheriv(
      'aes-256-gcm',
      this.key(),
      raw.subarray(0, 12),
    );
    decipher.setAAD(Buffer.from(name));
    decipher.setAuthTag(raw.subarray(12, 28));
    return Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]);
  }

  async getJson<T>(name: string): Promise<T> {
    return JSON.parse((await this.get(name)).toString()) as T;
  }

  async remove(...names: (string | null | undefined)[]): Promise<void> {
    for (const name of names) {
      if (name) await rm(this.path(name), { force: true });
    }
  }

  /** Names written more than an hour ago, for the clean-up of what nothing refers to. */
  async listSettled(): Promise<string[]> {
    const names = (await readdir(this.folder()).catch(() => [])).filter(
      (name) => KEY_SHAPE.test(name),
    );
    const border = Date.now() - 3_600_000;
    const old: string[] = [];
    for (const name of names) {
      const info = await stat(this.path(name)).catch(() => null);
      if (info && info.mtimeMs < border) old.push(name);
    }
    return old;
  }

  async usedBytes(): Promise<number> {
    let total = 0;
    for (const name of await readdir(this.folder()).catch(() => [])) {
      total +=
        (await stat(join(this.folder(), name)).catch(() => null))?.size ?? 0;
    }
    return total;
  }

  private path(name: string): string {
    if (!KEY_SHAPE.test(name)) {
      throw new NotFoundException(ErrorCode.LAB_FILE_GONE);
    }
    return join(this.folder(), name);
  }

  private folder(): string {
    return (
      this.config.get<string>('LAB_FILES_DIR')?.trim() ||
      join(tmpdir(), 'researchers-lab-files')
    );
  }

  private key(): Buffer {
    const secret = Buffer.from(
      this.config.get<string>('AI_ENCRYPTION_KEY')?.trim() ?? '',
      'base64',
    );
    if (secret.length !== 32) {
      this.logger.error('AI_ENCRYPTION_KEY is not set: files cannot be kept');
      throw new ServiceUnavailableException(ErrorCode.LAB_UNAVAILABLE);
    }
    return Buffer.from(hkdfSync('sha256', secret, '', 'data-lab-files', 32));
  }
}
