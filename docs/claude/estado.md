# Decisiones y pendientes (actualizar al cerrar cada tema)

- Gráficas y asistente cuentan la gasolina desde `S.mov` (categoría), no desde tickets.
- App Check registrado, sin aplicar (23/11: ~40 % verificado). Aplicar solo con >~95 % y su permiso.
- Enlaces sin uid (`be4c44d`): publicar app primero; luego él pega las reglas (la app tolera las dos versiones).
- Pendiente: copias Firestore (plan Blaze, de pago), pagos/suscripciones, Verifactu (autónomos jul. 2027), NIF en aviso legal.
- Asistente de voz ESCONDIDO (`js/config.js` → `ASSISTANT_ENABLED = false`): código intacto; poner `true` para volver a enseñarlo. Las pruebas lo siguen probando (su config no lo trae).
- «Oye Rutivo» sin reinicios (iPhone: solo reconocedor ligero 'base', oido.js): CONFIRMADO por el titular en su iPhone (30/11/2026).
- Rutivo Fortress (`223bd1f`, publicado `40584cb`): reglas nuevas (sesiones `nb`/auth_time, `seg`, `sec`, enlaces sin uid) PEGADAS por el titular en Firebase (03/12/2026). Antes tenía las reglas antiguas de enlaces con «o».
- Actualizaciones por partes (`eb40ce9`): HASHES por archivo en sw.js (npm run version); el móvil reutiliza lo que no cambia. Arreglo de arranque.e2e intermitente.
- Rama de producción protegida con ruleset (4 checks obligatorios, sin borrado ni force push), creado por el titular. CI ya no publica la huella: solo la comprueba.
- Equipo de agentes ESCONDIDO (16/12/2026, rama `mejora/orden-pantallas`): `js/config.js` → `AGENTS_ENABLED = false`. El motor sigue igual (recomendaciones, Zonas, Radar, Ruti, Comandos); se esconden robots, estados y animaciones. Inicio: una recomendación + semana y €/hora; «Ver análisis» va a la pestaña Análisis; el centro de operaciones queda en Zonas · Detalle · Comandos. `true` lo deja como antes. Prueba: `tests/e2e/orden-pantallas.e2e.cjs`.
