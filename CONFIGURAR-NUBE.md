# Activar las cuentas y la nube (Firebase, gratis)

Mientras no hagas esto, la app funciona como siempre: sin cuentas y con los
datos solo en el móvil. Se hace una sola vez y lleva unos 10 minutos.
Se puede hacer desde el móvil, aunque es más cómodo con ordenador.

## 1. Crear el proyecto

1. Entra en **https://console.firebase.google.com** con tu cuenta de Google.
2. Pulsa **Crear un proyecto** (o "Create a project").
3. Nombre: `rutivo`. Pulsa **Continuar**.
4. Desactiva **Google Analytics** (no hace falta) y pulsa **Crear proyecto**.

El plan gratuito ("Spark") no pide tarjeta.

## 2. Activar el registro con email y contraseña

1. En el menú: **Compilación → Authentication** ("Build → Authentication").
2. Pulsa **Comenzar**.
3. En **Método de inicio de sesión**, elige **Correo electrónico/contraseña**.
4. Activa el **primer** interruptor (no hace falta el de "vínculo por correo") y pulsa **Guardar**.
5. Ve a la pestaña **Configuración → Dominios autorizados** y pulsa **Agregar dominio**: `rutivo.github.io`.
6. Opcional: en **Plantillas**, cambia el idioma de los emails a **Español**.

## 3. Crear la base de datos

1. En el menú: **Compilación → Firestore Database**.
2. Pulsa **Crear base de datos**.
3. Ubicación: **eur3 (europe-west)**. Pulsa **Siguiente**.
4. Elige **Iniciar en modo de producción** y pulsa **Crear**.
5. Ve a la pestaña **Reglas**, borra lo que hay y pega esto:

