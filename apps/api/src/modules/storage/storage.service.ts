import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, resolve, sep } from 'node:path';
import { Inject, Injectable } from '@nestjs/common';
import { ENV, Env } from '../../config/env';

/**
 * Dónde viven los archivos. La base guarda solo los metadatos (tabla files).
 * Conductores: "local" (carpeta en disco, para desarrollo e instalaciones
 * pequeñas) y "memory" (pruebas). El de S3/MinIO llega con los documentos del
 * expediente.
 */
@Injectable()
export class StorageService {
  private readonly memory = new Map<string, Buffer>();
  readonly bucket: string;
  private readonly root: string;

  constructor(@Inject(ENV) private readonly env: Env) {
    this.bucket = env.STORAGE_BUCKET;
    this.root = resolve(env.STORAGE_LOCAL_DIR, env.STORAGE_BUCKET);
  }

  /** Ruta en disco de una llave, sin permitir salir de la carpeta raíz. */
  private pathFor(key: string): string {
    if (!/^[a-z0-9/_.-]+$/i.test(key) || key.includes('..')) throw new Error('Llave de archivo inválida.');
    const full = resolve(this.root, key);
    if (!full.startsWith(this.root + sep)) throw new Error('Llave de archivo inválida.');
    return full;
  }

  async put(key: string, body: Buffer): Promise<void> {
    if (this.env.STORAGE_DRIVER === 'memory') {
      this.memory.set(key, Buffer.from(body));
      return;
    }
    const path = this.pathFor(key);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, body);
  }

  async get(key: string): Promise<Buffer | null> {
    if (this.env.STORAGE_DRIVER === 'memory') return this.memory.get(key) ?? null;
    try {
      return await readFile(this.pathFor(key));
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw err;
    }
  }

  async remove(key: string): Promise<void> {
    if (this.env.STORAGE_DRIVER === 'memory') {
      this.memory.delete(key);
      return;
    }
    await rm(this.pathFor(key), { force: true });
  }
}
