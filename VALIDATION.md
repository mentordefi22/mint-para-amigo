# Alcance de las pruebas

La receta se prueba en Linux Mint 22.3 y Cinnamon 6.6 X11 dentro de Xvfb, con HOME y bus privados.
Terminal, NumLock, cursor, batería y escritorio: ausencia, aplicar, comprobar, repetición y deshacer.
Ctrl+V se verifica con un portapapeles X real y una ventana nueva de Tilix.
La batería usa un applet de prueba; no demuestra una batería física.

Caliza se prueba a 1366×768 y 1920×1080: HOME vacío, FALTA antes de aplicar, aplicación y check,
segunda pasada sin cambiar el recibo, claro, oscuro, bloqueo y reversión de los archivos y claves propios.
Se revisan las capturas del escritorio y bloqueo. La ubicación está vacía y no se copia ningún avatar.
Un segundo HOME contiene favoritos y elementos propios del dock; se comparan antes y después.
Se termina el proceso del dock para comprobar que su supervisor lo vuelve a abrir.
Una pieza retirada debe dar FALTA; una edición posterior del destinatario debe impedir deshacer.
El filtro rechaza texto privado, rutas de origen, PNG con texto comprimido, binarios y SVG no aprobados,
contenido privado en el historial y autores de Git distintos de la identidad neutra.
El dconf de la sesión real se vigila en vivo y se compara por claves antes y después; ningún valor del lab puede aparecer.

El login se prueba con una raíz de archivos alternativa: aplicar, comprobar, idempotencia, conflicto y
reversión. Eso NO equivale a probar LightDM ni la autenticación del dueño. No se reinicia LightDM.
La cuenta de laboratorio comparte el UID del ejecutor: el entorno impide sudo por no-new-privileges.
El bloqueo del lab usa un bus de sistema vacío para no leer la cuenta ni el avatar de la sesión real;
por ello no demuestra la integración del avatar con AccountsService en otro usuario.
El Plank disponible en el lab es una compilación local ya instalada; no se distribuye ese binario.
Faltan la prueba con Plank del paquete de Mint y el ciclo cerrar/abrir sesión con su gestor systemd real.
Auto se comprueba seleccionándolo; la transición real al pasar de las 07:00/19:00 queda sin comprobar.

Quedan pendientes instalación APT/Flatpak, UFW real, políticas activas de Firefox, GTK/Qt en su variedad,
hardware, login de LightDM y versiones distintas de Mint 22.3. No hay motor de contenedores disponible.
La actualización mayor de Mint no se ejecuta. Las fotografías originales y los logotipos no licenciados
no se incluyen; los fondos CC0 y los iconos heredados de Mint-Y son diferencias deliberadas.

El agente del destinatario debe verificar cada paso aprobado en ese PC. Un OK de configuración no
sustituye el efecto observado ni autoriza publicar una captura del dueño.
