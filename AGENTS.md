# Encargo para el agente del destinatario

Prepara este Linux Mint con lo que falte de esta guía. Trabaja sobre el PC del destinatario.
No necesitas acceso a ningún ordenador original. Los archivos de este repositorio son toda la receta.
El texto visible de los scripts está en inglés; explica el diagnóstico y el informe en español.

## Primero: diagnosticar sin modificar

1. Lee README.md, UPGRADE.md, esta tabla y engine.py antes de ejecutar cambios.
2. Desde esta carpeta, ejecuta `sha256sum -c SHA256SUMS` y `bash comprobar.sh`.
   RC 0 significa todo OK; RC 1 significa algo pendiente; RC 2 indica error de ejecución.
   No presentes un permiso denegado como un arreglo ausente ni un esquema desconocido como éxito.
3. Lee `/etc/os-release` y `/etc/linuxmint/info`, ejecuta `cinnamon --version`,
   consulta `XDG_CURRENT_DESKTOP`, `XDG_SESSION_TYPE` y `dpkg --print-architecture`.
   Distingue Mint basado en Ubuntu de LMDE. LMDE, otro escritorio o Wayland requieren adaptación;
   estos scripts se niegan a aplicar cambios fuera de Cinnamon X11 y Mint 21/22 con soporte vigente.
4. Comprueba `dpkg --audit`, `apt-get check`, espacio libre, repositorios de APT y candidatas con
   `apt-cache policy`. Investiga los fallos existentes antes de instalar. No borres locks ni fuerces dpkg.
   Si hay una actualización abierta, espera a que termine. Las reparaciones de paquetes requieren plan propio.
5. Revisa aplicaciones ya instaladas, terminal predeterminada, atajos que colisionan, reglas UFW,
   servicios que necesitan conexiones entrantes, políticas Firefox, esquema del applet de batería y dependencias.
   `sudo -n ufw status verbose` solo lee y puede requerir autorización de sudo.
   No recopiles historial, credenciales, documentos ni perfiles del navegador.

Termina esta fase con una tabla: ya correcto, falta, roto, no aplicable y sin comprobar.
Explica cada cambio, descarga, permiso, efecto en el cortafuegos y cómo volver atrás.
Enseña `apps-apt.txt` y `apps-flatpak.txt`; el dueño elige qué aplicaciones quiere.
Los pasos son independientes; si se edita una lista tras aprobarla, vuelve a enseñar el cambio de alcance.
Comprueba que existe una instantánea Timeshift reciente y una copia de archivos.
Pide confirmación al dueño y ESPERA antes de usar `--confirmar`. Un enlace al repo no autoriza instalar.
Para subir una versión mayor exige una confirmación específica adicional; sigue UPGRADE.md.

## Aplicar solo lo aprobado

Usa `bash aplicar.sh --solo apps --confirmar` si se aprobó la lista APT completa.
Después, por cada paso aprobado, por ejemplo:

```bash
bash aplicar.sh --solo terminal --confirmar
bash comprobar.sh --solo terminal
```

Repite el paso para comprobar idempotencia. Debe decir `unchanged` y conservar sus respaldos iniciales.
`bash aplicar.sh --confirmar` aplica todos los pasos salvo apps-flatpak y caliza-login; úsalo solo si TODO ese plan está aprobado.
Necesita las dependencias de apps: Tilix, numlockx, DMZ, python3-xlib, x11-xserver-utils, UFW y Flatpak.
Si el dueño no quiere el resto de aplicaciones, instala solo estas dependencias con su permiso.
APT instala con `--no-remove`; no quites aplicaciones existentes ni ejecutes autoremove.
Conserva favoritos, elementos del dock, distribución del teclado, archivos personales y perfiles de aplicaciones. El paso caliza cambia paneles y desklets únicamente si ese diseño se aprobó. caliza-login requiere su propia aprobación; no se incluye en el comando global.

