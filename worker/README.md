# Intermediario de vuelos (Cloudflare Worker)

`vuelos.js` recibe `GET /flight?n=FR4250&d=2026-11-19`, consulta AeroDataBox
(RapidAPI) con la clave guardada como secreto `RAPIDAPI_KEY` y devuelve un
resumen: aerolínea, origen, destino, horas programadas, estimadas y reales,
terminal y estado. Guarda cada respuesta 5 minutos en caché para gastar menos
consultas, y solo acepta peticiones desde rutivo.github.io.

Una vez desplegado, pon su dirección en `FLIGHT_API` dentro de `js/config.js`.

## Avisos con la app cerrada (Web Push)

`POST /avisos` (solo desde rutivo.github.io) recibe la suscripción de
notificaciones del móvil y su lista de avisos de las próximas horas. Cada móvil
tiene su «despertador» (Durable Object `Avisos`, en `avisos.js`) que:

- envía cada aviso a su hora (Web Push cifrado, `push.js`, sin librerías);
- en los «Sal ya» de recogidas en el aeropuerto, revisa el vuelo 90 y 35 min
  antes y, si se retrasa o adelanta, mueve la salida y avisa del cambio;
- borra todo cuando el móvil se da de baja o la suscripción caduca.

Solo envía a los servicios de notificaciones de Apple, Google, Mozilla y
Microsoft. Secretos: `VAPID_PRIVATE` (clave privada JWK). La pública está en
`js/config.js` (`PUSH_PUBLIC_KEY`). Despliegue: módulos `vuelos.js` (principal),
`avisos.js` y `push.js`, con el enlace `AVISOS` → clase `Avisos`.

## Asistente con Gemini (`POST /ia`)

`ia.js` conecta el asistente con Gemini. La app manda la conversación con el
token de sesión de Firebase del conductor; el Worker comprueba la firma del
token, aplica los cupos, pone las instrucciones de Rutivo y la lista de
herramientas, y pregunta a Gemini (API oficial de Google, punto compatible
`v1beta/openai`). Gemini solo **propone** herramientas: la app las ejecuta con
los datos del propio conductor y pide confirmación antes de apuntar nada.

Secretos y variables (Cloudflare → Workers → rutivo-vuelos → Settings → Variables):

| Nombre | Tipo | Valor |
|---|---|---|
| `GEMINI_API_KEY` | **Secreto** | La clave de Google AI Studio (de pago, con tope de gasto) |
| `GEMINI_MODEL_RAPIDO` | Texto (opcional) | Por defecto `gemini-2.5-flash-lite` |
| `GEMINI_MODEL_LISTO` | Texto (opcional) | Por defecto `gemini-2.5-flash` |
| `IA_DIA` / `IA_MINUTO` | Texto (opcional) | Preguntas por conductor al día (80) y por minuto (8) |
| `IA_TOKENS_DIA` / `IA_GLOBAL_DIA` | Texto (opcional) | Palabras por conductor al día (80.000) y preguntas de todos al día (3.000) |

Los cupos se guardan en el mismo «despertador» (`AVISOS`, Durable Object) con
nombres `ia:…`: no hace falta crear nada nuevo. Sin `GEMINI_API_KEY`, `/ia`
responde «off» y la app sigue con su asistente de siempre. Despliegue: módulos
`vuelos.js` (principal), `avisos.js`, `push.js` e **`ia.js`**.

## Voz en directo (`POST /voz`)

Mismo control que `/ia` (sesión con email confirmado y cupos; una conversación cuenta
como 5 preguntas). Crea en Google un **pase temporal** de un solo uso (1 minuto para
empezar, 30 de conversación) con las instrucciones de Rutivo y sus herramientas
**fijadas** dentro, y se lo da al móvil. El audio va del móvil a Google con ese pase
(`wss://generativelanguage.googleapis.com`, Gemini Live); la clave nunca sale del Worker.

Variables opcionales: `GEMINI_LIVE_MODEL` (por defecto `gemini-2.5-flash-native-audio-latest`)
y `GEMINI_LIVE_VOICE` (por defecto `Kore`).