```
rules_version = '2';

// Reglas de seguridad de Rutivo (Firestore).
// - Cada usuario solo puede leer y escribir SUS datos (users/{su uid}/...).
// - Solo se aceptan los documentos que usa la app, con su forma y tamaño.
// - Todo lo demás está cerrado.
service cloud.firestore {
  match /databases/{database}/documents {

    function isOwner(uid) {
      return request.auth != null && request.auth.uid == uid;
    }

    // «Cerrar sesión en todos los dispositivos»: el conductor guarda en users/{uid}/sec/estado
    // la hora (en segundos) desde la que valen las sesiones («nb»). Cualquier sesión iniciada
    // ANTES (otro móvil, un ladrón con la sesión copiada…) ya no puede leer ni escribir nada,
    // aunque su token se siga renovando: auth_time es la hora en que se escribió la contraseña.
    function secPath(uid) {
      return /databases/$(database)/documents/users/$(uid)/sec/estado;
    }
    function fresh(uid) {
      return !exists(secPath(uid)) || request.auth.token.auth_time >= get(secPath(uid)).data.nb;
    }
    function owner(uid) {
      return isOwner(uid) && fresh(uid);
    }

    // ---------- EQUIPO: un titular y sus trabajadores ----------
    // Cada trabajador tiene SU cuenta (sus datos, solo suyos). Al aceptar una invitación hecha para su
    // email, su titular puede LEER (nunca cambiar) su caja y sus jornadas, mientras esté activo.
    function memberPath(t, w) {
      return /databases/$(database)/documents/equipos/$(t)/miembros/$(w);
    }
    function invPath(code) {
      return /databases/$(database)/documents/invitaciones/$(code);
    }
    // ¿Quien pregunta es el titular de este trabajador, con el trabajador activo?
    function teamOwnerOf(w) {
      return request.auth != null && request.auth.uid != w && fresh(request.auth.uid)
        && exists(memberPath(request.auth.uid, w)) && get(memberPath(request.auth.uid, w)).data.on == true;
    }
    // ¿Y además le ha dado permiso para apuntar en su caja y su jornada (selector de usuario)?
    function teamWriter(w) {
      return teamOwnerOf(w) && get(memberPath(request.auth.uid, w)).data.get('pm', {}).get('apuntar', false) == true;
    }
    // Permisos de un trabajador: solo estos, y solo sí/no
    function validPerms(p) {
      return p is map && p.keys().hasOnly(['apuntar', 'srv', 'fac', 'an'])
        && (!('apuntar' in p) || p.apuntar is bool) && (!('srv' in p) || p.srv is bool)
        && (!('fac' in p) || p.fac is bool) && (!('an' in p) || p.an is bool);
    }
    // Email confirmado de quien pregunta (en minúsculas), o '' si no lo tiene
    function myEmail() {
      return request.auth != null && request.auth.token.email_verified == true && request.auth.token.email is string
        ? request.auth.token.email.lower() : '';
    }
    // Nombre (obligatorio), apellidos y documento identificativo (opcionales), con tamaño limitado
    function validPerson(x) {
      return x.n is string && x.n.size() > 0 && x.n.size() <= 60
        && (!('a' in x) || (x.a is string && x.a.size() <= 80))
        && (!('id' in x) || (x.id is string && x.id.size() <= 30));
    }

    // Datos de la app troceados: "meta", "cfg", "mov-2026-11", "fac-2026", "prv-all"…
    match /users/{uid}/data/{part} {
      allow read, delete: if owner(uid);
      // Su titular: solo la caja y las jornadas de un mes (ni ajustes, ni facturas, ni clientes) y la marca de versión
      allow get: if teamOwnerOf(uid) && (part.matches('^(mov|jor)-[0-9]{4}-[0-9]{2}$') || part == 'meta');
      // …y, SOLO con el permiso «apuntar» activado para ese trabajador (él lo ve en su app), escribir en esa caja y jornada (como otro móvil
      // suyo: con la marca de versión, para que su app lo junte). Nunca ajustes, facturas ni nada más; nunca borrar.
      // Solo AÑADIR: lo que ya había no puede encoger (no se puede borrar su caja saltándose la app)
      // y la marca de versión solo avanza.
      allow create, update: if teamWriter(uid)
        && (part.matches('^(mov|jor)-[0-9]{4}-[0-9]{2}$') || part == 'meta')
        && request.resource.data.keys().hasOnly(['j', 'ts'])
        && (!('j' in request.resource.data) || (request.resource.data.j is string && request.resource.data.j.size() < 1000000
          && (resource == null || !('j' in resource.data) || request.resource.data.j.size() >= resource.data.j.size())))
        && (!('ts' in request.resource.data) || (request.resource.data.ts is number
          && (resource == null || !('ts' in resource.data) || request.resource.data.ts > resource.data.ts)));
      allow create, update: if owner(uid)
        && part.matches('^(meta|cfg|(mov|srv|gas|huc|jor|prv|fac)-[0-9a-z-]{3,7})$')
        && request.resource.data.keys().hasOnly(['j', 'ts'])
        && (!('j' in request.resource.data) || (request.resource.data.j is string && request.resource.data.j.size() < 1000000))
        && (!('ts' in request.resource.data) || request.resource.data.ts is number);
    }

    // Fotos de los tickets de gasolina (imagen en texto, menos de 1 MB).
    match /users/{uid}/fotos/{id} {
      allow read, delete: if owner(uid);
      allow create, update: if owner(uid)
        && id.matches('^[A-Za-z0-9_-]{1,40}$')
        && request.resource.data.keys().hasOnly(['d'])
        && request.resource.data.d is string
        && request.resource.data.d.size() < 1000000;
    }

    // Enlaces para el cliente (Transfer → 🔗 Enlace). El cliente abre la página con un
    // código secreto de 20 letras y números (imposible de adivinar) y la lee SIN cuenta:
    //  - solo ese documento (no se pueden listar ni buscar enlaces) y solo hasta que caduca;
    //  - el enlace NO dice de quién es: el dueño se apunta aparte, en su zona privada
    //    (users/{uid}/enlaces/{código}), y solo él lo puede escribir, cambiar o borrar;
    //  - forma y tamaño fijos: datos en texto (< 4.000), foto JPEG (≤ 200.000, unos 150 KB),
    //    caducidad de como mucho 45 días y estado opcional («voy de camino», «ya estoy»…).
    // Enlaces antiguos (llevaban «o» = el uid del dueño): su dueño los puede pasar al formato
    // nuevo (se quita «o») o borrar.
    function validLink(x) {
      return x.keys().hasOnly(['d', 'ph', 'exp', 'st'])
        && x.keys().hasAll(['d', 'exp'])
        && x.d is string && x.d.size() < 4000
        && (!('ph' in x) || (x.ph is string && x.ph.size() <= 200000))
        && x.exp is timestamp && x.exp < request.time + duration.value(45, 'd')
        && (!('st' in x) || (x.st is string && x.st.size() < 20));
    }
    function linkMark(uid, id) {
      return /databases/$(database)/documents/users/$(uid)/enlaces/$(id);
    }
    function linkPath(id) {
      return /databases/$(database)/documents/enlaces/$(id);
    }
    match /enlaces/{id} {
      allow get: if id.matches('^[A-Za-z0-9]{20}$') && resource.data.exp > request.time;
      allow create, update: if request.auth != null && fresh(request.auth.uid) && id.matches('^[A-Za-z0-9]{20}$')
        && validLink(request.resource.data) && existsAfter(linkMark(request.auth.uid, id));
      allow delete: if request.auth != null && fresh(request.auth.uid)
        && (exists(linkMark(request.auth.uid, id)) || resource.data.get('o', '') == request.auth.uid);
    }
    // La marca «este enlace es mío»: solo en tu zona, vacía, y solo para un código libre
    // (o para un enlace antiguo tuyo). Nadie puede adueñarse del enlace de otro.
    match /users/{uid}/enlaces/{id} {
      allow read, delete: if owner(uid);
      allow create: if owner(uid) && id.matches('^[A-Za-z0-9]{20}$')
        && request.resource.data.keys().size() == 0
        && (!exists(linkPath(id)) || get(linkPath(id)).data.get('o', '') == uid);
      allow update: if owner(uid) && request.resource.data.keys().size() == 0;
    }

    // Estado de seguridad de la cuenta (solo «nb», ver fresh()). Su dueño lo lee siempre (así una
    // sesión anulada sabe que lo está y se cierra sola). Solo una sesión válida lo cambia, solo hacia
    // delante y nunca a una hora futura (no se puede deshacer un cierre ni dejar la cuenta inservible).
    match /users/{uid}/sec/{id} {
      allow read: if isOwner(uid);
      allow create, update: if owner(uid) && id == 'estado'
        && request.resource.data.keys().hasOnly(['nb'])
        && request.resource.data.nb is int
        && request.resource.data.nb <= request.time.toMillis() / 1000 + 5
        && request.resource.data.nb <= request.auth.token.auth_time
        && (resource == null || request.resource.data.nb >= resource.data.nb);
      allow delete: if owner(uid);
    }

    // Historial de seguridad (entradas, dispositivos nuevos, cierres de sesión…): solo se AÑADE,
    // con la hora del servidor; nadie lo puede cambiar. Sin contraseñas, tokens ni ubicación.
    match /users/{uid}/seg/{id} {
      allow read: if owner(uid);
      allow create: if owner(uid) && id.matches('^[A-Za-z0-9_-]{8,40}$')
        && request.resource.data.keys().hasOnly(['t', 'ev', 'd', 'k'])
        && request.resource.data.t == request.time
        && request.resource.data.ev in ['entrada', 'nuevo-dispositivo', 'cierre-global', 'cambio-clave', 'clave-olvidada', 'cuenta-creada']
        && request.resource.data.d is string && request.resource.data.d.size() <= 60
        && request.resource.data.k is string && request.resource.data.k.matches('^[A-Za-z0-9]{8,16}$');
      allow update: if false;
      allow delete: if owner(uid); // solo al borrar la cuenta entera
    }

    // Invitaciones a un equipo: código secreto de 24 letras/números. La crea el titular para el email
    // del trabajador; solo la ven el titular y la persona con ESE email confirmado; caduca en ≤ 15 días.
    match /invitaciones/{code} {
      allow get: if request.auth != null && (resource.data.t == request.auth.uid || (myEmail() != '' && resource.data.e == myEmail()));
      allow list: if request.auth != null && resource.data.t == request.auth.uid;
      allow create: if request.auth != null && owner(request.auth.uid) && code.matches('^[A-Za-z0-9]{24}$')
        && request.resource.data.keys().hasOnly(['t', 'tn', 'n', 'a', 'id', 'e', 'exp'])
        && request.resource.data.keys().hasAll(['t', 'n', 'e', 'exp'])
        && request.resource.data.t == request.auth.uid
        && validPerson(request.resource.data)
        && (!('tn' in request.resource.data) || (request.resource.data.tn is string && request.resource.data.tn.size() <= 60))
        && request.resource.data.e is string && request.resource.data.e.size() <= 120
        && request.resource.data.e.matches('^[^@ ]+@[^@ ]+[.][^@ ]+$') && request.resource.data.e == request.resource.data.e.lower()
        && request.resource.data.e != myEmail()
        && request.resource.data.exp is timestamp && request.resource.data.exp > request.time
        && request.resource.data.exp < request.time + duration.value(15, 'd');
      allow update: if false;
      allow delete: if request.auth != null && (resource.data.t == request.auth.uid || (myEmail() != '' && resource.data.e == myEmail()));
    }

    // Miembros del equipo de un titular (equipos/{titular}/miembros/{trabajador}).
    match /equipos/{t}/miembros/{w} {
      allow get: if owner(t) || owner(w);
      allow list: if owner(t);
      // Solo el propio trabajador, aceptando una invitación válida de ESE titular para SU email; los datos
      // son los de la invitación y la invitación se gasta en la misma operación (no se puede reutilizar).
      allow create: if owner(w) && w != t && myEmail() != ''
        && request.resource.data.keys().hasOnly(['n', 'a', 'id', 'e', 'on', 'desde', 'inv'])
        && request.resource.data.inv is string && request.resource.data.inv.matches('^[A-Za-z0-9]{24}$')
        && exists(invPath(request.resource.data.inv))
        && get(invPath(request.resource.data.inv)).data.t == t
        && get(invPath(request.resource.data.inv)).data.e == myEmail()
        && get(invPath(request.resource.data.inv)).data.exp > request.time
        && request.resource.data.e == myEmail()
        && request.resource.data.n == get(invPath(request.resource.data.inv)).data.n
        && request.resource.data.get('a', '') == get(invPath(request.resource.data.inv)).data.get('a', '')
        && request.resource.data.get('id', '') == get(invPath(request.resource.data.inv)).data.get('id', '')
        && request.resource.data.on == true
        && request.resource.data.desde == request.time
        && !existsAfter(invPath(request.resource.data.inv));
      // El titular: nombre, apellidos, documento, activo/inactivo y permisos. Nunca el email, el alta ni la invitación.
      allow update: if owner(t) && validPerson(request.resource.data) && request.resource.data.on is bool
        && (!('pm' in request.resource.data) || validPerms(request.resource.data.pm))
        && request.resource.data.diff(resource.data).affectedKeys().hasOnly(['n', 'a', 'id', 'on', 'pm']);
      // Lo quitan el titular («eliminar») o el trabajador («salir del equipo»)
      allow delete: if owner(t) || owner(w);
    }
    // En la zona del trabajador: «estoy en el equipo de…» (para que su app lo sepa). Solo si de verdad lo está.
    match /users/{uid}/equipo/{t} {
      allow read, delete: if owner(uid);
      allow create: if owner(uid) && existsAfter(memberPath(t, uid))
        && request.resource.data.keys().hasOnly(['tn'])
        && (!('tn' in request.resource.data) || (request.resource.data.tn is string && request.resource.data.tn.size() <= 60));
    }

    // Cualquier otra ruta: prohibida.
    match /{document=**} {
      allow read, write: if false;
    }
  }
}
```