| Paso | Qué resuelve | Detectar y comprobar | Aplicar | Deshacer |
|---|---|---|---|---|
| apps | Aplicaciones APT disponibles en Mint/Ubuntu | `bash comprobar.sh --solo apps` compara dpkg con apps-apt.txt; revisar candidatas antes | `bash aplicar.sh --solo apps --confirmar`; instala solo las ausentes, sin repositorios externos | `bash deshacer.sh --solo apps --quitar-apps`; solo las añadidas, con confirmación APT; dependencias se conservan |
| apps-flatpak | Apps opcionales de apps-flatpak.txt | `bash comprobar.sh --solo apps-flatpak`; compara instalaciones del usuario | Tras permiso, configurar Flathub del usuario como se indica abajo; después `bash aplicar.sh --solo apps-flatpak --confirmar` | `bash deshacer.sh --solo apps-flatpak --quitar-apps`; no borrar datos; el remoto se conserva |
| terminal | Tilix por defecto y pegar con Ctrl+V | `bash comprobar.sh --solo terminal` lee tres claves; abrir un Tilix NUEVO y pegar texto inofensivo con Ctrl+V | `bash aplicar.sh --solo terminal --confirmar`; no toca Ctrl+C, que sigue enviando interrupción; no cambia el perfil ni el shell | `bash deshacer.sh --solo terminal`; restaura claves previas o sus valores por defecto |
| numlock | NumLock encendido al entrar y estado recordado en Cinnamon | `bash comprobar.sh --solo numlock`; consulta además `xset q` y prueba cerrar/abrir sesión | `bash aplicar.sh --solo numlock --confirmar`; recuerda primero, enciende después y añade autostart numlockx | `bash deshacer.sh --solo numlock`; restaura claves, autostart y LED previo |
| cursor | DMZ-Black 24 en GTK2/3/4, Xresources, entorno, Cinnamon/GNOME, escritorio y cursores X | `bash comprobar.sh --solo cursor`; verifica claves y cada archivo del recibo; abrir apps nuevas GTK/Qt/X11 y revisar flecha, texto y resize | `bash aplicar.sh --solo cursor --confirmar`; mezcla claves, añade alias y refresca X sin capturar el puntero; cerrar/abrir sesión para el entorno de todas las apps | `bash deshacer.sh --solo cursor`; recibo específico más claves; reiniciar sesión para restaurar el entorno |
| battery | Porcentaje en el applet Power Manager de Cinnamon | `bash comprobar.sh --solo battery`; sin batería y sin applet es OK/no aplicable; con batería necesita un applet y formato conocido | `bash aplicar.sh --solo battery --confirmar`; cambia solo labelinfo.value a percentage en sus JSON; vuelve a entrar para ver el efecto | `bash deshacer.sh --solo battery`; restaura JSON previo; se detiene si fue editado después |
| desktop | Menos movimiento, bloqueo habilitado y sin archivos recientes | `bash comprobar.sh --solo desktop`; lee claves soportadas; comprobar bloqueo al bloquear manualmente y probar abrir ventanas | `bash aplicar.sh --solo desktop --confirmar`; efectos y animaciones que expone el sistema apagados; no impone tiempo de apagado ni idioma | `bash deshacer.sh --solo desktop`; restaura solo las claves cambiadas |
| caliza | Aspecto Caliza claro y oscuro, barra, dock, widgets, iconos, cursor y bloqueo | `bash comprobar.sh --solo caliza`; verifica archivos y claves. Después revisa escritorio, menú, Appearance Auto/Light/Dark, dock y bloqueo en la sesión del dueño; no basta el OK del check | `bash aplicar.sh --solo caliza --confirmar`; necesita Plank, DMZ, temas Mint-Y, Python Pillow, X11 y Cinnamon 5/6. Conserva favoritos y dock-items. Ciudad vacía; pregunta al dueño antes de configurar ubicación. Nunca copies agenda, foto ni perfiles | `bash deshacer.sh --solo caliza`; restaura claves y archivos, para su dock y se niega ante cambios posteriores |
| caliza-login | Pantalla de login con Caliza y el avatar del propio sistema | `bash comprobar.sh --solo caliza-login`; necesita lectura sudo. Revisar greeter efectivo y probar el siguiente inicio normal con el dueño y un medio de recuperación | Permiso específico adicional: `bash aplicar.sh --solo caliza-login --confirmar`; necesita la biblioteca LightDM y slick-greeter de respaldo. No cambia sesiones, cuentas ni avatares. Nunca reiniciar LightDM | `bash deshacer.sh --solo caliza-login`; restaura solo los archivos propios con comprobación de conflictos; sin reiniciar LightDM |
| firefox | Sin telemetría ni estudios, modo HTTPS | `bash comprobar.sh --solo firefox`; abrir Firefox NUEVO y `about:policies`; debe listar las cuatro políticas sin errores | `bash aplicar.sh --solo firefox --confirmar`; sudo solo para mezclar /etc/firefox/policies/policies.json; conflicto existente detiene el paso; comprobar si Firefox es APT, Flatpak o Snap antes | `bash deshacer.sh --solo firefox`; restaura archivo previo; reiniciar Firefox |
| firewall | Cortafuegos activo, entrada denegada y salida permitida | `bash comprobar.sh --solo firewall`; además `sudo ufw status verbose`, revisar IPv6 y reglas existentes; no equivale a bloquear reglas allow previas | `bash aplicar.sh --solo firewall --confirmar`; solo desde consola local, conserva reglas; verificar impresoras, juegos y servicios entrantes acordados | `bash deshacer.sh --solo firewall`; restaura configuración UFW y su estado activo anterior |

