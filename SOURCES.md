# Fuentes y terceros

Los scripts de configuración originales y la documentación se distribuyen bajo MIT (LICENSE).
El código de configuración de cursor, los widgets Caliza y los dibujos geométricos de carpetas y
estado proceden de las fuentes originales de Caliza. Las adaptaciones para esta exportación,
fechadas el 10 de diciembre de 2026, eliminan configuración del autor y añaden transacciones reversibles.

| Recurso | Origen y atribución | Licencia y distribución |
|---|---|---|
| GTK, marcos y menús Caliza | Adaptaciones Caliza de [Mint Themes](https://github.com/linuxmint/mint-themes), Clement Lefebvre | GPL-3.0-or-later; fuentes CSS/XML/SVG incluidas, texto en caliza/COPYING. La base Mint-Y se obtiene del paquete mint-themes del destinatario |
| Applet de escritorios | Caliza, con partes adaptadas de workspace-switcher de [Cinnamon](https://github.com/linuxmint/cinnamon), autores indicados en applet.js | GPL-2.0-or-later; fuentes completas y LICENSE dentro del applet. Cambios de exportación: comentarios y nombres de contexto neutralizados |
| Fuentes Inter | [The Inter Project Authors](https://github.com/rsms/inter), copyright 2016 | OFL-1.1; cuatro pesos sin modificar, texto íntegro y atribución en caliza/OFL.txt |
| Fondos Papel y Ceniza | Arte vectorial original del proyecto; rasterizado de SVG, sin metadatos | CC0-1.0; [texto de la dedicación](https://creativecommons.org/publicdomain/zero/1.0/). Sustituyen las fotografías cuya licencia no está documentada |
| Iconos de carpetas y estado | Dibujos geométricos originales Caliza, revisados visualmente | MIT; SVG sin metadatos. No se incluyen marcas ni iconos de equipos concretos |
| Iconos de aplicaciones | [Mint-Y Icons](https://github.com/linuxmint/mint-y-icons), Sam Hewitt y Alexey Varfolomeev; código de Clement Lefebvre | Se heredan del paquete del destinatario, sin copiar sus imágenes: assets CC-BY-SA-4.0, resto GPL-3.0-or-later |
| Cursor DMZ-Black | DMZ Cursor Theme, Novell, Inc. (2007–2010); paquete dmz-cursor-theme de Mint/Ubuntu | Tema CC-BY-SA-3.0, script de render GPL-2.0-or-later según el copyright del paquete; se usa instalado, sin redistribuir cursores compilados |
| Plank y greeter | [Plank](https://launchpad.net/plank), [LightDM](https://github.com/canonical/lightdm), [Slick Greeter](https://github.com/linuxmint/slick-greeter) | Paquetes del sistema con sus licencias; no se exporta ningún ejecutable compilado. El greeter Caliza es código fuente de este proyecto |

El repositorio incorpora únicamente recursos aprobados por hash. Los PNG se decodifican y vuelven
a guardar sin EXIF ni chunks de texto. Los SVG se analizan como XML y pierden metadatos y descripciones.
Las fuentes conservan sus nombres y los avisos de licencia exigidos por OFL. Los hashes y el inventario
privado de revisión se mantienen en el generador y no incluyen configuración del destinatario.

Quedan fuera los fondos fotográficos sin licencia documentada, los iconos redibujados de marcas sin
permiso documentado, las herramientas privadas, los perfiles de máquinas y todos los datos de usuario.
La licencia MIT de la receta no sustituye las licencias ni las marcas de los proyectos de terceros.
Consulta UPGRADE.md para fuentes oficiales de soporte y actualizaciones.
