import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Put, Query, Req, Res, StreamableFile } from '@nestjs/common';
import {
  type WorkoutWeek,
  type WorkoutWeekQuery,
  workoutWeekQuerySchema,
  Exercise,
  ExerciseImageQuery,
  exerciseImageQuerySchema,
  ExerciseInput,
  exerciseInputSchema,
  ExerciseListQuery,
  exerciseListQuerySchema,
  ExerciseUpdate,
  exerciseUpdateSchema,
  ExerciseVideoInput,
  exerciseVideoInputSchema,
  MuscleGroup,
  Page,
  Routine,
  RoutineAssignInput,
  RoutineAssignResult,
  routineAssignSchema,
  RoutineContent,
  routineContentSchema,
  RoutineCreate,
  routineCreateSchema,
  RoutineEditorSettings,
  RoutineEditorSettingsInput,
  routineEditorSettingsSchema,
  RoutineSaveAsTemplateInput,
  routineSaveAsTemplateSchema,
  RoutineSummary,
  TemplateListQuery,
  templateListQuerySchema,
  TrainingClientRow,
  TrainingClientsQuery,
  trainingClientsQuerySchema,
  WorkoutDay,
  workoutDayQuerySchema,
  WorkoutHistoryQuery,
  workoutHistoryQuerySchema,
  WorkoutLog,
  WorkoutLogDelete,
  workoutLogDeleteSchema,
  WorkoutLogInput,
  workoutLogInputSchema,
} from '@sn/shared';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { AllowKinds, CurrentActor, RequirePermission } from '../../common/auth/decorators';
import type { Actor } from '../../common/context/request-context';
import { ApiError } from '../../common/http/api-error';
import { ZodBody } from '../../common/http/zod-body.pipe';
import { ExercisesService } from './exercises.service';
import { RoutinesService } from './routines.service';
import { WorkoutsService } from './workouts.service';

const uuid = new ParseUUIDPipe();
type DayQuery = z.infer<typeof workoutDayQuerySchema>;

/** Biblioteca de ejercicios. Leerla es parte de armar rutinas. */
@Controller()
export class ExercisesController {
  constructor(private readonly exercises: ExercisesService) {}

  @RequirePermission('training.routines.read')
  @Get('muscle-groups')
  muscleGroups(): Promise<MuscleGroup[]> {
    return this.exercises.muscleGroups();
  }

  @RequirePermission('training.routines.read')
  @Get('exercises')
  list(@CurrentActor() actor: Actor, @Query(new ZodBody(exerciseListQuerySchema)) query: ExerciseListQuery): Promise<Page<Exercise>> {
    return this.exercises.list(actor, query);
  }

  @RequirePermission('training.routines.read')
  @Get('exercises/:id')
  get(@CurrentActor() actor: Actor, @Param('id', uuid) id: string): Promise<Exercise> {
    return this.exercises.get(actor, id);
  }

  @RequirePermission('training.exercises.manage')
  @Post('exercises')
  create(@CurrentActor() actor: Actor, @Body(new ZodBody(exerciseInputSchema)) body: ExerciseInput): Promise<Exercise> {
    return this.exercises.create(actor, body);
  }

  @RequirePermission('training.exercises.manage')
  @Patch('exercises/:id')
  update(@CurrentActor() actor: Actor, @Param('id', uuid) id: string, @Body(new ZodBody(exerciseUpdateSchema)) body: ExerciseUpdate): Promise<Exercise> {
    return this.exercises.update(actor, id, body);
  }

  @RequirePermission('training.exercises.manage')
  @Post('exercises/:id/copy')
  copy(@CurrentActor() actor: Actor, @Param('id', uuid) id: string): Promise<Exercise> {
    return this.exercises.copy(actor, id);
  }

  @RequirePermission('training.exercises.manage')
  @Post('exercises/:id/videos')
  addVideo(@CurrentActor() actor: Actor, @Param('id', uuid) id: string, @Body(new ZodBody(exerciseVideoInputSchema)) body: ExerciseVideoInput): Promise<Exercise> {
    return this.exercises.addVideo(actor, id, body);
  }

  /** El cuerpo es la imagen tal cual (PNG, JPG o WEBP). */
  @RequirePermission('training.exercises.manage')
  @Post('exercises/:id/images')
  addImage(
    @CurrentActor() actor: Actor,
    @Param('id', uuid) id: string,
    @Query(new ZodBody(exerciseImageQuerySchema)) query: ExerciseImageQuery,
    @Req() req: Request,
  ): Promise<Exercise> {
    return this.exercises.addImage(actor, id, req.body, query.caption ?? null);
  }

  @RequirePermission('training.exercises.manage')
  @Delete('exercises/:id/media/:mediaId')
  removeMedia(@CurrentActor() actor: Actor, @Param('id', uuid) id: string, @Param('mediaId', uuid) mediaId: string): Promise<Exercise> {
    return this.exercises.removeMedia(actor, id, mediaId);
  }

