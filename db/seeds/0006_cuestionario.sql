-- Plantilla inicial del cuestionario semanal (de la plataforma, organization_id
-- NULL). Se puede correr varias veces: actualiza los textos de las preguntas
-- que existen y agrega las que faltan; nunca borra, porque las respuestas
-- guardadas apuntan a estas preguntas. Las organizaciones la usan tal cual o
-- la copian para hacer la suya (D70).

INSERT INTO questionnaire_templates (id, organization_id, code, family_id, kind, name, description, version, status, published_at)
VALUES ('0193f2a0-0000-7000-8000-00000000c001', NULL, 'weekly_checkin', '0193f2a0-0000-7000-8000-00000000c001',
        'weekly_checkin', 'Cuestionario semanal',
        'Cómo le fue al cliente en la semana: ánimo, energía, sueño, cumplimiento del plan y del entrenamiento, dificultades y qué mejorar.',
        1, 'published', now())
ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, description = EXCLUDED.description;

INSERT INTO questionnaire_questions (template_id, organization_id, key, prompt, question_type, scale_min, scale_max, options, is_required, sort_order)
VALUES
  ('0193f2a0-0000-7000-8000-00000000c001', NULL, 'feeling',            '¿Cómo te sentiste esta semana?',                         'scale',     1, 10, NULL, true,  10),
  ('0193f2a0-0000-7000-8000-00000000c001', NULL, 'energy',             '¿Cómo estuvo tu energía durante el día?',                'scale',     1, 10, NULL, true,  20),
  ('0193f2a0-0000-7000-8000-00000000c001', NULL, 'sleep_quality',      '¿Qué tan bien dormiste?',                                'scale',     1, 10, NULL, true,  30),
  ('0193f2a0-0000-7000-8000-00000000c001', NULL, 'plan_adherence',     '¿Qué tanto pudiste seguir tu plan alimenticio?',         'scale',     1, 10, NULL, true,  40),
  ('0193f2a0-0000-7000-8000-00000000c001', NULL, 'training_adherence', '¿Qué tanto pudiste cumplir con tu entrenamiento?',        'scale',     1, 10, NULL, false, 50),
  ('0193f2a0-0000-7000-8000-00000000c001', NULL, 'difficulties',       '¿Qué se te hizo difícil esta semana?',                   'long_text', NULL, NULL, NULL, false, 60),
  ('0193f2a0-0000-7000-8000-00000000c001', NULL, 'improvements',       '¿Qué podríamos mejorar para la próxima semana?',         'long_text', NULL, NULL, NULL, false, 70),
  ('0193f2a0-0000-7000-8000-00000000c001', NULL, 'comments',           '¿Algo más que nos quieras contar?',                      'long_text', NULL, NULL, NULL, false, 80)
ON CONFLICT (template_id, key) DO UPDATE SET prompt = EXCLUDED.prompt, sort_order = EXCLUDED.sort_order;
