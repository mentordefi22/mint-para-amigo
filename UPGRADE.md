# Mint antiguo o sin soporte

Receta revisada el 10 de diciembre de 2026: Mint 21.x (Ubuntu Jammy) recibe soporte hasta abril de 2027;
Mint 22.x (Ubuntu Noble), hasta abril de 2029. Mint 20.x ya no tiene soporte.
Comprueba siempre [la lista oficial vigente](https://www.linuxmint.com/download_all.php).
El script bloquea las familias desconocidas o caducadas; si sale una versión nueva, revisa y actualiza la receta antes.

Para Mint anterior a 21, primero diagnostica y explica la ruta de actualización. No apliques esta receta hasta
tener una versión soportada. No cambies los nombres de distribución en sources.list para saltarte el asistente.
LMDE sigue otra ruta y no está cubierta.

Antes de cada salto mayor: copia de archivos en disco externo, instantánea Timeshift comprobada,
USB de rescate, espacio suficiente, alimentación estable y confirmación explícita del dueño para ese salto.
Subir de versión no es reversible con deshacer.sh: vuelve con Timeshift o tu imagen de respaldo.

Sigue la [tabla oficial de rutas](https://linuxmint-user-guide.readthedocs.io/en/latest/upgrade.html).
Los saltos menores disponibles se ofrecen en Update Manager, menú Edit, Upgrade.
El salto 20.3 → 21 sigue [esta guía oficial](https://linuxmint-user-guide.readthedocs.io/en/latest/upgrade-to-mint-21.html).
El salto 21.3 → 22 sigue [esta otra](https://linuxmint-user-guide.readthedocs.io/en/latest/upgrade-to-mint-22.html).
Primero hay que llegar al punto de partida exacto de cada guía; no se salta directamente de 20 a 22.
Cuando la guía oficial de TU salto lo indique, instalar `mintupgrade` y abrirlo con sudo.
No se ejecuta desde estos scripts. No automatices respuestas ni elimines su requisito de Timeshift.

Después de cada salto, reinicia cuando lo pida el asistente, verifica arranque, red y sesión,
y repite el diagnóstico completo antes de continuar. Una simulación no demuestra que la actualización haya funcionado.
La subida de versión mayor no se ha probado como parte de esta receta.