  /** Imagen de un ejercicio: la ven el equipo y los clientes de la organización (D65). */
  @AllowKinds('member', 'client')
  @Get('exercise-media/:mediaId/file')
  async image(@CurrentActor() actor: Actor, @Param('mediaId', uuid) mediaId: string, @Res({ passthrough: true }) res: Response): Promise<StreamableFile> {
    const file = await this.exercises.image(actor, mediaId);
    res.setHeader('Cache-Control', 'private, max-age=86400');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "default-src 'none'");
    return new StreamableFile(file.body, { type: file.mimeType, length: file.body.length, disposition: 'inline' });
  }
}

/** Rutinas de cada cliente y plantillas. */
@Controller()
export class RoutinesController {
  constructor(
    private readonly routines: RoutinesService,
    private readonly workouts: WorkoutsService,
  ) {}

  /** «Entrenamientos» (D158): quién tiene rutina, cuál y qué fue lo último que hizo. */
  @RequirePermission('clients.read', 'training.routines.read')
  @Get('training/clients')
  clientsOverview(@CurrentActor() actor: Actor, @Query(new ZodBody(trainingClientsQuerySchema)) query: TrainingClientsQuery): Promise<Page<TrainingClientRow>> {
    return this.workouts.clientsOverview(actor, query);
  }

  /** Copia una plantilla a uno o varios clientes y la deja vigente (D158). */
  @RequirePermission('clients.read', 'training.routines.write')
  @Post('training/assignments')
  assign(@CurrentActor() actor: Actor, @Body(new ZodBody(routineAssignSchema)) body: RoutineAssignInput): Promise<RoutineAssignResult> {
    return this.routines.assign(actor, body);
  }

  /** Campos de los ejercicios que ve en el editor quien consulta (D162). */
  @RequirePermission('training.routines.read')
  @Get('training/editor-settings')
  editorSettings(@CurrentActor() actor: Actor): Promise<RoutineEditorSettings> {
    return this.routines.editorSettings(actor);
  }

  @RequirePermission('training.routines.write')
  @Put('training/editor-settings')
  setEditorSettings(@CurrentActor() actor: Actor, @Body(new ZodBody(routineEditorSettingsSchema)) body: RoutineEditorSettingsInput): Promise<RoutineEditorSettings> {
    return this.routines.setEditorSettings(actor, body);
  }

  @RequirePermission('training.routines.read')
  @Get('clients/:clientId/routines')
  list(@CurrentActor() actor: Actor, @Param('clientId', uuid) clientId: string): Promise<RoutineSummary[]> {
    return this.routines.listForClient(actor, clientId);
  }

  @RequirePermission('training.routines.read')
  @Get('clients/:clientId/routines/:id')
  get(@CurrentActor() actor: Actor, @Param('clientId', uuid) clientId: string, @Param('id', uuid) id: string): Promise<Routine> {
    return this.routines.getForClient(actor, clientId, id);
  }

  @RequirePermission('training.routines.write')
  @Post('clients/:clientId/routines')
  create(@CurrentActor() actor: Actor, @Param('clientId', uuid) clientId: string, @Body(new ZodBody(routineCreateSchema)) body: RoutineCreate): Promise<Routine> {
    return this.routines.createForClient(actor, clientId, body);
  }

  @RequirePermission('training.routines.write')
  @Put('clients/:clientId/routines/:id')
  save(
    @CurrentActor() actor: Actor,
    @Param('clientId', uuid) clientId: string,
    @Param('id', uuid) id: string,
    @Body(new ZodBody(routineContentSchema)) body: RoutineContent,
  ): Promise<Routine> {
    return this.routines.saveForClient(actor, clientId, id, body);
  }

  @RequirePermission('training.routines.write')
  @Post('clients/:clientId/routines/:id/publish')
  publish(@CurrentActor() actor: Actor, @Param('clientId', uuid) clientId: string, @Param('id', uuid) id: string): Promise<Routine> {
    return this.routines.publish(actor, clientId, id);
  }

  @RequirePermission('training.routines.write')
  @Post('clients/:clientId/routines/:id/archive')
  archive(@CurrentActor() actor: Actor, @Param('clientId', uuid) clientId: string, @Param('id', uuid) id: string): Promise<Routine> {
    return this.routines.archiveForClient(actor, clientId, id);
  }

  @RequirePermission('training.routines.write')
  @Post('clients/:clientId/routines/:id/save-as-template')
  saveAsTemplate(
    @CurrentActor() actor: Actor,
    @Param('clientId', uuid) clientId: string,
    @Param('id', uuid) id: string,
    @Body(new ZodBody(routineSaveAsTemplateSchema)) body: RoutineSaveAsTemplateInput,
  ): Promise<Routine> {
    return this.routines.saveAsTemplate(actor, clientId, id, body);
  }

