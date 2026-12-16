# RomyDTF · plan de MCP local

[Plan general](../../PLAN.md) · [Punto de partida](next.md) · [Arquitectura](architecture.md) · [Pruebas del MVP](../../CHECKPOINTS.md) · [Estilos](effects.md)

**Estado de la rama de integración.** La [implementación 02–07](../acceptance/mcp-live.md) está en revisión. La aprobación para trabajar en una sola rama sustituye las pausas de la propuesta original. Se conserva el plan inicial para comparar alcance y pruebas pendientes.

**15 de diciembre de 2026 · Propuesta para revisión sobre `ef49258`.** Se inició únicamente la [prueba MCP 01](../acceptance/mcp-01.md) con datos ficticios. MCP 01.1 pasó la prueba de conexión en Podman con el SDK oficial. La segunda compilación coincidió con el archivo de versiones de la rama. Se verificaron el fallo sin imagen y la retirada de los contenedores de prueba. MCP 02 queda pendiente de aprobación. Este documento concreta la fase 7 y conserva el resto del roadmap. Cada hito termina con una demostración y una pausa. En la sesión de planificación no se detectaron herramientas MCP de RomyDTF.

## Objetivo y límites

Abrir un diseño en RomyDTF, consultar sus medidas desde Codex o Claude Code, pedir una propuesta de preparación para DTF, verla en el editor, aprobarla como un cambio reversible y exportar el PNG revisado. La producción se externaliza. La aprobación de una edición nunca autoriza subir el archivo, encargar una impresión ni compartirlo con un proveedor.

**Primera demostración útil.** El usuario comparte expresamente los datos de una pestaña del editor alojado en Podman. Pregunta «¿Qué tamaño tiene este diseño, a qué resolución saldría y qué advertencias hay?». Para una muestra sintética de 254 × 127 mm a 300 ppi, la respuesta debe identificar 3000 × 1500 px, distinguir resolución de salida y resolución de origen, e indicar si hay datos pendientes. Si el usuario pregunta qué se ve en la imagen, el agente debe explicar que solo recibió medidas. Los píxeles se habilitan por separado.

**Demostración final de v1.** En un diseño con una región negra eliminable, pedir «Prepara una propuesta a 280 mm, 300 ppi, trama de 35 LPI a 22° y protección de detalles finos. Quita el negro, enséñame el resultado y espera». La propuesta debe avisar si desaparece el diseño. El usuario compara, aplica y deshace desde el editor. Solo después de otra autorización podrá descargar un PNG de esa revisión. El agente debe informar si la trama no cambia zonas completamente opacas sin reducción. Mantener sin cambios cualquier ajuste no solicitado.

**Fuera de v1.** Modo archivo local conectado a MCP, lectura arbitraria de carpetas, múltiples proyectos simultáneos, recetas generativas, prendas, trabajos masivos, presupuestos, modelo integrado, servicios remotos y conexión al RIP. El editor seguirá siendo utilizable con MCP apagado y sin internet. Un cliente de IA puede necesitar conectividad propia.

## Hechos comprobados en el repositorio

| Componente actual | Consecuencia |
|---|---|
| [Editor](../../src/App.svelte) y [modelo](../../src/model.ts) mantienen ajustes, historial y borradores. El autoguardado normal espera 350 ms. | El último archivo guardado no identifica la pestaña que mira el usuario. Una muestra recién abierta puede no haberse guardado nunca. |
| [Servicio](../../engine/src/main.rs) y [cliente](../../src/service.ts) guardan un único archivo con revisión de 64 bits, inicializada de nuevo al arrancar. | Una revisión no sirve de identidad permanente. El host actual no interpreta todo el documento. No editar el archivo desde un segundo proceso. |
| El servicio atiende hasta cuatro conexiones simultáneas. | Dos pestañas y dos agentes con conexiones de eventos permanentes podrían agotar la capacidad. Empezar con solicitudes cortas. Medir antes de adoptar conexiones persistentes. |
| El [worker](../../src/render.worker.ts) recibe el SVG normalizado por el editor, rasteriza SVG y decodifica y codifica PNG. El [motor](../../engine/src/lib.rs) comparte planificación y píxeles entre WASM y Rust nativo. | Podemos consultar medidas y reutilizar el render del editor con la pestaña abierta. La importación y exportación sin navegador necesitan pruebas de equivalencia adicionales. |
| [Proyecto v1](../../src/files.ts) con original, historial de hasta 100 estados, confirmación de escala y suma de comprobación. | Preservar el formato en la fase de lectura. Antes de escribir, validar la estructura completa, migrar sin perder historial y comprobar la reapertura. |
| [Containerfile](../../Containerfile) usa Rust 1.85 y compilación offline. El [lanzador](../../Start.command) conserva la clave y el volumen del editor. | Evaluar la versión de Rust, dependencias, preparación offline e identidad del adaptador antes de tocar el build productivo. |

