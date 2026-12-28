// Entrada de la demo sin servidor: primero el reloj y las respuestas grabadas, luego la app.
import './clock';
import { installDemo } from './mock';

installDemo()
  .then(() => import('../main'))
  .catch(() => {
    document.body.textContent = 'No se pudo abrir la demostración.';
  });
