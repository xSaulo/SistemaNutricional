-- Guías de la plataforma para los clientes (organization_id NULL). Se puede
-- correr varias veces: actualiza el texto de las que existen y agrega las que
-- faltan. Las organizaciones las usan tal cual o las copian para ajustarlas
-- (D95). Los pesos de «Equivalencias» son aproximados, de la base de datos de
-- alimentos del USDA (FoodData Central).

INSERT INTO learning_resources (id, organization_id, code, category, title, summary, body_md, is_published, sort_order)
VALUES
('0193f2a0-0000-7000-8000-0000000d0001', NULL, 'weigh_food', 'food_weighing',
 'Cómo pesar tus alimentos',
 'Usá la balanza de cocina con la tara para pesar solo lo que te vas a comer.',
$md$![Balanza de cocina con un plato encima](ilustracion:balanza)

Tu plan dice cuántos gramos van de algunos alimentos. Con una balanza de cocina digital lo medís en un momento.

## Lo que necesitás
- Una balanza de cocina digital que marque de gramo en gramo.
- Un plato o un recipiente.

## Paso a paso
1. Poné la balanza en una superficie plana y encendela.
2. Colocá el plato vacío encima.
3. Apretá el botón **TARA** (o «cero») para que marque 0 g con el plato puesto.
4. Agregá el alimento poco a poco hasta llegar a los gramos de tu plan.
5. Si vas a servir otro alimento en el mismo plato, volvé a apretar **TARA** antes de agregarlo.

![La balanza marca 0 g después de apretar tara](ilustracion:tara)

## ¿Crudo o cocido?
El peso cambia mucho al cocinar: el arroz y la pasta absorben agua y pesan más; la carne pierde agua y pesa menos. Fijate si tu plan dice **crudo** o **cocido** y pesalo así. Si no lo dice, preguntale a tu nutricionista.

> Pesá solo la parte que te vas a comer: sin hueso, sin cáscara y sin el líquido de la lata.

## Consejos
- Las primeras semanas pesá todo; con la práctica vas a calcular a ojo mucho mejor.
- Si comés fuera de casa, usá la guía de porciones con la mano.
- Si los números saltan o no vuelven a cero, revisá las baterías.$md$,
 true, 10),

('0193f2a0-0000-7000-8000-0000000d0002', NULL, 'measuring_cups', 'portion_guide',
 'Tazas y cucharas medidoras',
 'Cuánto es una taza, una cucharada y una cucharadita, y cómo medir al ras.',
$md$![Juego de tazas medidoras](ilustracion:tazas)

Cuando tu plan dice «taza» o «cucharada», se refiere a las tazas y cucharas **medidoras**, no a la taza del café ni a la cuchara de la sopa.

## Las medidas
| Medida | Equivale a |
|---|---|
| 1 taza | 240 ml |
| ½ taza | 120 ml |
| ⅓ taza | 80 ml |
| ¼ taza | 60 ml |
| 1 cucharada | 15 ml (3 cucharaditas) |
| 1 cucharadita | 5 ml |

![Cuchara y cucharadita medidoras](ilustracion:cucharas)

## Cómo medir
- **Sólidos** (arroz, avena, frijoles): llená la taza y pasá un cuchillo por el borde para dejarla **al ras**, sin apretar.
- **Líquidos** (leche, aceite): poné la taza en una superficie plana y mirá la marca a la altura de los ojos.
- **Cucharadas y cucharaditas**: también al ras, salvo que el plan diga «colmada».

> Una taza de café de la casa puede tener entre 150 y 350 ml. Si no tenés tazas medidoras, medí una vez cuánto le cabe a la tuya con un vaso medidor.$md$,
 true, 20),

