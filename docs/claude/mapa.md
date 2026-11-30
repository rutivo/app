# Mapa técnico de Rutivo (consultar solo si la tarea lo necesita)

- Vanilla JS, módulos ES, sin build. Arranque/pestañas: `js/main.js` (Caja `hoy`, Transfer `tr`, Gasolina `ga`, Facturas `fa`, Panel `pa`, Cuenta `cu`).
- Estado: `js/store.js` (`S`: mov, srv, gas, huc*, prv, jor, fac, cli, cfg) → localStorage + `js/cloud.js` (sync)
  + `js/sync/{shards,merge}.js` (trozos por mes, transacción con marca, fusión). *huc: Hucha quitada de la UI, datos conservados.
- Firebase: `js/backend/firebase.js` (auth, userStore, putLink/removeLink). Reglas `firestore.rules`
  (copia en `CONFIGURAR-NUBE.md`: actualizarla si cambian; también `tests/e2e/firebase-falso.cjs` y `tests/rules/reglas.test.mjs`).
- Vistas: `js/views/*.js`. Lógica pura testeable en `js/*.js` (graficas, panel, enlace, mensajes, money, report, trips, flightStatus, compensa…).
- Enlace cliente: `cliente.html` + `js/cliente.js` + `js/enlace.js`. Corto: `enlaces/{id20}` + marca `users/{uid}/enlaces/{id}`.
- Asistente: `js/asistente.js` (reglas/regex, sin LLM; `ask()` puro), acciones `js/vozAcciones.js`; voz `js/oido.js`+`oidoWorker.js`
  (Whisper small para órdenes, base para «Oye Rutivo»), `despertar.js`, `kws.js`, `microfono.js`.
- Worker Cloudflare (`worker/`): vuelos (AeroDataBox) y avisos push. Config pública: `js/config.js`.
- Tema Futurista (por defecto): `js/theme.js` (data-theme="elegante" + data-fx="neon"), CSS al final de `css/styles.css`, piezas `.fx-only` en `js/views/caja.js` (#fxst, anillo, gráfica).
- Enjambre (un solo motor): `js/enjambre.js` (8 agentes: coordinador, datos, zonas, predictor, rentabilidad, eventos, aprendizaje, supervisión;
  estados terminado/esperando/error, «pausado» si `S.cfg.enj.auto === false`; `approve()` = máx. 3 conclusiones, una por tema; memoria
  `onLearn` → S.cfg.radar y `onMemory` → S.cfg.zon {ml, pred}). Zonas `js/zonas.js` (+ `zonasCaptura.js`: `h`/`z` en cobros si S.cfg.zon.on),
  calendario/festivos `js/calendario.js`. Comandos `js/enjambreComandos.js` (S.cfg.cmds). Vista `js/views/enjambre.js` (+ pestaña Zonas
  `js/views/zonas.js`, mapa Leaflet de vendor/). Gancho en `views/asistente.js` → swarmTurn().
- Radar (ahora dentro del enjambre → Análisis): `js/radar.js` (rentabilidad, previsión, auditor de datos), `js/radarAnalista.js` (6 analistas + coordinador + aprendizaje en `S.cfg.radar`),
  `js/radarSim.js` (simulador, sin escribir), vista `js/views/radar.js`. Dinero solo de `S.mov`; `S.gas` litros, `S.jor` horas/km, `S.srv` hora/proveedor.
- Seguridad: `SEGURIDAD.md`. Aviso legal y privacidad: `legal.html`.
- Ruti (compañero): personalidad `js/companero.js` (S.cfg.cp: name, short, hidden, nudges de hoy), cara/anillo/avisos `js/views/companero.js`;
  en el centro de operaciones sustituye a los robots (oculto → robots). Habla con `openAssistant(undefined, false, {companion:true})` (mismo asistente).
  Mapa de la pantalla principal: `#enj` = tarjeta Rutivo Predict (views/enjambre.js paintMini). Mi mejor jornada: `js/mejorJornada.js` + Análisis.