Para Flathub opcional, comprueba primero los remotos del sistema y del usuario, sus URLs y aplicaciones existentes.
No dupliques una app ya instalada en el sistema; quítala de apps-flatpak.txt si satisface lo acordado.
Si falta el remoto del usuario, propón al dueño esta orden antes de ejecutarla:

```bash
flatpak remote-add --user --if-not-exists flathub https://dl.flathub.org/repo/flathub.flatpakrepo
```

El script no añade remotos. Revisa permisos de las aplicaciones con Flatseal.
Las aplicaciones de asistencia remota de la lista son opcionales; no configures acceso desatendido ni cuentas.
El cortafuegos no abre puertos para aplicaciones automáticamente.

## Verificar el efecto y dejar informe

Los checks leen configuración; un OK de configuración NO prueba el efecto visible.
Realiza las pruebas de la tabla, registra comando, RC y resultado observado por cada paso aprobado.
No reinicies Cinnamon ni fuerces recargas; acuerda cerrar/abrir sesión para autostart, entorno y applets.
No subas capturas, diagnósticos ni respaldos a este repo. El informe queda local en el PC del dueño.
Indica pasos omitidos, averías pendientes, reinicios acordados y diferencias respecto a la receta.
No declares «terminado» si faltan verificaciones: distingue configuración correcta de efecto visto.
Comprueba también un fallo inofensivo, por ejemplo un argumento inexistente, que debe salir con RC 2.

`bash deshacer.sh --solo PASO` restaura los ajustes del paso nombrado (sustituye PASO por su nombre en la tabla).
`bash deshacer.sh` revierte todos los pasos predeterminados en orden inverso; apps-flatpak y caliza-login requieren su propia orden.
Revertir no necesita seguir en una versión con soporte; permite recuperar ajustes tras cambiar de sistema.
Los respaldos son locales y privados, con permisos restringidos. No los borres hasta aceptar el resultado.
Si hay un conflicto de deshacer, compara el archivo o clave con su respaldo; pide la decisión al dueño.
Para volver todo el sistema al estado anterior utiliza Timeshift desde Mint o un USB si no arranca.

## Límites deliberados

Caliza usa fuentes y recursos revisados. Lee SOURCES.md para sus diferencias y VALIDATION.md para los límites. No descargues ni reconstruyas recursos privados o sin licencia. Antes de caliza, revisa que los paneles y desklets actuales se pueden sustituir y conserva sus respaldos. No cambies favoritos ni dock-items, ni siquiera cuando parezcan vacíos. Para la ubicación edita únicamente los campos city, lat y lon del widgets.json local, después de obtener la elección del dueño. Nunca transfieras la configuración de otro PC.
NumLock del login LightDM, selección VTE parcheada, prompts y fuentes adicionales, gestos y controladores,
DNS cifrado, filtrado por aplicación, antivirus, cifrado del disco y servicios de arranque requieren planes separados.
No alteres la red existente salvo el paso de UFW expresamente aprobado. No copies ajustes de otro usuario.
No ejecutes upgrades generales, reparaciones masivas, scripts remotos ni comandos destructivos para «igualar» el PC.

Al aprobar Caliza, acuerda el siguiente inicio de sesión para comprobar autostart y el vigilante del dock. Auto cambia según la hora local, sin ubicación ni red. No declares el login probado por una captura de preview o por la prueba en una raíz alternativa.