## Decisión de arquitectura propuesta

1. **Una autoridad alojada en Rust.** El servicio actual coordina sesiones, permisos y consultas. Al habilitar escrituras será el único que confirme cambios duraderos. La interfaz mantiene selección, zoom, cambios transitorios y cachés. El modo archivo permanece autónomo.
2. **Una sola implementación por operación.** Compartir tipos, validación, planificación y cambios del documento entre web y MCP. Mantener el núcleo independiente del transporte. El adaptador solo transforma solicitudes y resultados. Conservar el protocolo binario de render v1. Probar primero una operación antes de generalizar el motor o construir una CLI completa.
3. **MCP por stdio.** El cliente local arranca un adaptador Rust con `rmcp` en un contenedor de Podman en modo rootless, efímero por sesión. El proceso termina al cerrar la entrada. Sin TTY, puertos MCP publicados, montaje del directorio personal, volumen de proyectos, clave web ni socket de Podman. Misma imagen local cuando sea viable, comando fijo y sin descarga al iniciar. Solo protocolo en la salida estándar.
4. **Conexión interna.** Probar un adaptador que comparte con la aplicación únicamente el espacio de red y utiliza su dirección de bucle local interna. Autenticar cada petición con una autorización propia, limitada y revocable. La red compartida no es una credencial ni impide por sí misma conexiones externas. Comprobar que el adaptador solo contacta al servicio fijado. Si la máquina virtual de macOS no admite el flujo, evaluar una red privada de Podman con dos identidades. Nunca conceder el token general del editor para simplificar la prueba.
5. **Alternativas.** Ejecutar el adaptador dentro del contenedor principal reduce piezas, pero con su usuario actual podría leer la clave y el proyecto. Reservar esa opción para una separación de permisos demostrada. Streamable HTTP queda como alternativa si los clientes locales no mantienen stdio. No abrir un túnel público. Sin base de datos nueva, servidor de IA ni intermediario de mensajes para v1.

Flujo de una solicitud

> Codex o Claude Code → stdio → adaptador Rust aislado → sesión limitada → coordinador Rust ← editor web autenticado
>
> Coordinador → consulta compartida o propuesta → previsualización → decisión humana → revisión guardada → actualización del editor

### Compartir una pestaña

- MCP apagado inicialmente. El operador habilita la conexión en la interfaz local. El adaptador solicita emparejamiento con un identificador aleatorio efímero. Mostrar un código de comparación en ambos lados. Confirmar en la interfaz la sesión, la pestaña y los ámbitos. El código visible no concede acceso por sí solo. Una etiqueta de cliente es informativa.
- El host asocia la autorización al adaptador y a una sola sesión de pestaña y documento. Usar secretos aleatorios en memoria, tiempo limitado, límites de intentos y revocación. No enviar claves al modelo ni ponerlas en argumentos, registros o URL. El agente no puede concederse permisos.
- Mostrar en EN y ES qué se comparte, con quién, durante cuánto tiempo y un botón para detenerlo. Avisar de que un cliente externo puede enviar datos a su proveedor, incluidos metadatos. Exigir aceptación explícita. Revocar impide nuevas lecturas, sin garantía de recuperar datos ya enviados.
- Al sustituir el diseño, recargar, cerrar la sesión, reiniciar el servicio o superar la caducidad, invalidar el vínculo. Si se pierde la pestaña, caducar mediante un plazo corto. No seleccionar automáticamente otra pestaña ni el último archivo del volumen. Para un segundo cliente, pedir una autorización distinta.
- El ámbito inicial solo devuelve medidas y ajustes autorizados. Excluir nombres de cliente y archivo, rutas, XML, texto libre de la imagen, metadatos incrustados, original, historial, miniaturas y credenciales. Tratar los datos del documento como entrada sin confianza. Un permiso MCP no restringe las capacidades independientes de terminal de un agente que ya tenga acceso al Mac.

