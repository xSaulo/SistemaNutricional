import type { INestApplication } from '@nestjs/common';
import { addDaysIso, dateInZone, weekdayMondayZero } from '@sn/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { browser, createTestApp, lastMailTo, tokenFromMail, uniq } from './app';
import { Browser, inviteAndAccept, newOrganization, PASSWORD, postRaw } from './helpers';

const today = dateInZone('America/Costa_Rica');
const todayBit = 1 << weekdayMondayZero(today);
/** Todos los días menos hoy (lunes = bit 1). */
const notToday = 127 & ~todayBit;
const PNG = Buffer.from('89504e470d0a1a0a0000000d4948445200000001000000010806000000', 'hex');

type Exercise = { id: string; name: string; isPlatform: boolean; media: { id: string; kind: string; url: string; youTubeId: string | null; own: boolean }[] };
type Routine = { id: string; status: string; version: number; sessions: { id: string; name: string; exercises: { id: string; exerciseId: string }[] }[] };
type WorkoutDay = {
  date: string;
  editable: boolean;
  routine: { id: string; version: number } | null;
  sessions: { session: { id: string; name: string; exercises: { id: string }[] }; planned: boolean; log: { status: string; exercises: { sets: unknown[] }[] } | null }[];
  media: Record<string, { kind: string }[]>;
};

async function portalFor(
  app: INestApplication,
  inviter: Browser,
  slug: string,
  firstName: string,
  careTeam: string[] = [],
): Promise<{ id: string; portal: Browser }> {
  const email = `${uniq('cli')}@prueba.test`;
  const c = await inviter.post('/clients', { firstName, lastName: 'Rutina', email });
  expect(c.status, JSON.stringify(c.body)).toBe(201);
  for (const membershipId of careTeam) expect((await inviter.post(`/clients/${c.body.id}/care-team`, { membershipId })).status).toBeLessThan(300);
  expect((await inviter.post(`/clients/${c.body.id}/portal-invitation`)).status).toBe(204);
  const portal = browser(app, slug);
  const token = tokenFromMail(lastMailTo(app, email).text);
  expect((await portal.post('/auth/accept-invitation', { token, password: PASSWORD })).status).toBe(200);
  return { id: c.body.id, portal };
}

