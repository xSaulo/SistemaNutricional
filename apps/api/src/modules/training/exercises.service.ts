import { HttpStatus, Injectable } from '@nestjs/common';
import {
  ERROR_CODES,
  Exercise,
  type ExerciseDifficulty,
  EXERCISE_IMAGE_MAX_BYTES,
  EXERCISE_MEDIA_MAX,
  ExerciseInput,
  ExerciseListQuery,
  ExerciseMedia,
  ExerciseUpdate,
  ExerciseVideoInput,
  type BodyRegion,
  MuscleGroup,
  Page,
  youTubeVideoId,
  youTubeWatchUrl,
} from '@sn/shared';
import { and, asc, eq, inArray, isNull, or, sql } from 'drizzle-orm';
import type { Actor } from '../../common/context/request-context';
import { ApiError } from '../../common/http/api-error';
import { DatabaseService } from '../../database/database.service';
import { exerciseMedia, exerciseMuscleGroups, exercises, muscleGroups } from '../../database/schema';
import { FilesService } from '../storage/files.service';
import { sniffImage } from '../storage/sniff';

type ExerciseRow = typeof exercises.$inferSelect;
type MediaRow = typeof exerciseMedia.$inferSelect;

const invalid = (message: string, fields?: Record<string, string>) => new ApiError(HttpStatus.BAD_REQUEST, ERROR_CODES.VALIDATION_FAILED, message, fields);

function encodeCursor(r: Pick<ExerciseRow, 'searchText' | 'id'>): string {
  return Buffer.from(JSON.stringify([r.searchText, r.id])).toString('base64url');
}

