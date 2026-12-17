-- Grupos musculares y biblioteca inicial de ejercicios de la plataforma
-- (organization_id NULL). Se puede correr varias veces: actualiza lo que existe
-- y agrega lo que falta; nunca borra, porque las rutinas guardadas apuntan aquí.
--
-- Los ejercicios de la plataforma no traen videos: cada organización agrega sus
-- propios enlaces de YouTube e imágenes a cualquier ejercicio (D63).

INSERT INTO muscle_groups (code, name, body_region, sort_order) VALUES
  ('chest',       'Pecho',              'upper',     10),
  ('back',        'Espalda',            'upper',     20),
  ('shoulders',   'Hombros',            'upper',     30),
  ('biceps',      'Bíceps',             'upper',     40),
  ('triceps',     'Tríceps',            'upper',     50),
  ('forearms',    'Antebrazos',         'upper',     60),
  ('core',        'Abdomen y core',     'core',      70),
  ('glutes',      'Glúteos',            'lower',     80),
  ('quadriceps',  'Cuádriceps',         'lower',     90),
  ('hamstrings',  'Isquiotibiales',     'lower',    100),
  ('calves',      'Pantorrillas',       'lower',    110),
  ('adductors',   'Aductores',          'lower',    120),
  ('full_body',   'Cuerpo completo',    'full_body',130),
  ('cardio',      'Cardiovascular',     'full_body',140)
ON CONFLICT (code) DO UPDATE SET name = EXCLUDED.name, body_region = EXCLUDED.body_region, sort_order = EXCLUDED.sort_order;

CREATE TEMP TABLE seed_exercises (
  code text PRIMARY KEY, muscle text, name text, equipment text, difficulty text, instructions text, secondary text[]
) ON COMMIT DROP;