describe('Entrenamiento', () => {
  let app: INestApplication;
  let slug: string;
  let owner: Browser;
  let trainer: Browser;
  let nutri: Browser;
  let other: Browser;
  let ana: { id: string; portal: Browser };
  let team: string[];
  let squat: Exercise;
  let plank: Exercise;
  let ownExercise: Exercise;
  let routine: Routine;

  beforeAll(async () => {
    app = await createTestApp();
    slug = uniq('ent');
    owner = await newOrganization(app, slug);
    const t = await inviteAndAccept(app, owner, slug, 'trainer', `entre-${slug}@prueba.test`);
    const n = await inviteAndAccept(app, owner, slug, 'nutritionist', `nutri-${slug}@prueba.test`);
    trainer = t.b;
    nutri = n.b;
    team = [t.membershipId, n.membershipId];
    other = await newOrganization(app, uniq('ent-otra'));
    ana = await portalFor(app, owner, slug, 'Ana', team);
  });

  afterAll(async () => {
    await app?.close();
  });

  describe('biblioteca de ejercicios', () => {
    it('trae la biblioteca de la plataforma con búsqueda sin tildes y cursor', async () => {
      const groups = await trainer.get('/muscle-groups');
      expect(groups.status).toBe(200);
      expect(groups.body.length).toBeGreaterThanOrEqual(10);

      const found = await trainer.get('/exercises?q=sentadilla');
      expect(found.status).toBe(200);
      squat = found.body.items.find((e: Exercise) => e.name === 'Sentadilla con barra');
      expect(squat?.isPlatform).toBe(true);
      plank = (await trainer.get('/exercises?q=plancha')).body.items.find((e: Exercise) => e.name === 'Plancha');
      expect(plank).toBeTruthy();

      const first = await trainer.get('/exercises?limit=10');
      expect(first.body.items).toHaveLength(10);
      expect(first.body.nextCursor).toBeTruthy();
      const second = await trainer.get(`/exercises?limit=10&cursor=${first.body.nextCursor}`);
      const names = [...first.body.items, ...second.body.items].map((e: Exercise) => e.id);
      expect(new Set(names).size).toBe(20);
    });

    it('cada organización agrega y edita sus ejercicios; los de la plataforma no se editan', async () => {
      const groups = (await trainer.get('/muscle-groups')).body as { id: string; code: string }[];
      const glutes = groups.find((g) => g.code === 'glutes')!;
      const created = await trainer.post('/exercises', {
        name: 'Puente de glúteo con banda',
        primaryMuscleGroupId: glutes.id,
        equipment: 'Banda elástica',
        difficulty: 'beginner',
      });
      expect(created.status, JSON.stringify(created.body)).toBe(201);
      ownExercise = created.body;
      expect(ownExercise.isPlatform).toBe(false);

      const edited = await trainer.patch(`/exercises/${ownExercise.id}`, { instructions: 'Subí la cadera y apretá.' });
      expect(edited.status).toBe(200);
      expect(edited.body.instructions).toBe('Subí la cadera y apretá.');

      expect((await trainer.patch(`/exercises/${squat.id}`, { name: 'Otra' })).status).toBe(403);
      const copy = await trainer.post(`/exercises/${squat.id}/copy`);
      expect(copy.status).toBe(201);
      expect(copy.body.isPlatform).toBe(false);

      const own = await trainer.get('/exercises?scope=own');
      expect(own.body.items.map((e: Exercise) => e.id)).toEqual(expect.arrayContaining([ownExercise.id, copy.body.id]));
      // Otra organización no ve los ejercicios propios.
      expect((await other.get(`/exercises/${ownExercise.id}`)).status).toBe(404);
      expect((await other.get('/exercises?q=puente de gluteo con banda')).body.items).toHaveLength(0);
    });

    it('acepta videos de YouTube e imágenes, solo para la organización que los sube', async () => {
      const bad = await trainer.post(`/exercises/${squat.id}/videos`, { url: 'https://vimeo.com/123' });
      expect(bad.status).toBe(400);
      const video = await trainer.post(`/exercises/${squat.id}/videos`, { url: 'https://youtu.be/dQw4w9WgXcQ?si=x', caption: 'Técnica' });
      expect(video.status, JSON.stringify(video.body)).toBe(201);
      expect(video.body.media[0]).toMatchObject({ kind: 'video', youTubeId: 'dQw4w9WgXcQ', url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', own: true });

      const notImage = await postRaw(trainer, `/exercises/${squat.id}/images`, Buffer.from('%PDF-1.4'), 'application/pdf');
      expect(notImage.status).toBe(400);
      const image = await postRaw(trainer, `/exercises/${squat.id}/images?caption=Posici%C3%B3n`, PNG, 'image/png');
      expect(image.status, JSON.stringify(image.body)).toBe(201);
      const img = (image.body as Exercise).media.find((m) => m.kind === 'image')!;
      const file = await trainer.get(img.url.replace(/^\/api/, ''));
      expect(file.status).toBe(200);
      expect(file.headers['content-type']).toBe('image/png');

      // La otra organización ve el ejercicio de la plataforma sin ese material, y no puede leer la imagen.
      const seen = await other.get(`/exercises/${squat.id}`);
      expect(seen.body.media).toHaveLength(0);
      expect((await other.get(img.url.replace(/^\/api/, ''))).status).toBe(404);
      // La nutricionista ve rutinas pero no administra ejercicios ni su material.
      expect((await nutri.get('/exercises')).status).toBe(200);
      expect((await nutri.post('/exercises', { name: 'X' })).status).toBe(403);
      expect((await nutri.post(`/exercises/${squat.id}/videos`, { url: 'https://youtu.be/dQw4w9WgXcQ' })).status).toBe(403);
    });
  });

  describe('rutinas', () => {
    it('guarda un borrador completo y lo publica; la publicada no se edita', async () => {
      const created = await trainer.post(`/clients/${ana.id}/routines`, { name: 'Fuerza inicial' });
      expect(created.status, JSON.stringify(created.body)).toBe(201);
      const id = created.body.id;
      expect((await trainer.post(`/clients/${ana.id}/routines/${id}/publish`)).status).toBe(400);

      const content = {
        name: 'Fuerza inicial',
        goal: 'Ganar fuerza',
        validFrom: addDaysIso(today, -3),
        sessions: [
          {
            name: 'Día A · Pierna',
            daysOfWeek: todayBit,
            exercises: [
              { exerciseId: squat.id, sets: 4, reps: '8-10', load: '40 kg', restSeconds: 90 },
              { exerciseId: ownExercise.id, sets: '3', reps: '15' },
            ],
          },
          { name: 'Día B · Zona media', daysOfWeek: notToday, exercises: [{ exerciseId: plank.id, sets: 3, reps: '30 s' }] },
          { name: 'Cardio libre', daysOfWeek: 0, exercises: [{ exerciseId: plank.id, sets: 1, reps: '20 min' }] },
        ],
      };
      const unknown = await trainer.put(`/clients/${ana.id}/routines/${id}`, {
        ...content,
        sessions: [{ name: 'X', exercises: [{ exerciseId: '0190f3a0-0000-7000-8000-000000000001' }] }],
      });
      expect(unknown.status).toBe(400);
      expect(unknown.body.error.fields['sessions.0.exercises.0.exerciseId']).toBeTruthy();

      const saved = await trainer.put(`/clients/${ana.id}/routines/${id}`, content);
      expect(saved.status, JSON.stringify(saved.body)).toBe(200);
      expect(saved.body.sessions).toHaveLength(3);
      expect(saved.body.sessions[0].exercises[0]).toMatchObject({ exerciseName: 'Sentadilla con barra', sets: 4, restSeconds: 90 });

      const published = await trainer.post(`/clients/${ana.id}/routines/${id}/publish`);
      expect(published.status).toBe(201);
      expect(published.body.status).toBe('active');
      routine = published.body;
      expect((await trainer.put(`/clients/${ana.id}/routines/${id}`, content)).status).toBe(409);
    });

    it('una versión nueva copia la anterior y al publicarla archiva la vigente', async () => {
      const v2 = await trainer.post(`/clients/${ana.id}/routines`, { fromId: routine.id });
      expect(v2.status).toBe(201);
      expect(v2.body.version).toBe(2);
      expect(v2.body.sessions).toHaveLength(3);
      const list = await trainer.get(`/clients/${ana.id}/routines`);
      expect(list.body.map((r: { version: number }) => r.version)).toEqual([2, 1]);
      // Se descarta: la vigente sigue siendo la 1.
      expect((await trainer.post(`/clients/${ana.id}/routines/${v2.body.id}/archive`)).body.status).toBe('archived');
    });

    it('plantillas: se guardan desde una rutina y sirven para otro cliente', async () => {
      const tpl = await trainer.post(`/clients/${ana.id}/routines/${routine.id}/save-as-template`, { name: 'Fuerza base' });
      expect(tpl.status).toBe(201);
      expect(tpl.body.isTemplate).toBe(true);
      const list = await trainer.get('/routine-templates');
      expect(list.body.map((t: { name: string }) => t.name)).toContain('Fuerza base');
      expect((await other.get(`/routine-templates/${tpl.body.id}`)).status).toBe(404);

      const beto = await owner.post('/clients', { firstName: 'Beto', lastName: 'Rutina' });
      expect((await owner.post(`/clients/${beto.body.id}/care-team`, { membershipId: team[0] })).status).toBeLessThan(300);
      const fromTpl = await trainer.post(`/clients/${beto.body.id}/routines`, { fromId: tpl.body.id });
      expect(fromTpl.status).toBe(201);
      expect(fromTpl.body.sessions).toHaveLength(3);
      // Una rutina de otro cliente no sirve de origen.
      expect((await trainer.post(`/clients/${beto.body.id}/routines`, { fromId: routine.id })).status).toBe(400);
      expect((await nutri.post(`/clients/${ana.id}/routines`, {})).status).toBe(403);
      expect((await nutri.get(`/clients/${ana.id}/routines`)).status).toBe(200);
    });
  });

  describe('campos de los ejercicios (D162)', () => {
    it('cada persona elige sus campos; sin elegir, los de siempre', async () => {
      const start = await trainer.get('/training/editor-settings');
      expect(start.status).toBe(200);
      expect(start.body).toEqual({ exerciseFields: ['sets', 'reps', 'restSeconds', 'blockLabel', 'load', 'tempo', 'notes'], isDefault: true });

      const saved = await trainer.put('/training/editor-settings', { exerciseFields: ['duration', 'sets', 'distance', 'sets', 'effort'] });
      expect(saved.status, JSON.stringify(saved.body)).toBe(200);
      // Sin repetidos y en el orden de la tarjeta.
      expect(saved.body).toEqual({ exerciseFields: ['sets', 'effort', 'duration', 'distance'], isDefault: false });
      expect((await trainer.get('/training/editor-settings')).body.exerciseFields).toEqual(['sets', 'effort', 'duration', 'distance']);
      expect((await trainer.put('/training/editor-settings', { exerciseFields: [] })).body.exerciseFields).toEqual([]);
      expect((await trainer.put('/training/editor-settings', { exerciseFields: ['sets', 'reps', 'effort'] })).status).toBe(200);

      // Es de cada quien: la dueña sigue con los de siempre.
      expect((await owner.get('/training/editor-settings')).body.isDefault).toBe(true);

      const bad = await trainer.put('/training/editor-settings', { exerciseFields: ['sets', 'color'] });
      expect(bad.status).toBe(400);
      // Quien no arma rutinas las ve, pero no configura el editor; el cliente no entra.
      expect((await nutri.get('/training/editor-settings')).status).toBe(200);
      expect((await nutri.put('/training/editor-settings', { exerciseFields: ['sets'] })).status).toBe(403);
      expect((await ana.portal.get('/training/editor-settings')).status).toBe(403);
    });

    it('guarda esfuerzo, tiempo y distancia, y se copian con la plantilla', async () => {
      const tpl = await trainer.post('/routine-templates', { name: 'Cardio y fuerza' });
      expect(tpl.status).toBe(201);
      const content = {
        name: 'Cardio y fuerza',
        sessions: [
          {
            name: 'Cardio',
            exercises: [
              { exerciseId: plank.id, duration: '20 min', distance: '3 km', effort: 'RPE 6' },
              { exerciseId: squat.id, sets: 3, reps: '10', effort: 'RIR 2', tempo: '3-1-1' },
            ],
          },
        ],
      };
      const saved = await trainer.put(`/routine-templates/${tpl.body.id}`, content);
      expect(saved.status, JSON.stringify(saved.body)).toBe(200);
      expect(saved.body.sessions[0].exercises[0]).toMatchObject({ duration: '20 min', distance: '3 km', effort: 'RPE 6', sets: null, reps: null });
      // Un campo que la persona ocultó no se pierde: el tempo sigue guardado.
      expect(saved.body.sessions[0].exercises[1]).toMatchObject({ effort: 'RIR 2', tempo: '3-1-1' });

      const long = await trainer.put(`/routine-templates/${tpl.body.id}`, {
        ...content,
        sessions: [{ name: 'Cardio', exercises: [{ exerciseId: plank.id, effort: 'x'.repeat(21) }] }],
      });
      expect(long.status).toBe(400);
      expect(long.body.error.fields['sessions.0.exercises.0.effort']).toBeTruthy();

      const cata = await owner.post('/clients', { firstName: 'Cata', lastName: 'Cardio' });
      expect((await owner.post(`/clients/${cata.body.id}/care-team`, { membershipId: team[0] })).status).toBeLessThan(300);
      const copy = await trainer.post(`/clients/${cata.body.id}/routines`, { fromId: tpl.body.id });
      expect(copy.status).toBe(201);
      expect(copy.body.sessions[0].exercises[0]).toMatchObject({ duration: '20 min', distance: '3 km', effort: 'RPE 6' });
    });
  });

  describe('asignar rutinas (D158)', () => {
    type Row = { client: { id: string }; active: { id: string; name: string } | null; draft: { name: string } | null; lastWorkout: unknown };
    let template: Routine;
    let caro: string;
    let dani: string;
    let ajeno: string;
    const rows = async (b: Browser, qs = '') => {
      const res = await b.get(`/training/clients${qs}`);
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      return res.body.items as Row[];
    };
    const idsOf = (list: Row[]) => list.map((r) => r.client.id);

    beforeAll(async () => {
      const client = async (firstName: string, careTeam: string[]) => {
        const c = await owner.post('/clients', { firstName, lastName: 'Asignar' });
        expect(c.status).toBe(201);
        for (const membershipId of careTeam) expect((await owner.post(`/clients/${c.body.id}/care-team`, { membershipId })).status).toBeLessThan(300);
        return c.body.id as string;
      };
      caro = await client('Caro', team);
      dani = await client('Dani', team);
      ajeno = await client('Ajeno', []);
      const t = await trainer.post('/routine-templates', { name: 'Fuerza base' });
      expect(t.status).toBe(201);
      template = t.body;
    });

    it('una plantilla sin sesiones no se asigna', async () => {
      const res = await trainer.post('/training/assignments', { templateId: template.id, clientIds: [caro] });
      expect(res.status).toBe(400);
      const saved = await trainer.put(`/routine-templates/${template.id}`, {
        name: 'Fuerza base',
        sessions: [{ name: 'Único', daysOfWeek: 127, exercises: [{ exerciseId: squat.id, sets: 3, reps: '10' }] }],
      });
      expect(saved.status, JSON.stringify(saved.body)).toBe(200);
    });

    it('si uno de los clientes no es suyo, no se asigna a ninguno', async () => {
      const res = await trainer.post('/training/assignments', { templateId: template.id, clientIds: [caro, dani, ajeno] });
      expect(res.status).toBe(404);
      const without = idsOf(await rows(trainer, '?routine=without'));
      expect(without).toEqual(expect.arrayContaining([caro, dani]));
      expect(without).not.toContain(ajeno);
      expect((await trainer.get(`/clients/${caro}/routines`)).body).toHaveLength(0);
    });

    it('asigna a varios de una vez y cada uno queda con su copia vigente', async () => {
      const res = await trainer.post('/training/assignments', { templateId: template.id, clientIds: [caro, dani, caro] });
      expect(res.status, JSON.stringify(res.body)).toBe(201);
      expect(res.body).toEqual({ assigned: 2 });
      const withRoutine = await rows(trainer, '?routine=with&q=asignar');
      expect(idsOf(withRoutine).sort()).toEqual([caro, dani].sort());
      for (const r of withRoutine) expect(r).toMatchObject({ active: { name: 'Fuerza base' }, draft: null, lastWorkout: null });
      expect(withRoutine[0]!.active!.id).not.toBe(withRoutine[1]!.active!.id);
      const own = await trainer.get(`/clients/${caro}/routines/${withRoutine.find((r) => r.client.id === caro)!.active!.id}`);
      expect(own.body.sessions[0].exercises[0].exerciseId).toBe(squat.id);
    });

    it('asignar otra reemplaza la vigente y deja la anterior en el historial', async () => {
      expect((await trainer.post('/training/assignments', { templateId: template.id, clientIds: [caro] })).status).toBe(201);
      const list = (await trainer.get(`/clients/${caro}/routines`)).body as Routine[];
      expect(list.map((r) => r.status).sort()).toEqual(['active', 'archived']);
    });

    it('la nutricionista ve la lista pero no asigna; otra organización no usa la plantilla ni los clientes', async () => {
      expect(idsOf(await rows(nutri))).toContain(caro);
      expect((await nutri.post('/training/assignments', { templateId: template.id, clientIds: [caro] })).status).toBe(403);
      expect((await other.post('/training/assignments', { templateId: template.id, clientIds: [caro] })).status).toBe(404);
      expect(await rows(other)).toHaveLength(0);
      expect(idsOf(await rows(owner))).toContain(ajeno);
      expect((await ana.portal.get('/training/clients')).status).toBe(403);
    });
  });

  describe('el entrenador crea sus rutinas y plantillas (D174)', () => {
    it('crea la rutina de su cliente en blanco o copiando la vigente, y no la de un cliente ajeno', async () => {
      const mine = await owner.post('/clients', { firstName: 'Eva', lastName: 'Crea' });
      const ajeno = await owner.post('/clients', { firstName: 'Fito', lastName: 'Crea' });
      expect((await owner.post(`/clients/${mine.body.id}/care-team`, { membershipId: team[0] })).status).toBeLessThan(300);
      const me = (await trainer.get('/auth/me')).body.user.id as string;

      const blank = await trainer.post(`/clients/${mine.body.id}/routines`, { name: null, fromId: null });
      expect(blank.status, JSON.stringify(blank.body)).toBe(201);
      expect(blank.body).toMatchObject({ name: 'Rutina de entrenamiento', status: 'draft', createdBy: me, sessions: [] });
      const saved = await trainer.put(`/clients/${mine.body.id}/routines/${blank.body.id}`, {
        name: 'Fuerza 3 días',
        sessions: [{ name: 'Torso', exercises: [{ exerciseId: squat.id, sets: 3, reps: '12' }] }],
      });
      expect(saved.status, JSON.stringify(saved.body)).toBe(200);
      expect((await trainer.post(`/clients/${mine.body.id}/routines/${blank.body.id}/publish`)).status).toBe(201);
      const row = (await trainer.get('/training/clients?q=crea')).body.items.find((r: { client: { id: string } }) => r.client.id === mine.body.id);
      expect(row.active).toMatchObject({ id: blank.body.id, name: 'Fuerza 3 días' });

      const copy = await trainer.post(`/clients/${mine.body.id}/routines`, { name: 'Fuerza 4 días', fromId: blank.body.id });
      expect(copy.body).toMatchObject({ name: 'Fuerza 4 días', status: 'draft', version: 2 });
      expect(copy.body.sessions[0].exercises[0]).toMatchObject({ exerciseId: squat.id, reps: '12' });
      expect((await trainer.post(`/clients/${ajeno.body.id}/routines`, { name: 'No' })).status).toBe(404);
    });

    it('las plantillas dicen quién las creó y el entrenador archiva y restaura las suyas', async () => {
      const me = (await trainer.get('/auth/me')).body.user.id as string;
      const tpl = await trainer.post('/routine-templates', { name: 'Base del entrenador' });
      const ownerTpl = await owner.post('/routine-templates', { name: 'Base de la dueña' });
      const list = (await trainer.get('/routine-templates')).body as Array<{ id: string; createdBy: string | null }>;
      expect(list.find((t) => t.id === tpl.body.id)?.createdBy).toBe(me);
      expect(list.find((t) => t.id === ownerTpl.body.id)?.createdBy).not.toBe(me);
      expect((await trainer.post(`/routine-templates/${tpl.body.id}/archive`)).body.status).toBe('archived');
      expect((await trainer.get('/routine-templates?archived=true')).body.map((t: { id: string }) => t.id)).toContain(tpl.body.id);
      expect((await trainer.post(`/routine-templates/${tpl.body.id}/restore`)).body.status).toBe('draft');
      expect((await nutri.post('/routine-templates', { name: 'No puede' })).status).toBe(403);
    });
  });

  describe('portal del cliente', () => {
    let day: WorkoutDay;
    const legs = () => day.sessions.find((s) => s.session.name === 'Día A · Pierna')!;

    it('muestra la rutina del día con lo planificado, imágenes y videos', async () => {
      const res = await ana.portal.get('/portal/training');
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      day = res.body;
      expect(day.editable).toBe(true);
      expect(day.routine?.id).toBe(routine.id);
      expect(legs().planned).toBe(true);
      expect(day.sessions.find((s) => s.session.name === 'Cardio libre')!.planned).toBe(false);
      expect(day.media[squat.id]!.map((m) => m.kind).sort()).toEqual(['image', 'video']);
      // El cliente también puede ver la imagen del ejercicio.
      const imageUrl = (await trainer.get(`/exercises/${squat.id}`)).body.media.find((m: { kind: string }) => m.kind === 'image').url as string;
      expect((await ana.portal.get(imageUrl.replace(/^\/api/, ''))).status).toBe(200);
    });

    it('registra la sesión con sus series y cuenta en la adherencia', async () => {
      const [first, second] = legs().session.exercises;
      const res = await ana.portal.put('/portal/training/log', {
        date: today,
        sessionId: legs().session.id,
        status: 'completed',
        perceivedEffort: 8,
        rating: 4,
        durationMin: 50,
        comment: 'Me costó la última serie.',
        exercises: [
          { routineExerciseId: first!.id, sets: [{ reps: 10, loadKg: 40 }, { reps: '8', loadKg: '42,5' }] },
          { routineExerciseId: second!.id, completed: false },
        ],
      });
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      day = res.body;
      expect(legs().log).toMatchObject({ status: 'completed' });
      expect(legs().log!.exercises[0]!.sets).toEqual([
        { reps: 10, loadKg: 40 },
        { reps: 8, loadKg: 42.5 },
      ]);

      const adherence = await ana.portal.get(`/portal/adherence?from=${today}&to=${today}`);
      expect(adherence.body.days[0]).toMatchObject({ routineId: routine.id, workoutsPlanned: 1, workoutsDone: 1, scorePct: 100, recorded: true });

      // Volver a guardar reemplaza el registro (uno por sesión por día).
      const again = await ana.portal.put('/portal/training/log', { date: today, sessionId: legs().session.id, status: 'skipped' });
      expect(again.status).toBe(200);
      day = again.body;
      expect(legs().log).toMatchObject({ status: 'skipped', exercises: [] });
      const after = await ana.portal.get(`/portal/adherence?from=${today}&to=${today}`);
      expect(after.body.days[0]).toMatchObject({ workoutsPlanned: 1, workoutsDone: 0, scorePct: 0 });
    });

    it('valida el día, la sesión y los ejercicios', async () => {
      const sessionId = legs().session.id;
      expect((await ana.portal.put('/portal/training/log', { date: addDaysIso(today, 1), sessionId })).status).toBe(400);
      expect((await ana.portal.put('/portal/training/log', { date: addDaysIso(today, -5), sessionId })).status).toBe(400);
      expect((await ana.portal.put('/portal/training/log', { date: today, sessionId: '0190f3a0-0000-7000-8000-000000000009' })).status).toBe(404);
      const otherSessionExercise = day.sessions.find((s) => s.session.name === 'Día B · Zona media')!.session.exercises[0]!.id;
      const wrong = await ana.portal.put('/portal/training/log', { date: today, sessionId, exercises: [{ routineExerciseId: otherSessionExercise }] });
      expect(wrong.status).toBe(400);
      // Una sesión libre se puede registrar cualquier día.
      const free = day.sessions.find((s) => s.session.name === 'Cardio libre')!.session.id;
      expect((await ana.portal.put('/portal/training/log', { date: addDaysIso(today, -1), sessionId: free, status: 'completed' })).status).toBe(200);
    });

    it('la semana trae lo registrado cada día, solo del cliente y con un rango corto (D164)', async () => {
      const from = addDaysIso(today, -6);
      const res = await ana.portal.get(`/portal/training/week?from=${from}&to=${today}`);
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      expect(res.body.today).toBe(today);
      const logs = res.body.logs as Array<{ date: string; sessionId: string; status: string }>;
      expect(logs.map((l) => l.date)).toEqual([addDaysIso(today, -1), today]);
      expect(logs.find((l) => l.date === today)).toMatchObject({ sessionId: legs().session.id, sessionName: 'Día A · Pierna', status: 'skipped' });
      expect((await ana.portal.get(`/portal/training/week?from=${addDaysIso(today, -20)}&to=${today}`)).status).toBe(400);
      expect((await ana.portal.get(`/portal/training/week?from=${today}&to=${from}`)).status).toBe(400);
      expect((await trainer.get(`/portal/training/week?from=${from}&to=${today}`)).status).toBe(403);
    });

    it('el equipo ve el historial sin editarlo y otra organización no lo ve', async () => {
      const history = await trainer.get(`/clients/${ana.id}/workouts`);
      expect(history.status).toBe(200);
      expect(history.body.items.map((l: { performedOn: string }) => l.performedOn)).toEqual([today, addDaysIso(today, -1)]);
      expect(history.body.items[0].sessionName).toBe('Día A · Pierna');
      const overview = await trainer.get('/training/clients?q=ana');
      expect(overview.body.items.find((r: { client: { id: string } }) => r.client.id === ana.id).lastWorkout).toMatchObject({ performedOn: addDaysIso(today, -1), sessionName: 'Cardio libre' });
      const paged = await trainer.get(`/clients/${ana.id}/workouts?limit=1`);
      const next = await trainer.get(`/clients/${ana.id}/workouts?limit=1&cursor=${paged.body.nextCursor}`);
      expect(next.body.items[0].performedOn).toBe(addDaysIso(today, -1));
      const memberDay = await trainer.get(`/clients/${ana.id}/workouts/day?date=${today}`);
      expect(memberDay.body.editable).toBe(false);
      expect((await trainer.put('/portal/training/log', { date: today, sessionId: legs().session.id })).status).toBe(403);
      expect((await other.get(`/clients/${ana.id}/workouts`)).status).toBe(404);

      const removed = await ana.portal.post('/portal/training/log/remove', { date: today, sessionId: legs().session.id });
      expect(removed.status).toBe(200);
      day = removed.body;
      expect(legs().log).toBeNull();
    });

    it('sin rutina vigente no se registra', async () => {
      const beto = await portalFor(app, owner, slug, 'Beto');
      const res = await beto.portal.get('/portal/training');
      expect(res.body.routine).toBeNull();
      expect((await beto.portal.put('/portal/training/log', { date: today, sessionId: legs().session.id })).status).toBe(409);
    });
  });
});
