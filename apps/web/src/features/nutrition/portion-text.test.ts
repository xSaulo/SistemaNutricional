import { describe, expect, it } from 'vitest';
import { amountText, itemLabel, mergeItems, portionText } from './portion-text';

describe('portionText', () => {
  it('con una porción deja la medida como está', () => {
    expect(portionText(1, '1 onza (unas 23 unidades)')).toBe('1 onza (unas 23 unidades)');
    expect(portionText(1, '1/4 de unidad')).toBe('1/4 de unidad');
  });
  it('multiplica y pone el plural', () => {
    expect(portionText(2, '1 taza')).toBe('2 tazas');
    expect(portionText(2, '1 unidad mediana')).toBe('2 unidades medianas');
    expect(portionText(3, '1 taza en trozos')).toBe('3 tazas en trozos');
    expect(portionText(2, '1 onza (unas 23 unidades)')).toBe('2 onzas (unas 46 unidades)');
    expect(portionText(1.5, '1 rebanada')).toBe('1 ½ rebanadas');
  });
  it('fracciones', () => {
    expect(portionText(2, '1/4 de unidad')).toBe('½ de unidad');
    expect(portionText(4, '1/4 de unidad')).toBe('1 unidad');
    expect(portionText(3, '1/2 taza')).toBe('1 ½ tazas');
    expect(portionText(0.5, '1 taza')).toBe('½ taza');
  });
  it('medida sin número', () => {
    expect(portionText(2, 'puño')).toBe('2 × puño');
  });
  it('amountText', () => {
    expect(amountText(0.25)).toBe('¼');
    expect(amountText(2)).toBe('2');
    expect(amountText(1.2)).toBe('1,2');
  });
});

describe('itemLabel y mergeItems', () => {
  const arroz = {
    id: 'a',
    foodId: 'f1',
    foodName: 'Arroz blanco cocido',
    description: null,
    quantity: 1,
    unit: 'portion' as const,
    portionId: 'p1',
    portionName: '1 taza',
    grams: 158,
    energyKcal: 205,
    proteinG: 4.3,
    carbsG: 44.6,
    fatG: 0.5,
  };
  it('sin «1 ×»', () => {
    expect(itemLabel(arroz)).toBe('1 taza de arroz blanco cocido (158 g)');
    expect(itemLabel({ ...arroz, unit: 'g', quantity: 100, portionId: null, portionName: null, grams: 100 })).toBe('100 g de arroz blanco cocido');
  });
  it('junta las líneas iguales y suma', () => {
    const merged = mergeItems([arroz, { ...arroz, id: 'b' }]);
    expect(merged).toHaveLength(1);
    expect(merged[0]!.quantity).toBe(2);
    expect(merged[0]!.grams).toBe(316);
    expect(merged[0]!.energyKcal).toBe(410);
    expect(itemLabel(merged[0]!)).toBe('2 tazas de arroz blanco cocido (316 g)');
  });
  it('no junta si cambia la medida o hay indicación', () => {
    expect(mergeItems([arroz, { ...arroz, id: 'b', portionId: 'p2' }])).toHaveLength(2);
    expect(mergeItems([arroz, { ...arroz, id: 'b', description: 'sin sal' }])).toHaveLength(2);
  });
});
