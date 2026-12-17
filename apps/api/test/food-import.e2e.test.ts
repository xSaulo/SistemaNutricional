import type { INestApplication } from '@nestjs/common';
import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { importFoods, parseFoodCsv } from '../src/database/food-import';
import { runSeeds } from '../src/database/migrator';
import { createTestApp, uniq } from './app';
import { Browser, newOrganization } from './helpers';
import { ownerUrl, TEST_DB } from './test-env';

type Group = { code: string; name: string; exchangeKcal: number; exchangeProteinG: number; exchangeCarbsG: number; exchangeFatG: number };
type Food = {
  id: string;
  name: string;
  groupCode: string | null;
  kcal100g: number;
  carbs100g: number | null;
  fiber100g: number | null;
  allergenCodes: string[];
};

describe('Tablas de composición e intercambios', () => {
  let app: INestApplication;
  let owner: Browser;
  let pg: Client;

  beforeAll(async () => {
    app = await createTestApp();
    owner = await newOrganization(app, uniq('tca'));
    pg = new Client({ connectionString: ownerUrl(TEST_DB) });
    await pg.connect();
  });
  afterAll(async () => {
    await pg?.query("DELETE FROM foods WHERE organization_id IS NULL AND source = 'prueba_tca'");
    await pg?.end();
    await app?.close();
  });

  it('trae los intercambios de la ADA con lácteos y proteínas separados por grasa', async () => {
    const groups: Group[] = (await owner.get('/food-groups')).body;
    const by = new Map(groups.map((g) => [g.code, g]));
    expect(groups.map((g) => g.code)).toEqual([
      'starch',
      'vegetable',
      'fruit',
      'dairy',
      'dairy_reduced',
      'dairy_whole',
      'protein_lean',
      'protein',
      'protein_high',
      'fat',
      'sugar',
    ]);
    expect(by.get('starch')).toMatchObject({ exchangeKcal: 80, exchangeProteinG: 3, exchangeCarbsG: 15, exchangeFatG: 1 });
    expect(by.get('dairy')).toMatchObject({ name: 'Lácteos descremados', exchangeKcal: 100, exchangeProteinG: 8, exchangeCarbsG: 12 });
    expect(by.get('dairy_whole')).toMatchObject({ exchangeKcal: 160, exchangeFatG: 8 });
    expect(by.get('protein_lean')).toMatchObject({ exchangeKcal: 45, exchangeProteinG: 7, exchangeFatG: 2 });
    expect(by.get('protein')).toMatchObject({ exchangeKcal: 75, exchangeFatG: 5 });
    expect(by.get('protein_high')).toMatchObject({ exchangeKcal: 100, exchangeFatG: 8 });

    const milk: Food = (await owner.get('/foods?q=leche entera')).body.items[0];
    expect(milk.groupCode).toBe('dairy_whole');
    const chicken: Food = (await owner.get('/foods?q=pechuga')).body.items[0];
    expect(chicken.groupCode).toBe('protein_lean');
  });

  it('trae los alimentos costarricenses de INCIENSA', async () => {
    const tacaco: Food = (await owner.get('/foods?q=tacaco')).body.items[0];
    expect(tacaco).toMatchObject({ name: 'Tacaco crudo', groupCode: 'vegetable', kcal100g: 73, carbs100g: 15.9, fiber100g: 2.5 });
    const cambute: Food = (await owner.get('/foods?q=cambute')).body.items[0];
    expect(cambute).toMatchObject({ groupCode: 'protein_lean', allergenCodes: ['mollusks'] });
    const pejibaye = (await owner.get('/foods?q=pejibaye')).body.items as Food[];
    expect(pejibaye).toHaveLength(8);
  });

  it('volver a correr los catálogos no duplica alimentos', async () => {
    const count = async () => Number((await pg.query("SELECT count(*) FROM foods WHERE organization_id IS NULL AND source = 'inciensa_2006'")).rows[0].count);
    const before = await count();
    expect(before).toBe(70);
    await runSeeds(ownerUrl(TEST_DB));
    expect(await count()).toBe(before);
  });

  it('lee el CSV de una tabla y avisa de cada fila con problemas', () => {
    const ok = parseFoodCsv(
      '\ufeffCódigo;Nombre;Grupo;Kcal;Proteína;Carbohidratos;Grasa;Fibra;Azúcares;Sodio_mg\n' +
        '01001;"Arroz, blanco; cocido";starch;130;2,7;28,2;0,3;0,4;0,1;1\n' +
        '01002;Chayote;vegetable;24;0,6;5,1;na;2,8;;\n',
    );
    expect(ok.errors).toEqual([]);
    expect(ok.rows).toEqual([
      { ref: '01001', name: 'Arroz, blanco; cocido', group: 'starch', kcal: 130, protein: 2.7, carbs: 28.2, fat: 0.3, fiber: 0.4, sugar: 0.1, sodiumMg: 1 },
      { ref: '01002', name: 'Chayote', group: 'vegetable', kcal: 24, protein: 0.6, carbs: 5.1, fat: null, fiber: 2.8, sugar: null, sodiumMg: null },
    ]);

    const bad = parseFoodCsv('codigo,nombre,grupo,kcal\nx1,Uno,volar,10\nx1,Dos,,20\nx3,,,abc\nx4,Cuatro,,\n');
    expect(bad.errors).toEqual([
      'Línea 2: el grupo «volar» no existe (usá uno de: starch, vegetable, fruit, dairy, dairy_reduced, dairy_whole, protein_lean, protein, protein_high, fat, sugar).',
      'Línea 4: falta el nombre; kcal «abc» no es un número entre 0 y 950.',
      'Línea 5: faltan las kcal.',
    ]);
    expect(bad.rows.map((r) => r.ref)).toEqual(['x1']);
    expect(parseFoodCsv('codigo,nombre\n1,A\n').errors).toEqual(['Faltan columnas en el encabezado: kcal.']);
  });

  it('carga la tabla por lotes y al repetirla actualiza sin duplicar', async () => {
    const rows = Array.from({ length: 1500 }, (_, i) => ({
      ref: `T${i}`,
      name: `Alimento de prueba ${i}`,
      group: i % 2 ? ('fruit' as const) : null,
      kcal: 50,
      protein: 1,
      carbs: 12,
      fat: null,
      fiber: 2,
      sugar: null,
      sodiumMg: 3,
    }));
    expect(await importFoods(pg, 'prueba_tca', rows)).toEqual({ inserted: 1500, updated: 0 });
    rows[0]!.kcal = 55;
    expect(await importFoods(pg, 'prueba_tca', rows)).toEqual({ inserted: 0, updated: 1500 });
    const food: Food = (await owner.get('/foods?q=alimento de prueba 0&limit=1')).body.items[0];
    expect(food).toMatchObject({ name: 'Alimento de prueba 0', kcal100g: 55, groupCode: null });
    await expect(importFoods(pg, 'INCAP 2018', rows)).rejects.toThrow('nombre corto');
  });
});