/** El mismo orden que `ORDER BY search_text, id`. */
function compareKey(a: Pick<ExerciseRow, 'searchText' | 'id'>, b: Pick<ExerciseRow, 'searchText' | 'id'>): number {
  const x = a.searchText ?? '';
  const y = b.searchText ?? '';
  if (x !== y) return x < y ? -1 : 1;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

function decodeCursor(cursor: string): [string, string] | null {
  try {
    const v = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
    if (Array.isArray(v) && v.length === 2 && typeof v[0] === 'string' && typeof v[1] === 'string' && /^[0-9a-f-]{36}$/i.test(v[1])) {
      return v as [string, string];
    }
  } catch {
    // cursor dañado
  }
  return null;
}

function likePattern(q: string): string {
  return `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}

/** Ruta de la API que entrega una imagen de ejercicio (miembros y portal). */
export const exerciseImagePath = (mediaId: string) => `/api/exercise-media/${mediaId}/file`;

/** Lo que una rutina necesita de cada ejercicio al guardar y al leer. */
export interface ExerciseForRoutine {
  id: string;
  name: string;
  isActive: boolean;
  primaryMuscle: string | null;
  instructions: string | null;
}

/**
 * Biblioteca de ejercicios. La plataforma trae una biblioteca que nadie edita
 * (D63); cada organización agrega sus propios ejercicios y puede ponerle
 * imágenes y videos de YouTube a cualquier ejercicio que ve. Las imágenes y
 * los videos de una organización no los ven las demás.
 */
@Injectable()
export class ExercisesService {
  constructor(
    private readonly db: DatabaseService,
    private readonly files: FilesService,
  ) {}

  // ---------------------------------------------------------------------------
  // Grupos musculares
  // ---------------------------------------------------------------------------

  async muscleGroups(): Promise<MuscleGroup[]> {
    const rows = await this.db.tx().select().from(muscleGroups).orderBy(asc(muscleGroups.sortOrder), asc(muscleGroups.name));
    return rows.map((r) => ({ id: r.id, code: r.code, name: r.name, bodyRegion: (r.bodyRegion as BodyRegion | null) ?? null }));
  }

  // ---------------------------------------------------------------------------
  // Lectura
  // ---------------------------------------------------------------------------

  private visible(orgId: string) {
    return or(isNull(exercises.organizationId), eq(exercises.organizationId, orgId))!;
  }

  /** Imágenes y videos que la organización ve de estos ejercicios (los suyos), en una consulta. */
  async mediaOf(orgId: string, exerciseIds: readonly string[]): Promise<Map<string, ExerciseMedia[]>> {
    const map = new Map<string, ExerciseMedia[]>();
    const ids = [...new Set(exerciseIds)];
    if (!ids.length) return map;
    const rows = await this.db
      .tx()
      .select()
      .from(exerciseMedia)
      .where(and(eq(exerciseMedia.organizationId, orgId), inArray(exerciseMedia.exerciseId, ids)))
      .orderBy(asc(exerciseMedia.exerciseId), asc(exerciseMedia.sortOrder), asc(exerciseMedia.createdAt));
    for (const r of rows) {
      const list = map.get(r.exerciseId) ?? [];
      list.push(this.toMedia(r, orgId));
      map.set(r.exerciseId, list);
    }
    return map;
  }

  private toMedia(r: MediaRow, orgId: string): ExerciseMedia {
    const youTubeId = r.kind === 'video' && r.url ? youTubeVideoId(r.url) : null;
    return {
      id: r.id,
      kind: r.kind === 'image' ? 'image' : 'video',
      url: r.kind === 'image' ? exerciseImagePath(r.id) : (r.url ?? ''),
      youTubeId,
      caption: r.caption ?? null,
      own: r.organizationId === orgId,
    };
  }

  /** Arma los ejercicios con sus músculos y su material en tres consultas. */
  private async toExercises(orgId: string, rows: readonly ExerciseRow[]): Promise<Exercise[]> {
    if (!rows.length) return [];
    const ids = rows.map((r) => r.id);
    const groups = new Map((await this.muscleGroups()).map((g) => [g.id, g]));
    const secondary = await this.db
      .tx()
      .select({ exerciseId: exerciseMuscleGroups.exerciseId, muscleGroupId: exerciseMuscleGroups.muscleGroupId })
      .from(exerciseMuscleGroups)
      .where(inArray(exerciseMuscleGroups.exerciseId, ids));
    const secondaryBy = new Map<string, MuscleGroup[]>();
    for (const s of secondary) {
      const g = groups.get(s.muscleGroupId);
      if (!g) continue;
      const list = secondaryBy.get(s.exerciseId) ?? [];
      list.push(g);
      secondaryBy.set(s.exerciseId, list);
    }
    const media = await this.mediaOf(orgId, ids);
    return rows.map((r) => ({
      id: r.id,
      isPlatform: r.organizationId === null,
      name: r.name,
      primaryMuscleGroup: r.primaryMuscleGroupId ? (groups.get(r.primaryMuscleGroupId) ?? null) : null,
      secondaryMuscleGroups: (secondaryBy.get(r.id) ?? []).sort((a, b) => a.name.localeCompare(b.name, 'es')),
      equipment: r.equipment ?? null,
      difficulty: (r.difficulty as ExerciseDifficulty | null) ?? null,
      instructions: r.instructions ?? null,
      isActive: r.isActive,
      media: media.get(r.id) ?? [],
    }));
  }

  /**
   * Búsqueda por nombre (sin tildes), en orden alfabético y con cursor. La
   * biblioteca de la plataforma y los ejercicios propios se leen por separado,
   * cada uno por su índice ya ordenado, y se mezclan aquí (como los alimentos).
   */
  async list(actor: Actor, query: ExerciseListQuery): Promise<Page<Exercise>> {
    const common = [];
    if (!query.includeInactive) common.push(eq(exercises.isActive, true));
    if (query.q) common.push(sql`${exercises.searchText} LIKE app.normalize_text(${likePattern(query.q)})`);
    if (query.muscle) {
      common.push(
        or(
          eq(exercises.primaryMuscleGroupId, query.muscle),
          sql`EXISTS (SELECT 1 FROM exercise_muscle_groups emg WHERE emg.exercise_id = ${exercises.id} AND emg.muscle_group_id = ${query.muscle})`,
        )!,
      );
    }
    if (query.cursor) {
      const c = decodeCursor(query.cursor);
      if (!c) throw invalid('La página pedida no es válida.');
      common.push(sql`(${exercises.searchText}, ${exercises.id}) > (${c[0]}, ${c[1]}::uuid)`);
    }
    const scopes = query.scope === 'own' ? [eq(exercises.organizationId, actor.orgId)] : [isNull(exercises.organizationId), eq(exercises.organizationId, actor.orgId)];
    let rows: ExerciseRow[] = [];
    for (const scope of scopes) {
      const part = await this.db
        .tx()
        .select()
        .from(exercises)
        .where(and(scope, ...common))
        .orderBy(asc(exercises.searchText), asc(exercises.id))
        .limit(query.limit + 1);
      rows.push(...part);
    }
    rows.sort(compareKey);
    rows = rows.slice(0, query.limit + 1);
    const page = rows.slice(0, query.limit);
    const last = page[page.length - 1];
    return {
      items: await this.toExercises(actor.orgId, page),
      nextCursor: rows.length > query.limit && last ? encodeCursor(last) : null,
    };
  }

  private async row(orgId: string, id: string): Promise<ExerciseRow> {
    const [row] = await this.db
      .tx()
      .select()
      .from(exercises)
      .where(and(eq(exercises.id, id), this.visible(orgId)))
      .limit(1);
    if (!row) throw ApiError.notFound('No encontramos ese ejercicio.');
    return row;
  }

  async get(actor: Actor, id: string): Promise<Exercise> {
    const [dto] = await this.toExercises(actor.orgId, [await this.row(actor.orgId, id)]);
    return dto!;
  }

  // ---------------------------------------------------------------------------
  // Ejercicios propios
  // ---------------------------------------------------------------------------

  private async checkMuscles(ids: readonly (string | null | undefined)[]): Promise<void> {
    const wanted = [...new Set(ids.filter((x): x is string => !!x))];
    if (!wanted.length) return;
    const found = await this.db.tx().select({ id: muscleGroups.id }).from(muscleGroups).where(inArray(muscleGroups.id, wanted));
    if (found.length !== wanted.length) throw invalid('Revisá los datos marcados.', { primaryMuscleGroupId: 'Ese grupo muscular no existe.' });
  }

  private async writeSecondary(orgId: string, exerciseId: string, primary: string | null, ids: readonly string[]): Promise<void> {
    const tx = this.db.tx();
    await tx.delete(exerciseMuscleGroups).where(and(eq(exerciseMuscleGroups.exerciseId, exerciseId), eq(exerciseMuscleGroups.organizationId, orgId)));
    const list = [...new Set(ids)].filter((x) => x !== primary);
    if (list.length) {
      await tx.insert(exerciseMuscleGroups).values(list.map((muscleGroupId) => ({ exerciseId, muscleGroupId, organizationId: orgId, isPrimary: false })));
    }
  }

  async create(actor: Actor, input: ExerciseInput): Promise<Exercise> {
    await this.checkMuscles([input.primaryMuscleGroupId, ...input.secondaryMuscleGroupIds]);
    const [row] = await this.db
      .tx()
      .insert(exercises)
      .values({
        organizationId: actor.orgId,
        name: input.name,
        primaryMuscleGroupId: input.primaryMuscleGroupId ?? null,
        equipment: input.equipment ?? null,
        difficulty: input.difficulty ?? null,
        instructions: input.instructions ?? null,
        createdBy: actor.userId,
      })
      .returning({ id: exercises.id });
    await this.writeSecondary(actor.orgId, row!.id, input.primaryMuscleGroupId ?? null, input.secondaryMuscleGroupIds);
    return this.get(actor, row!.id);
  }

  /** Solo los ejercicios propios se editan; los de la plataforma se copian como propios. */
  async update(actor: Actor, id: string, input: ExerciseUpdate): Promise<Exercise> {
    const row = await this.row(actor.orgId, id);
    if (row.organizationId === null) throw ApiError.forbidden('Los ejercicios de la biblioteca de la plataforma no se editan. Creá una copia propia.');
    await this.checkMuscles([input.primaryMuscleGroupId, ...(input.secondaryMuscleGroupIds ?? [])]);
    const set: Partial<typeof exercises.$inferInsert> = {};
    if (input.name !== undefined) set.name = input.name;
    if (input.primaryMuscleGroupId !== undefined) set.primaryMuscleGroupId = input.primaryMuscleGroupId;
    if (input.equipment !== undefined) set.equipment = input.equipment;
    if (input.difficulty !== undefined) set.difficulty = input.difficulty;
    if (input.instructions !== undefined) set.instructions = input.instructions;
    if (input.isActive !== undefined) set.isActive = input.isActive;
    if (Object.keys(set).length) {
      await this.db
        .tx()
        .update(exercises)
        .set(set)
        .where(and(eq(exercises.organizationId, actor.orgId), eq(exercises.id, id)));
    }
    if (input.secondaryMuscleGroupIds !== undefined) {
      const primary = input.primaryMuscleGroupId !== undefined ? input.primaryMuscleGroupId : row.primaryMuscleGroupId;
      await this.writeSecondary(actor.orgId, id, primary ?? null, input.secondaryMuscleGroupIds);
    }
    return this.get(actor, id);
  }

  /** Copia propia de un ejercicio (de la plataforma o propio), para ajustarlo. */
  async copy(actor: Actor, id: string): Promise<Exercise> {
    const row = await this.row(actor.orgId, id);
    const [current] = await this.toExercises(actor.orgId, [row]);
    return this.create(actor, {
      name: row.organizationId === null ? row.name : `${row.name} (copia)`,
      primaryMuscleGroupId: row.primaryMuscleGroupId ?? null,
      secondaryMuscleGroupIds: current!.secondaryMuscleGroups.map((g) => g.id),
      equipment: row.equipment ?? null,
      difficulty: (row.difficulty as ExerciseDifficulty | null) ?? null,
      instructions: row.instructions ?? null,
    });
  }

  // ---------------------------------------------------------------------------
  // Imágenes y videos
  // ---------------------------------------------------------------------------

  private async nextMediaOrder(orgId: string, exerciseId: string): Promise<number> {
    const [r] = await this.db
      .tx()
      .select({ n: sql<number>`count(*)::int`, max: sql<number>`coalesce(max(${exerciseMedia.sortOrder}), -1)::int` })
      .from(exerciseMedia)
      .where(and(eq(exerciseMedia.organizationId, orgId), eq(exerciseMedia.exerciseId, exerciseId)));
    if ((r?.n ?? 0) >= EXERCISE_MEDIA_MAX) {
      throw new ApiError(HttpStatus.CONFLICT, ERROR_CODES.CONFLICT, `Cada ejercicio puede tener hasta ${EXERCISE_MEDIA_MAX} imágenes y videos.`);
    }
    return (r?.max ?? -1) + 1;
  }

  async addVideo(actor: Actor, exerciseId: string, input: ExerciseVideoInput): Promise<Exercise> {
    await this.row(actor.orgId, exerciseId);
    const sortOrder = await this.nextMediaOrder(actor.orgId, exerciseId);
    await this.db
      .tx()
      .insert(exerciseMedia)
      .values({
        exerciseId,
        organizationId: actor.orgId,
        kind: 'video',
        url: youTubeWatchUrl(youTubeVideoId(input.url)!),
        caption: input.caption ?? null,
        sortOrder,
        createdBy: actor.userId,
      });
    return this.get(actor, exerciseId);
  }

  /** El cuerpo es la imagen tal cual (PNG, JPG o WEBP de hasta 2 MB, D65). */
  async addImage(actor: Actor, exerciseId: string, body: unknown, caption: string | null): Promise<Exercise> {
    await this.row(actor.orgId, exerciseId);
    if (!Buffer.isBuffer(body) || body.length === 0) throw invalid('Subí una imagen PNG, JPG o WEBP.');
    if (body.length > EXERCISE_IMAGE_MAX_BYTES) throw invalid('La imagen puede pesar hasta 2 MB.');
    const mime = sniffImage(body);
    if (!mime) throw invalid('Subí una imagen PNG, JPG o WEBP.');
    const sortOrder = await this.nextMediaOrder(actor.orgId, exerciseId);
    const file = await this.files.create({
      organizationId: actor.orgId,
      clientId: null,
      uploadedBy: actor.userId,
      purpose: 'exercise_media',
      mimeType: mime,
      body,
    });
    await this.db.tx().insert(exerciseMedia).values({
      exerciseId,
      organizationId: actor.orgId,
      kind: 'image',
      fileId: file.id,
      caption: caption ?? null,
      sortOrder,
      createdBy: actor.userId,
    });
    return this.get(actor, exerciseId);
  }

  async removeMedia(actor: Actor, exerciseId: string, mediaId: string): Promise<Exercise> {
    const [removed] = await this.db
      .tx()
      .delete(exerciseMedia)
      .where(and(eq(exerciseMedia.organizationId, actor.orgId), eq(exerciseMedia.exerciseId, exerciseId), eq(exerciseMedia.id, mediaId)))
      .returning();
    if (!removed) throw ApiError.notFound('No encontramos esa imagen o ese video.');
    if (removed.fileId) await this.files.retire(actor.orgId, removed.fileId);
    return this.get(actor, exerciseId);
  }

  /** Contenido de una imagen de ejercicio de la organización (miembros y portal del cliente). */
  async image(actor: Actor, mediaId: string): Promise<{ body: Buffer; mimeType: string }> {
    const [row] = await this.db
      .tx()
      .select({ fileId: exerciseMedia.fileId })
      .from(exerciseMedia)
      .where(and(eq(exerciseMedia.organizationId, actor.orgId), eq(exerciseMedia.id, mediaId), eq(exerciseMedia.kind, 'image')))
      .limit(1);
    const file = row?.fileId ? await this.files.read(actor.orgId, row.fileId) : null;
    if (!file) throw ApiError.notFound('No encontramos esa imagen.');
    return { body: file.body, mimeType: file.mimeType };
  }

  // ---------------------------------------------------------------------------
  // Para las rutinas
  // ---------------------------------------------------------------------------

  /** Ejercicios visibles para la organización, en dos consultas. */
  async forRoutines(orgId: string, ids: readonly string[]): Promise<Map<string, ExerciseForRoutine>> {
    const map = new Map<string, ExerciseForRoutine>();
    const unique = [...new Set(ids)];
    if (!unique.length) return map;
    const rows = await this.db
      .tx()
      .select({ e: exercises, muscle: muscleGroups.name })
      .from(exercises)
      .leftJoin(muscleGroups, eq(muscleGroups.id, exercises.primaryMuscleGroupId))
      .where(and(inArray(exercises.id, unique), this.visible(orgId)));
    for (const { e, muscle } of rows) {
      map.set(e.id, { id: e.id, name: e.name, isActive: e.isActive, primaryMuscle: muscle ?? null, instructions: e.instructions ?? null });
    }
    return map;
  }
}