6. Pulsa **Publicar**. Estas reglas hacen que cada usuario solo pueda ver sus propios datos, y solo
   aceptan los documentos que usa la app (el archivo `firestore.rules` tiene siempre la versión al día).

## 4. Conectar la app

1. Pulsa el engranaje ⚙️ → **Configuración del proyecto**.
2. Abajo, en **Tus apps**, pulsa el icono **`</>`** (Web).
3. Apodo: `Rutivo`. **No** marques Firebase Hosting. Pulsa **Registrar app**.
4. Aparece un bloque `const firebaseConfig = { apiKey: ..., authDomain: ..., projectId: ..., ... }`.
5. Copia ese bloque y pégalo en `js/config.js` en lugar de `null`
   (o mándaselo a Claude y lo hace por ti).

Esos datos **no son secretos**: solo identifican tu proyecto. La seguridad la dan
las reglas del paso 3.

## Qué pasa después

- Al abrir la app, cada persona tendrá que **crear su cuenta** (email + contraseña) o entrar.
- Quien ya usaba la app: lo que tenía en el móvil **se sube a su cuenta** al registrarse.
- Puede entrar en otro móvil con el mismo email y tendrá todo.
- Si olvida la contraseña, la app le manda un email para cambiarla.
- **Cerrar sesión** borra los datos del móvil (siguen en la cuenta).
- Sin internet la app sigue funcionando y sube los cambios al volver la conexión.

## Límites del plan gratuito

Unos 50.000 lecturas y 20.000 escrituras al día, y 1 GB de datos: sobra para
cientos de conductores. En la consola, **Uso y facturación** muestra el consumo.

Para ver los usuarios registrados: **Authentication → Usuarios**. Desde ahí
también puedes desactivar o borrar una cuenta.
