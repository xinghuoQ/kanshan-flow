import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { ExperienceNoteRecord } from './types';

export interface ExperienceNoteStore {
  readonly storageMode: 'file_persistent' | 'tmpdir_fallback';
  readonly storeFilePath: string;
  findByIdempotencyKey(key: string): Promise<ExperienceNoteRecord | null>;
  findByReaderToken(token: string): Promise<ExperienceNoteRecord | null>;
  findByRespondentToken(token: string): Promise<ExperienceNoteRecord | null>;
  findByPublicId(publicId: string): Promise<ExperienceNoteRecord | null>;
  listPublicConfirmed(): Promise<ExperienceNoteRecord[]>;
  saveRecord(record: ExperienceNoteRecord): Promise<ExperienceNoteRecord>;
  mutateRecord(
    id: string,
    mutator: (current: ExperienceNoteRecord) => ExperienceNoteRecord
  ): Promise<ExperienceNoteRecord | null>;
}

interface PersistedEnvelope {
  schemaVersion: 1;
  updatedAt: string;
  records: ExperienceNoteRecord[];
}

function tryInitWritableDir(dirPath: string): boolean {
  try {
    if (!fs.existsSync(dirPath)) {
      fs.mkdirSync(dirPath, { recursive: true });
    }
    const probe = path.join(dirPath, `.probe-${process.pid}-${Date.now()}`);
    fs.writeFileSync(probe, 'ok', 'utf-8');
    fs.unlinkSync(probe);
    return true;
  } catch {
    return false;
  }
}

function resolveStoreLocation(): {
  filePath: string;
  mode: 'file_persistent' | 'tmpdir_fallback';
} {
  const envDir = process.env.EXPERIENCE_NOTES_DATA_DIR?.trim();
  const preferredDir =
    envDir || path.join(process.cwd(), 'data', 'runtime', 'experience-notes');

  if (tryInitWritableDir(preferredDir)) {
    return {
      filePath: path.join(preferredDir, 'notes-store.json'),
      mode: 'file_persistent',
    };
  }

  const tmpDir = path.join(os.tmpdir(), 'kanshan-experience-notes-store');
  tryInitWritableDir(tmpDir);
  return {
    filePath: path.join(tmpDir, 'notes-store.json'),
    mode: 'tmpdir_fallback',
  };
}

/**
 * Restart-safe, atomic JSON-backed persistent store stored outside `.cache/`
 * so public retrieval cache never mixes with participant records.
 * Uses a serialized write queue + write-temp-and-rename for durability.
 */
export class FileBackedNoteStore implements ExperienceNoteStore {
  readonly storageMode: 'file_persistent' | 'tmpdir_fallback';
  readonly storeFilePath: string;
  private writeChain: Promise<unknown> = Promise.resolve();

  constructor(customDir?: string) {
    if (customDir) {
      tryInitWritableDir(customDir);
      this.storeFilePath = path.join(customDir, 'notes-store.json');
      this.storageMode = 'file_persistent';
    } else {
      const resolved = resolveStoreLocation();
      this.storeFilePath = resolved.filePath;
      this.storageMode = resolved.mode;
    }
  }

  private readAllFromDisk(): ExperienceNoteRecord[] {
    if (!fs.existsSync(this.storeFilePath)) {
      return [];
    }
    try {
      const raw = fs.readFileSync(this.storeFilePath, 'utf-8');
      const parsed = JSON.parse(raw) as PersistedEnvelope;
      return Array.isArray(parsed.records) ? parsed.records : [];
    } catch {
      return [];
    }
  }

  private writeAllToDiskAtomic(records: ExperienceNoteRecord[]): void {
    const dir = path.dirname(this.storeFilePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    const envelope: PersistedEnvelope = {
      schemaVersion: 1,
      updatedAt: new Date().toISOString(),
      records,
    };
    const tmpFile = `${this.storeFilePath}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmpFile, JSON.stringify(envelope, null, 2), 'utf-8');
    fs.renameSync(tmpFile, this.storeFilePath);
  }

  private enqueue<T>(task: () => T): Promise<T> {
    const next = this.writeChain.then(task, task);
    this.writeChain = next.then(
      () => undefined,
      () => undefined
    );
    return next;
  }

  async findByIdempotencyKey(key: string): Promise<ExperienceNoteRecord | null> {
    const clean = key.trim();
    if (!clean) return null;
    return this.enqueue(() => {
      const records = this.readAllFromDisk();
      return records.find((r) => r.idempotencyKey === clean) ?? null;
    });
  }

  async findByReaderToken(token: string): Promise<ExperienceNoteRecord | null> {
    const clean = token.trim();
    if (!clean) return null;
    return this.enqueue(() => {
      const records = this.readAllFromDisk();
      return records.find((r) => r.readerToken === clean) ?? null;
    });
  }

  async findByRespondentToken(token: string): Promise<ExperienceNoteRecord | null> {
    const clean = token.trim();
    if (!clean) return null;
    return this.enqueue(() => {
      const records = this.readAllFromDisk();
      return records.find((r) => r.respondentToken === clean) ?? null;
    });
  }

  async findByPublicId(publicId: string): Promise<ExperienceNoteRecord | null> {
    const clean = publicId.trim();
    if (!clean) return null;
    return this.enqueue(() => {
      const records = this.readAllFromDisk();
      return records.find((r) => r.publicId === clean) ?? null;
    });
  }

  async listPublicConfirmed(): Promise<ExperienceNoteRecord[]> {
    return this.enqueue(() => {
      const records = this.readAllFromDisk();
      return records.filter(
        (r) => r.status === 'confirmed' && r.visibility === 'public_case'
      );
    });
  }

  async saveRecord(record: ExperienceNoteRecord): Promise<ExperienceNoteRecord> {
    return this.enqueue(() => {
      const records = this.readAllFromDisk();
      const idx = records.findIndex((r) => r.id === record.id);
      const next =
        idx >= 0
          ? records.map((r, i) => (i === idx ? record : r))
          : [record, ...records];
      this.writeAllToDiskAtomic(next);
      return record;
    });
  }

  async mutateRecord(
    id: string,
    mutator: (current: ExperienceNoteRecord) => ExperienceNoteRecord
  ): Promise<ExperienceNoteRecord | null> {
    return this.enqueue(() => {
      const records = this.readAllFromDisk();
      const idx = records.findIndex((r) => r.id === id);
      if (idx < 0) return null;
      const updated = mutator(records[idx]);
      const next = records.map((r, i) => (i === idx ? updated : r));
      this.writeAllToDiskAtomic(next);
      return updated;
    });
  }
}

const globalForStore = globalThis as typeof globalThis & {
  __kanshanExperienceNoteStore?: ExperienceNoteStore;
};

export function getExperienceNoteStore(): ExperienceNoteStore {
  if (!globalForStore.__kanshanExperienceNoteStore) {
    globalForStore.__kanshanExperienceNoteStore = new FileBackedNoteStore();
  }
  return globalForStore.__kanshanExperienceNoteStore;
}

export function setExperienceNoteStoreForTesting(
  store: ExperienceNoteStore | null
): void {
  globalForStore.__kanshanExperienceNoteStore = store ?? undefined;
}
