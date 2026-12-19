import type { ConfigService } from '@nestjs/config';
import { copyFile, mkdtemp, readFile, rm } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';
import { LabStorageService } from './lab-storage.service';

describe('LabStorageService', () => {
  let folder: string;
  let storage: LabStorageService;

  beforeEach(async () => {
    folder = await mkdtemp(join(tmpdir(), 'lab-spec-'));
    const env: Record<string, string> = {
      LAB_FILES_DIR: folder,
      AI_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('base64'),
    };
    storage = new LabStorageService({
      get: (key: string) => env[key],
    } as unknown as ConfigService);
  });
  afterEach(() => rm(folder, { recursive: true, force: true }));

  it('keeps data unreadable on the disk and gives it back', async () => {
    const name = await storage.put(Buffer.from('Айгүл;900101300123'));
    expect((await readFile(join(folder, name))).includes('900101')).toBe(false);
    expect((await storage.get(name)).toString()).toBe('Айгүл;900101300123');
  });

  it('refuses a file put in place of another one', async () => {
    const [mine, other] = [
      await storage.putJson({ a: 1 }),
      await storage.putJson({ b: 2 }),
    ];
    await copyFile(join(folder, other), join(folder, mine));
    await expect(storage.get(mine)).rejects.toThrow();
  });

  it('takes no paths for a name, and a removed file is gone', async () => {
    await expect(storage.get('../../.env')).rejects.toThrow('LAB_FILE_GONE');
    const name = await storage.put(Buffer.from('x'));
    await storage.remove(name, null);
    await expect(storage.get(name)).rejects.toThrow('LAB_FILE_GONE');
  });
});