### Estado y sincronización

**Lectura temprana.** La pestaña autorizada publica en memoria una instantánea acotada al completar un cambio, con identificador de sesión de documento, secuencia creciente, revisión guardada si existe, estado de guardado y estado de render. El host valida campos y límites, y usa el planificador Rust para calcular los píxeles. Al consultar, pedir actualización reciente o devolver la antigüedad y el estado. Una pestaña suspendida, una carga en curso o una imagen de otra secuencia nunca cuentan como una vista actual. No persistir estas instantáneas en el proyecto. Las medidas se refieren al lienzo con sus márgenes transparentes.

**Escritura posterior.** Antes de aceptar comandos externos, trasladar al host el estado confirmado y el control de concurrencia. Asociar una identidad al documento abierto, una época a cada arranque y una revisión a cada confirmación. Transportar valores de 64 bits como cadenas. Una sustitución cambia la identidad incluso si los bytes coinciden. El cliente antiguo de guardado completo debe pasar por las mismas comprobaciones o quedar bloqueado en modo compartido. Mantener descarga de rescate y recuperación ante fallos.

**Actualización del editor.** Mientras se comparte, consultar cambios mediante peticiones breves, con límite de concurrencia, pausa progresiva ante saturación y actualización al recuperar el foco. Objetivo propuesto de dos segundos para una pestaña visible sin cambios locales, pendiente de medición. Una pestaña limpia refresca el estado sin crear otra escritura. Una con cambios pendientes conserva el borrador y permite descargarlo. Evaluar eventos de servidor solo tras resolver el límite de conexiones descrito arriba. Probar la interrupción de eventos, la recuperación y el orden de respuestas.

## Contrato de herramientas

