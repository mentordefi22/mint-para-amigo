# Linux Mint para un amigo

Dale el enlace de este repositorio a tu agente y dile: «Lee AGENTS.md, revisa mi PC y propón qué falta».
Sirve para un Mint ya instalado, aunque tenga ajustes rotos. El agente debe explicar el plan y esperar tu aprobación.

Antes de cambiar nada, crea una instantánea con **Timeshift** y copia tus archivos a un disco aparte.
Timeshift normalmente no guarda tus documentos. Conserva un USB de instalación para recuperar la instantánea si el PC no arranca.

Incluye aplicaciones, Ctrl+V en Tilix, NumLock al entrar, cursor coherente, porcentaje de batería,
menos animaciones, bloqueo de pantalla, privacidad básica de Firefox y cortafuegos.
No contiene perfiles, cuentas, documentos ni configuración de otro ordenador.
Incluye Caliza claro/oscuro: ventanas, barra superior, menús, dock Plank, widgets, iconos de carpetas y estado, cursor y bloqueo. Los fondos son dibujos originales CC0; las fotografías y los logotipos sin permiso de redistribución quedan fuera. El login se ofrece como paso separado. Consulta [SOURCES.md](SOURCES.md).

Desde la carpeta descargada, `bash comprobar.sh` solo consulta el estado. No instala nada.
`FALTA` también puede significar que falta una dependencia o permiso de lectura; el agente debe explicarlo.
La instalación necesita Python 3, Cinnamon y una sesión local X11. No ejecutes todo con sudo.

Para deshacer los ajustes, usa `bash deshacer.sh` desde esa misma carpeta.
También puedes deshacer solo un paso: `bash deshacer.sh --solo terminal`.
Los programas añadidos se conservan; `--quitar-apps` pide su eliminación, sin borrar datos ni limpiar dependencias.
Las copias de ajustes quedan en `~/.local/state/mint-friend` y las del sistema en `/var/lib/mint-friend`.
Conserva también `~/.local/state/caliza-cursor.json` para revertir el cursor.
Si cambiaste un ajuste después de instalar, el desinstalador se detiene antes de sobrescribirlo.

Las versiones antiguas necesitan revisión antes de instalar. Consulta [UPGRADE.md](UPGRADE.md).
Ningún script sube la versión de Mint, reinicia el equipo ni cambia automáticamente el escritorio de sesión.

Para aplicar Caliza después de aprobar su plan y sus dependencias:

```bash
bash comprobar.sh --solo caliza
bash aplicar.sh --solo caliza --confirmar
bash comprobar.sh --solo caliza
```

La barra incluye Appearance → Auto / Light / Dark. Auto usa claro de 07:00 a 19:00 según la hora local.
Caliza conserva tus favoritos y tus elementos del dock. Cambia el diseño del panel y los desklets;
los guarda antes y `bash deshacer.sh --solo caliza` los restaura. Si los editas después, la reversión
se detiene para conservar tu elección. El tiempo empieza sin ciudad; el agente puede pedirte la ubicación.
Tu avatar se toma del sistema; el repositorio no aporta una foto ni cambia tu archivo `.face`.
Las extensiones ajenas y la carpeta `~/.config/caliza-usuario` se conservan.

El login necesita una aprobación adicional y sudo. Queda fuera de la aplicación y reversión globales:

```bash
bash aplicar.sh --solo caliza-login --confirmar
bash comprobar.sh --solo caliza-login
bash deshacer.sh --solo caliza-login
```

Nunca se reinicia LightDM. El cambio se ve en su siguiente inicio normal, tras reiniciar el equipo
con el dueño y con Timeshift disponible. Si existe un greeter personalizado o una directiva con
prioridad mayor, el agente debe resolver ese conflicto antes. La prueba local del login usa un
sistema de archivos alternativo; todavía no demuestra un inicio de sesión real.
