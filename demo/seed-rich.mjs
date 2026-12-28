#!/usr/bin/env node
// Llena la organización demo con datos de muestra para enseñar el sistema.
// Uso:  node demo/seed-rich.mjs              (todo)
//       node demo/seed-rich.mjs team site    (solo esas partes)
import { startSmtp, stopSmtp, log } from './lib.mjs';
import * as A from './parts-a.mjs';
import * as B from './parts-b.mjs';

const STEPS = [
  ['org', A.org], ['consents', A.consentDocs], ['fields', A.customFields], ['team', A.team], ['services', A.services], ['availability', A.availability],
  ['clients', A.clients], ['records', A.records], ['consultations', A.consultations], ['measurements', A.measurements],
  ['plans', A.mealPlans], ['planTemplates', A.mealTemplates], ['routines', A.routines], ['routineTemplates', A.routineTemplates],
  ['portal', B.portal], ['appointments', B.appointments], ['questionnaire', B.questionnaire], ['history', B.history], ['reminders', B.reminders],
  ['chat', B.chat], ['photos', B.photos], ['ai', B.ai], ['privacy', B.privacy], ['guides', B.guides], ['site', B.site], ['extras', B.extras],
];

const only = process.argv.slice(2);
const smtp = await startSmtp();
if (!smtp) log('sin buzón SMTP: las invitaciones no se podrán aceptar');
const failed = [];
for (const [name, fn] of STEPS) {
  if (only.length && !only.includes(name)) continue;
  try {
    await fn();
  } catch (err) {
    failed.push(name);
    console.error(`✗ ${name}: ${err.message}`);
    if (process.env.DEMO_STRICT) break;
  }
}
stopSmtp();
console.log(failed.length ? `Terminó con errores en: ${failed.join(', ')}` : 'Demo lista.');
process.exit(failed.length ? 1 : 0);