Los nombres son propuestas alineadas con el [catálogo general](architecture.md#proposed-command-and-mcp-tool-catalog). Publicar únicamente capacidades operativas. La interfaz web comparte las consultas y comandos de dominio. El modelo no recibe acceso a un ejecutor genérico. Un recurso MCP puede resumir el estado si el cliente lo admite. La primera integración debe funcionar solo con herramientas.

| Entrega | Herramienta y permiso | Entrada y resultado |
|---|---|---|
| 01–02 | `document_state` · consulta | Sesión ya autorizada. Devuelve tipo de fuente, muestra o proyecto, identificador temporal, secuencia, estado de guardado, revisión, ajustes permitidos y vigencia. |
| 02 | `geometry_measure` · consulta | Documento y secuencia. Devuelve ancho y alto en mm, dimensiones de salida en px, ppi de salida, ppi efectivo de un PNG si se conoce, LPI y ángulo si se usa trama. Para SVG, omitir densidad de origen sin sentido. |
| 02 | `preflight_run` · consulta | Secuencia y perfil de referencia. Devuelve códigos, gravedad, mediciones y comprobaciones pendientes. Distinguir resultados de borrador, exactos y no disponibles. |
| 03 | `preview_render` · compartir imagen | Secuencia, vista y tamaño máximo. Devuelve miniatura PNG acotada, estado y dimensiones si el cliente admite imágenes. Si falta autorización, mostrarla solo en el editor. |
| 04–05 | `commands_propose` · proponer | Lista limitada de operaciones conocidas. Devuelve diferencia, advertencias, ID de propuesta y revisión base. No guarda cambios. |
| 05 | `commands_apply` · aplicar | Propuesta aprobada en la interfaz, revisión esperada e ID de solicitud. Devuelve nueva revisión y resumen. Un lote equivale a un paso de historial. |
| 05 | `history_undo`, `history_redo` · editar | Identidad, revisión esperada e ID de solicitud. Confirmar qué operación se revierte. No deshacer silenciosamente el trabajo ajeno. |
| 06 | `export_create` · exportar | Revisión exacta aprobada, perfil y destino autorizado. Devuelve estado, dimensiones, densidad y referencia local al resultado. No adjuntar el archivo al chat automáticamente. |

**Operaciones permitidas al comenzar.** Ancho en mm con proporción bloqueada, resolución de salida, eliminación de negro, blanco o RGB y tolerancia, trama circular, frecuencia, ángulo, reducción y protecciones existentes. Reutilizar límites y redondeos. No confirmar escala inferida en nombre del usuario. Mantener los controles de eliminación de colores y trama independientes. No permitir expresiones, rutas, código o nombres de métodos libres.

**Consistencia.** Validar el lote completo sobre una copia. Vincular aprobación al documento, versión del motor, revisión, secuencia y contenido exacto de la propuesta. Invalidarla al cambiar cualquiera. Comprobar de nuevo al confirmar, persistir atómicamente y emitir un solo cambio. Ante respuesta perdida, repetir el mismo identificador y contenido debe recuperar el resultado sin otra edición. Si se reinició el host, rechazar la época anterior, releer y reconciliar antes de repetir. No reintentar a ciegas una exportación.

**Errores accionables.** Distinguir servicio apagado, sesión no autorizada, pestaña ausente, datos desactualizados, borrador pendiente, conflicto, entrada no válida, resultado vacío, render pendiente, límite excedido, cancelación y permiso revocado. Indicar si se puede reintentar. No incluir material privado en errores. Registrar localmente acción, hora, sesión opaca, revisión y resultado con retención limitada.

## Entregas propuestas y criterios de cierre

| Hito | Alcance y dependencias | Prueba de aceptación y punto de parada | Esfuerzo relativo |
|---|---|---|---|
| 01 · Conexión con datos ficticios | Probar en Apple Silicon el SDK, compilación aislada, stdio y Podman. Primero Codex, después Claude Code. Sin volumen ni acceso al editor real. | Cada cliente descubre una consulta de prueba con datos sintéticos inequívocos. Comprobar cierre, reinicio, falta de imagen, aplicación detenida y salida estándar limpia. Registrar versiones y limitaciones por cliente. | Medio |
| 02 · Consultar el editor | Tras 01, añadir emparejamiento, ámbito de medidas, publicación desde una pestaña y las tres consultas de lectura. Extraer códigos de validación reutilizables sin duplicar la lógica en el adaptador. | Ejecutar la primera demostración. Cambiar ancho manualmente y consultar de nuevo. Probar muestra, dos pestañas distintas, revocación, conflicto y pestaña cerrada. Comparar el archivo y la revisión antes y después de cada consulta. Sin escrituras provocadas por MCP. | Medio–alto |
| 03 · Ver el diseño | Tras 02, producir en el navegador una miniatura vinculada al resultado actual. Probar un máximo inicial de 1024 px por lado y 1 MiB codificado. Medir compatibilidad y coste en ambos clientes. | Sin autorización, cero bytes de imagen. Con permiso, comparar orientación, transparencia y revisión con una muestra de cuatro esquinas. Invalidar al editar. Si el cliente solo admite texto, mantener la comparación en el editor. | Medio |
| 04 · Proponer un cambio | Tras 02, extraer el primer comando Rust compartido para ajustar ancho. Mantener la propuesta aislada del autoguardado. Usar 03 solo si se devuelve imagen al cliente. | En una copia de 254 × 127 mm, proponer 280 × 140 mm. Comparar en el editor. Cancelar deja proyecto, historial y revisión intactos. Una edición concurrente invalida la propuesta. | Alto |
| 05 · Aplicar y deshacer | Tras 04, introducir autoridad alojada, validación de v1, IDs, comprobación de revisión, reintentos, actualización de pestañas y aceptación humana. Aceptar primero ancho. Ampliar a knockout, trama y protección en entregas independientes. | Web y MCP producen los mismos ajustes. Dos escritores en la misma revisión dan un éxito y un conflicto. Verificar borrador intacto, confirmación caducada, respuesta perdida, reinicio, recuperación y deshacer/rehacer. Cerrar solo tras probar la migración. | Alto |
| 06 · Preparar el PNG | Tras 05, validar la revisión, solicitar aprobación y utilizar el exportador actual con la pestaña disponible. Distinguir archivo generado de descarga confirmada. | Ejecutar la demostración final. Comparar PNG decodificado con el flujo manual, verificar alfa, orientación, dimensiones y densidad. Bloquear vacío y resultado antiguo. No abrir el portal del proveedor. | Medio–alto |
| 07 · Automatización sin navegador | Decisión posterior. Adaptar importación segura, fuentes autorizadas, rasterización y codificación nativas. Después, variantes, recetas y lotes. | Probar un SVG y un PNG desde un origen autorizado sin navegador. Documentar diferencias con el editor, límites, cancelación, nombres únicos y recuperación antes de procesar carpetas. | Alto |

**Orden recomendado.** Aprobar solo 01 inicialmente. Usar 02 como primer resultado de negocio. Adelantar la miniatura a la edición permite pedir una valoración visual sin arriesgar el documento. Si prima automatizar medidas, 04 puede seguir a 02 sin esperar a 03. Las pruebas de regresión finales de Podman y navegador del MVP deben repetirse en instalaciones desechables antes de introducir escrituras. No ejecutar pruebas destructivas sobre el volumen de trabajo.

### Encargo original de MCP 01

> En una rama aislada desde main, demuestra que un cliente local puede descubrir una única consulta de RomyDTF por MCP stdio con una muestra sintética marcada como tal. Prueba primero Codex y después Claude Code. Confirma la versión de Rust, licencia, dependencias fijadas, transporte y compatibilidad real en el Mac. Usa una imagen de prueba aislada y solo configuración temporal autorizada. No abras proyectos, no montes datos o claves, no cambies la instalación activa y no publiques puertos. Registra pruebas, limitaciones, limpieza y procedimiento para repetir la conexión. Detente antes de conectar la pestaña real.

### Decisiones que debe resolver la prueba

- **SDK y compilación.** El [SDK oficial de Rust](https://github.com/modelcontextprotocol/rust-sdk) usa Tokio. El [manifiesto de desarrollo consultado](https://github.com/modelcontextprotocol/rust-sdk/blob/main/Cargo.toml) declara Rust 1.88 y Apache-2.0. El [manifiesto del paquete](https://github.com/modelcontextprotocol/rust-sdk/blob/main/crates/rmcp/Cargo.toml) incluye el transporte de E/S. Comprobar el paquete publicado exacto, su licencia, sus dependencias transitivas y su compilación en Rust 1.85 antes de elegir versión. Si hace falta un compilador posterior, aislar primero el build del adaptador. No actualizar el núcleo a ciegas. Preparar las dependencias bloqueadas antes del build offline, revisar el contexto de construcción y excluir Tokio del WASM.
- **Clientes.** La [guía de OpenAI](https://learn.chatgpt.com/docs/extend/mcp?surface=cli) y la [guía de Claude Code](https://code.claude.com/docs/en/mcp) describen servidores locales stdio. Probar la superficie local concreta que se utilizará, el ejecutable de Podman desde una aplicación gráfica, el arranque en frío, los permisos y la disponibilidad de herramientas en una sesión nueva. No presuponer que un chat web o un ejecutor remoto ve el Mac. Anotar por separado qué clientes entregan imágenes al modelo.
- **Transporte y aislamiento.** Verificar versiones de protocolo compatibles con ambos clientes y el SDK. Seguir las reglas de [stdio de MCP](https://modelcontextprotocol.io/specification/latest/basic/transports/stdio), [herramientas MCP](https://modelcontextprotocol.io/specification/latest/server/tools) y [redes de Podman](https://docs.podman.io/en/latest/markdown/podman-run.1.html). Ensayar en 01 la unión al espacio de red de un contenedor desechable si existe. El adaptador debe funcionar sin red para la muestra y fallar de forma explícita cuando una consulta real carezca de sesión. Registrar tiempos, memoria y procesos residuales. Ninguna compatibilidad está certificada antes de la prueba.

**Decisiones de producto pendientes.** La propuesta empieza con Codex, luego Claude Code, permisos por sesión, una pestaña y aprobación visual por cada lote. El usuario podrá elegir otro orden o mantener solo consultas. No habilitar permisos persistentes, exportaciones autónomas ni envío de diseños privados por defecto.