  @RequirePermission('training.routines.read')
  @Get('routine-templates')
  templates(@CurrentActor() actor: Actor, @Query(new ZodBody(templateListQuerySchema)) query: TemplateListQuery): Promise<RoutineSummary[]> {
    return this.routines.listTemplates(actor, query.archived);
  }

  @RequirePermission('training.routines.read')
  @Get('routine-templates/:id')
  template(@CurrentActor() actor: Actor, @Param('id', uuid) id: string): Promise<Routine> {
    return this.routines.getTemplate(actor, id);
  }

  @RequirePermission('training.routines.write')
  @Post('routine-templates')
  createTemplate(@CurrentActor() actor: Actor, @Body(new ZodBody(routineCreateSchema)) body: RoutineCreate): Promise<Routine> {
    return this.routines.createTemplate(actor, body);
  }

  @RequirePermission('training.routines.write')
  @Put('routine-templates/:id')
  saveTemplate(@CurrentActor() actor: Actor, @Param('id', uuid) id: string, @Body(new ZodBody(routineContentSchema)) body: RoutineContent): Promise<Routine> {
    return this.routines.saveTemplate(actor, id, body);
  }

  @RequirePermission('training.routines.write')
  @Post('routine-templates/:id/archive')
  archiveTemplate(@CurrentActor() actor: Actor, @Param('id', uuid) id: string): Promise<Routine> {
    return this.routines.setTemplateArchived(actor, id, true);
  }

  @RequirePermission('training.routines.write')
  @Post('routine-templates/:id/restore')
  restoreTemplate(@CurrentActor() actor: Actor, @Param('id', uuid) id: string): Promise<Routine> {
    return this.routines.setTemplateArchived(actor, id, false);
  }

  /** Lo que el cliente registró (solo lectura para el equipo). */
  @RequirePermission('training.routines.read')
  @Get('clients/:clientId/workouts')
  workoutHistory(
    @CurrentActor() actor: Actor,
    @Param('clientId', uuid) clientId: string,
    @Query(new ZodBody(workoutHistoryQuerySchema)) query: WorkoutHistoryQuery,
  ): Promise<Page<WorkoutLog>> {
    return this.workouts.historyForMember(actor, clientId, query);
  }

  @RequirePermission('training.routines.read')
  @Get('clients/:clientId/workouts/day')
  workoutDay(@CurrentActor() actor: Actor, @Param('clientId', uuid) clientId: string, @Query(new ZodBody(workoutDayQuerySchema)) query: DayQuery): Promise<WorkoutDay> {
    return this.workouts.dayForMember(actor, clientId, query.date);
  }
}

/** Entrenamiento en el portal del cliente. Siempre sobre el cliente de la sesión. */
@AllowKinds('client')
@Controller('portal/training')
export class PortalTrainingController {
  constructor(
    private readonly workouts: WorkoutsService,
    private readonly routines: RoutinesService,
  ) {}

  /** Lo registrado en la semana, para «Mi rutina semanal» (D164). */
  @Get('week')
  week(@CurrentActor() actor: Actor, @Query(new ZodBody(workoutWeekQuerySchema)) query: WorkoutWeekQuery): Promise<WorkoutWeek> {
    return this.workouts.weekForClient(actor, query);
  }

  /** Rutina vigente, para bajarla en PDF (D163). */
  @Get('routine')
  async routine(@CurrentActor() actor: Actor): Promise<{ routine: Routine | null }> {
    if (!actor.clientId) throw ApiError.forbidden();
    return { routine: await this.routines.activeFor(actor.orgId, actor.clientId) };
  }

  @Get()
  day(@CurrentActor() actor: Actor, @Query(new ZodBody(workoutDayQuerySchema)) query: DayQuery): Promise<WorkoutDay> {
    return this.workouts.dayForClient(actor, query.date);
  }

  @Put('log')
  log(@CurrentActor() actor: Actor, @Body(new ZodBody(workoutLogInputSchema)) body: WorkoutLogInput): Promise<WorkoutDay> {
    return this.workouts.log(actor, body);
  }

  @HttpCode(200)
  @Post('log/remove')
  remove(@CurrentActor() actor: Actor, @Body(new ZodBody(workoutLogDeleteSchema)) body: WorkoutLogDelete): Promise<WorkoutDay> {
    return this.workouts.remove(actor, body);
  }

  @Get('history')
  history(@CurrentActor() actor: Actor, @Query(new ZodBody(workoutHistoryQuerySchema)) query: WorkoutHistoryQuery): Promise<Page<WorkoutLog>> {
    return this.workouts.historyForClient(actor, query);
  }
}
