import webpush from 'web-push';

/** Genera el par de llaves VAPID para el push de la PWA. Se pegan en el .env una sola vez. */
const keys = webpush.generateVAPIDKeys();
console.log(`VAPID_PUBLIC_KEY=${keys.publicKey}`);
console.log(`VAPID_PRIVATE_KEY=${keys.privateKey}`);
console.log('# Guardá la privada como un secreto. Si cambian, los dispositivos tienen que volver a activar el push.');