('0193f2a0-0000-7000-8000-0000000d0003', NULL, 'hand_portions', 'portion_guide',
 'Porciones con la mano',
 'Para calcular cuando no tenés balanza ni tazas: la palma, el puño, la mano ahuecada y el pulgar.',
$md$Tu mano siempre está con vos y su tamaño va de acuerdo con tu cuerpo. Sirve para calcular cuando comés fuera de casa o no tenés balanza. Es una aproximación: lo que diga tu plan manda.

| Parte de la mano | Sirve para | Más o menos |
|---|---|---|
| La palma, sin los dedos | Carne, pollo, pescado, huevos | 1 porción de proteína |
| El puño cerrado | Verduras, frutas picadas | 1 taza |
| La mano ahuecada | Arroz, pasta, frijoles, cereales | ½ taza |
| El pulgar completo | Aceite, mantequilla de maní, aguacate | 1 cucharada |
| La punta del pulgar | Mantequilla, aceite | 1 cucharadita |

![La palma: una porción de proteína](ilustracion:mano-palma)

![El puño: una taza](ilustracion:mano-puno)

![La mano ahuecada: media taza](ilustracion:mano-ahuecada)

![El pulgar: una cucharada](ilustracion:pulgar)

> Si tu mano es muy grande o muy pequeña, comparala una vez con la taza medidora para saber cuánto te rinde.$md$,
 true, 30),

('0193f2a0-0000-7000-8000-0000000d0004', NULL, 'household_equivalents', 'portion_guide',
 'Equivalencias de medidas caseras',
 'Cuánto pesa más o menos una taza o una cucharada de alimentos comunes.',
$md$Si tu plan da gramos y solo tenés tazas, o al revés, esta tabla te ayuda. Son pesos aproximados: cambian según la marca y cómo se prepare.

| Alimento | Medida | Más o menos |
|---|---|---|
| Arroz blanco cocido | 1 taza | 160 g |
| Frijoles negros cocidos | 1 taza | 170 g |
| Pasta cocida | 1 taza | 140 g |
| Papa cocida en cubos | 1 taza | 155 g |
| Avena en hojuelas, cruda | ½ taza | 40 g |
| Leche | 1 taza | 245 g |
| Aceite | 1 cucharada | 14 g |
| Mantequilla de maní | 1 cucharada | 16 g |
| Azúcar | 1 cucharadita | 4 g |

> Si tu plan dice gramos, la balanza es lo más exacto. Usá esta tabla cuando no la tengás a mano.$md$,
 true, 40),

('0193f2a0-0000-7000-8000-0000000d0005', NULL, 'daily_water', 'hydration',
 'El agua del día',
 'Cuánto es un vaso y una botella, e ideas para llegar a tu meta.',
$md$![Vaso y botella de agua](ilustracion:vaso)

Tu plan puede tener una meta de agua por día. Cada vez que tomés, registralo en «Mi día».

| Recipiente | Más o menos |
|---|---|
| 1 vaso | 250 ml |
| 1 botella pequeña | 500 ml |
| 1 botella grande | 1 litro |

## Ideas para llegar a la meta
- Tené una botella a mano y llenala en la mañana.
- Tomá un vaso con cada comida.
- Si hace calor o entrenás, puede que necesités más: preguntale a tu equipo.$md$,
 true, 50),

('0193f2a0-0000-7000-8000-0000000d0006', NULL, 'balanced_plate', 'general',
 'El plato balanceado',
 'Una forma sencilla de servir el plato cuando comés fuera de casa.',
$md$![Plato dividido en partes](ilustracion:plato)

Cuando no podés seguir el plan al pie de la letra, por ejemplo en un almuerzo fuera de casa, esta guía te ayuda a servir un plato parecido. Tu plan sigue siendo lo principal.

- **La mitad del plato**: verduras y ensalada.
- **Un cuarto**: proteína (carne, pollo, pescado, huevo o frijoles).
- **Un cuarto**: carbohidratos (arroz, papa, tortilla, pasta).
- **Poquita grasa**: el aceite de la ensalada o un poco de aguacate.

> Si tenés dudas de cómo cambiar una comida del plan, escribile a tu nutricionista.$md$,
 true, 60)
ON CONFLICT (id) DO UPDATE SET
  category = EXCLUDED.category, title = EXCLUDED.title, summary = EXCLUDED.summary,
  body_md = EXCLUDED.body_md, is_published = EXCLUDED.is_published, sort_order = EXCLUDED.sort_order;