INSERT INTO seed_exercises VALUES
  -- Pecho
  ('push_up',            'chest',      'Lagartija (flexión de brazos)',      'Peso corporal', 'beginner',
   'Manos un poco más abiertas que los hombros y cuerpo recto de cabeza a talones. Bajá el pecho casi al piso y empujá hasta extender los brazos.', '{triceps,shoulders,core}'),
  ('bench_press',        'chest',      'Press de banca con barra',           'Barra y banco', 'intermediate',
   'Acostado en el banco, pies firmes en el piso. Bajá la barra controlada hasta el pecho y empujá hasta extender los brazos sin despegar la espalda.', '{triceps,shoulders}'),
  ('db_bench_press',     'chest',      'Press de pecho con mancuernas',      'Mancuernas y banco', 'beginner',
   'Acostado en el banco con una mancuerna en cada mano. Bajá hasta la altura del pecho con los codos a unos 45° y empujá hacia arriba.', '{triceps,shoulders}'),
  ('incline_db_press',   'chest',      'Press inclinado con mancuernas',     'Mancuernas y banco inclinado', 'intermediate',
   'Banco a 30–45°. Bajá las mancuernas hacia la parte alta del pecho y empujá hasta arriba sin chocarlas.', '{shoulders,triceps}'),
  ('chest_fly_machine',  'chest',      'Aperturas en máquina',               'Máquina', 'beginner',
   'Espalda apoyada y codos levemente flexionados. Juntá los brazos al frente apretando el pecho y volvé despacio.', '{shoulders}'),
  -- Espalda
  ('lat_pulldown',       'back',       'Jalón al pecho',                     'Polea alta', 'beginner',
   'Sentado, agarre algo más abierto que los hombros. Llevá la barra a la parte alta del pecho bajando los codos y volvé controlado.', '{biceps}'),
  ('seated_row',         'back',       'Remo sentado en polea',              'Polea baja', 'beginner',
   'Espalda recta y pecho arriba. Llevá el agarre hacia el abdomen juntando los omóplatos y volvé sin redondear la espalda.', '{biceps}'),
  ('db_row',             'back',       'Remo con mancuerna a una mano',      'Mancuerna y banco', 'beginner',
   'Una rodilla y una mano en el banco, espalda plana. Subí la mancuerna hacia la cadera con el codo pegado al cuerpo.', '{biceps}'),
  ('barbell_row',        'back',       'Remo con barra',                     'Barra', 'intermediate',
   'Cadera hacia atrás y torso inclinado con la espalda recta. Llevá la barra al abdomen y bajala controlada.', '{biceps,hamstrings}'),
  ('pull_up',            'back',       'Dominadas',                          'Barra fija', 'advanced',
   'Colgado con agarre prono. Subí hasta pasar la barbilla sobre la barra sin balancearte y bajá hasta extender los brazos.', '{biceps,core}'),
  ('back_extension',     'back',       'Extensión de espalda (hiperextensión)', 'Banco romano', 'beginner',
   'Cadera apoyada en el banco. Bajá el torso con la espalda recta y subí hasta alinearlo con las piernas, sin pasarte.', '{glutes,hamstrings}'),
  -- Hombros
  ('db_shoulder_press',  'shoulders',  'Press de hombro con mancuernas',     'Mancuernas', 'beginner',
   'Sentado o de pie, mancuernas a la altura de los hombros. Empujá hacia arriba sin arquear la espalda y bajá controlado.', '{triceps}'),
  ('lateral_raise',      'shoulders',  'Elevaciones laterales',              'Mancuernas', 'beginner',
   'De pie, codos levemente flexionados. Subí los brazos a los lados hasta la altura de los hombros y bajá despacio.', '{}'),
  ('face_pull',          'shoulders',  'Face pull en polea',                 'Polea con cuerda', 'intermediate',
   'Polea a la altura de la cara. Jalá la cuerda hacia la frente abriendo los codos y apretando la parte de atrás del hombro.', '{back}'),
  -- Brazos
  ('db_curl',            'biceps',     'Curl de bíceps con mancuernas',      'Mancuernas', 'beginner',
   'De pie, codos pegados al cuerpo. Flexioná los brazos sin balancear el torso y bajá controlado.', '{forearms}'),
  ('hammer_curl',        'biceps',     'Curl martillo',                      'Mancuernas', 'beginner',
   'Igual que el curl, con las palmas mirándose entre sí todo el recorrido.', '{forearms}'),
  ('triceps_pushdown',   'triceps',    'Extensión de tríceps en polea',      'Polea alta', 'beginner',
   'Codos pegados al cuerpo. Extendé los brazos hacia abajo hasta estirarlos y volvé sin mover los codos.', '{}'),
  ('bench_dip',          'triceps',    'Fondos en banco',                    'Banco', 'beginner',
   'Manos en el borde del banco detrás del cuerpo. Bajá flexionando los codos hasta unos 90° y subí.', '{chest,shoulders}'),
  -- Core
  ('plank',              'core',       'Plancha',                            'Peso corporal', 'beginner',
   'Antebrazos y puntas de los pies en el piso, cuerpo recto. Apretá abdomen y glúteos y sostené el tiempo indicado.', '{shoulders}'),
  ('side_plank',         'core',       'Plancha lateral',                    'Peso corporal', 'beginner',
   'De lado, apoyado en un antebrazo. Subí la cadera hasta formar una línea recta y sostené.', '{glutes}'),
  ('crunch',             'core',       'Abdominal corto (crunch)',           'Peso corporal', 'beginner',
   'Acostado con rodillas flexionadas. Despegá los hombros del piso contrayendo el abdomen, sin jalar el cuello.', '{}'),
  ('dead_bug',           'core',       'Dead bug',                           'Peso corporal', 'beginner',
   'Boca arriba, brazos al techo y rodillas a 90°. Bajá brazo y pierna contrarios sin despegar la espalda baja del piso.', '{}'),
  ('bird_dog',           'core',       'Bird dog',                           'Peso corporal', 'beginner',
   'En cuatro apoyos. Extendé brazo y pierna contrarios hasta alinearlos con el cuerpo y volvé sin rotar la cadera.', '{glutes,back}'),
  ('mountain_climber',   'core',       'Escaladores',                        'Peso corporal', 'intermediate',
   'En posición de lagartija, llevá una rodilla hacia el pecho y cambiá de pierna con ritmo, sin subir la cadera.', '{shoulders,cardio}'),
  -- Piernas
  ('bodyweight_squat',   'quadriceps', 'Sentadilla con peso corporal',       'Peso corporal', 'beginner',
   'Pies al ancho de los hombros. Bajá llevando la cadera atrás con el pecho arriba hasta donde mantengas la espalda recta y subí.', '{glutes,hamstrings}'),
  ('goblet_squat',       'quadriceps', 'Sentadilla goblet',                  'Mancuerna o pesa rusa', 'beginner',
   'Sostené la pesa frente al pecho. Bajá en sentadilla con los codos entre las rodillas y subí empujando el piso.', '{glutes,core}'),
  ('back_squat',         'quadriceps', 'Sentadilla con barra',               'Barra y rack', 'advanced',
   'Barra sobre la parte alta de la espalda. Bajá con el pecho arriba y las rodillas siguiendo la línea de los pies; subí sin redondear la espalda.', '{glutes,hamstrings,core}'),
  ('leg_press',          'quadriceps', 'Prensa de piernas',                  'Máquina', 'beginner',
   'Espalda y cadera apoyadas. Bajá la plataforma hasta unos 90° de rodilla y empujá sin bloquear las rodillas.', '{glutes}'),
  ('lunge',              'quadriceps', 'Zancadas',                           'Peso corporal o mancuernas', 'beginner',
   'Da un paso largo y bajá hasta que ambas rodillas queden cerca de 90°. Empujá con la pierna de adelante para volver.', '{glutes,hamstrings}'),
  ('bulgarian_split_squat','quadriceps','Sentadilla búlgara',                'Banco y mancuernas', 'intermediate',
   'Pie de atrás sobre el banco. Bajá con el torso erguido hasta que la rodilla de atrás casi toque el piso y subí.', '{glutes}'),
  ('step_up',            'quadriceps', 'Subida al cajón',                    'Cajón o banco', 'beginner',
   'Apoyá todo el pie en el cajón y subí empujando con esa pierna, sin impulsarte con la de abajo.', '{glutes}'),
  ('leg_extension',      'quadriceps', 'Extensión de cuádriceps',            'Máquina', 'beginner',
   'Sentado con la espalda apoyada. Extendé las rodillas hasta estirar las piernas y bajá despacio.', '{}'),
  ('romanian_deadlift',  'hamstrings', 'Peso muerto rumano',                 'Barra o mancuernas', 'intermediate',
   'Rodillas apenas flexionadas. Llevá la cadera hacia atrás bajando la pesa pegada a las piernas con la espalda recta y volvé apretando glúteos.', '{glutes,back}'),
  ('deadlift',           'hamstrings', 'Peso muerto',                        'Barra', 'advanced',
   'Barra sobre el empeine. Con la espalda recta, empujá el piso con las piernas y extendé cadera y rodillas a la vez.', '{glutes,back,quadriceps}'),
  ('leg_curl',           'hamstrings', 'Curl femoral',                       'Máquina', 'beginner',
   'Acostado o sentado en la máquina. Flexioná las rodillas llevando los talones hacia los glúteos y volvé controlado.', '{calves}'),
  ('hip_thrust',         'glutes',     'Empuje de cadera (hip thrust)',      'Barra o mancuerna y banco', 'intermediate',
   'Espalda alta apoyada en el banco y la pesa sobre la cadera. Subí la cadera hasta alinear tronco y muslos y apretá glúteos arriba.', '{hamstrings}'),
  ('glute_bridge',       'glutes',     'Puente de glúteos',                  'Peso corporal', 'beginner',
   'Acostado con rodillas flexionadas. Subí la cadera apretando glúteos hasta formar una línea de hombros a rodillas.', '{hamstrings,core}'),
  ('hip_abduction',      'glutes',     'Abducción de cadera',                'Máquina o banda elástica', 'beginner',
   'Abrí las piernas contra la resistencia sin mover el torso y volvé despacio.', '{}'),
  ('calf_raise',         'calves',     'Elevación de talones',               'Peso corporal o máquina', 'beginner',
   'De pie, subí sobre las puntas de los pies lo más alto posible y bajá despacio hasta estirar la pantorrilla.', '{}'),
  -- Cuerpo completo y cardio
  ('kettlebell_swing',   'full_body',  'Balanceo con pesa rusa',             'Pesa rusa', 'intermediate',
   'Bisagra de cadera con la espalda recta. Llevá la pesa entre las piernas y proyectala al frente con un empuje fuerte de cadera.', '{glutes,hamstrings,core}'),
  ('burpee',             'full_body',  'Burpee',                             'Peso corporal', 'intermediate',
   'Bajá a cuclillas, llevá los pies atrás a posición de lagartija, volvé y saltá con los brazos arriba.', '{chest,quadriceps,cardio}'),
  ('jumping_jacks',      'cardio',     'Saltos de tijera',                   'Peso corporal', 'beginner',
   'Saltá abriendo piernas y brazos a la vez y volvé a cerrar, con ritmo constante.', '{calves}'),
  ('brisk_walk',         'cardio',     'Caminata rápida',                    'Ninguno', 'beginner',
   'Caminá a un ritmo que te deje hablar pero no cantar, el tiempo indicado.', '{}'),
  ('stationary_bike',    'cardio',     'Bicicleta estacionaria',             'Bicicleta', 'beginner',
   'Asiento a la altura de la cadera. Pedaleá a la intensidad y el tiempo indicados.', '{quadriceps}'),
  ('treadmill_run',      'cardio',     'Trote en banda',                     'Banda', 'intermediate',
   'Trotá con pasos cortos y la mirada al frente, a la velocidad y el tiempo indicados.', '{calves}'),
  ('rope_skipping',      'cardio',     'Saltar la cuerda',                   'Cuerda', 'intermediate',
   'Saltos pequeños sobre las puntas de los pies, girando la cuerda con las muñecas.', '{calves}');

INSERT INTO exercises (organization_id, code, name, primary_muscle_group_id, equipment, difficulty, instructions)
SELECT NULL, s.code, s.name, mg.id, s.equipment, s.difficulty, s.instructions
  FROM seed_exercises s
  JOIN muscle_groups mg ON mg.code = s.muscle
ON CONFLICT (code) WHERE organization_id IS NULL DO UPDATE SET
  name = EXCLUDED.name, primary_muscle_group_id = EXCLUDED.primary_muscle_group_id, equipment = EXCLUDED.equipment,
  difficulty = EXCLUDED.difficulty, instructions = EXCLUDED.instructions;

INSERT INTO exercise_muscle_groups (exercise_id, muscle_group_id, organization_id, is_primary)
SELECT e.id, mg.id, NULL, false
  FROM seed_exercises s
  JOIN exercises e ON e.code = s.code AND e.organization_id IS NULL
  CROSS JOIN LATERAL unnest(s.secondary) AS sec(code)
  JOIN muscle_groups mg ON mg.code = sec.code
ON CONFLICT DO NOTHING;
