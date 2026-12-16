# MCP 02–07 · rama de integración

Base `44a9171`. No altera la instalación activa ni registra clientes. Se conserva la prueba aislada de MCP 01.

## 02 · Consultas

El editor servido por Podman ofrece MCP en la barra superior. Abre la vinculación, pide al cliente que ejecute `session_pair`, compara el código y confirma las medidas. El adaptador de [editor.sh](../../mcp/editor.sh) usa el espacio de red del editor y solo llama a 127.0.0.1:8080. Ningún volumen ni clave del editor se monta en él. La red compartida no impide otras conexiones por sí misma. Usa un cliente de confianza.

Una sola pestaña y cliente a la vez. La ventana de vinculación dura dos minutos. El permiso dura quince minutos y caduca tras quince segundos sin publicaciones. Cambiar de diseño o cerrar la pestaña invalida el permiso. Cada consulta trae antigüedad y revisión. `geometry_measure` y `preflight_run` requieren los tres identificadores de `document_state`. Una revisión distinta del archivo local bloquea la consulta.

Pruebas locales de Rust y TypeScript con datos sintéticos, incluyendo actualizaciones, revocación, expiración, otra pestaña, conflictos y reducción de datos. Verificación de Svelte sin errores. La ejecución de la nueva imagen con rmcp y clientes reales sigue pendiente en Podman.

## 03 · Miniatura de un solo uso

Desde MCP, pulsa «Compartir miniatura una vez». El cliente tiene 60 segundos para ejecutar `preview_render` con los mismos identificadores. Se comparte el lienzo procesado con transparencia, sin el fondo de simulación. Se limita a 1024 px por lado y menos de 1 MiB de PNG. El editor vuelve a codificar la miniatura y reduce sus dimensiones si hace falta. Se descarta al cambiar la instantánea, revocar o consumir. El proveedor del cliente podría conservar lo recibido. La prueba Rust verifica denegación sin permiso, un solo uso e invalidación.

## 04 · Propuesta y comparación

`commands_propose` recibe identificadores y un objeto parcial `changes`. El servidor valida una lista cerrada de ajustes y conserva una sola propuesta durante dos minutos. El editor usa su renderizador para la comparación y vuelve a calcular el alto con la proporción original. Descartar no genera un paso de historial. Rust y TypeScript verifican la propuesta de 254 × 127 a 280 × 140 mm, conservación del original y rechazo de valores inválidos.

## 05 · Confirmación, historial y recuperación

Tras comparar, el cliente debe solicitar `commands_apply` con los identificadores y el `proposalId`. También puede solicitar `history_undo` o `history_redo`. Cada acción exige otro clic en la pestaña vinculada. `request_status` solo conoce la última petición de la sesión. Consultar `document_state` tras la siguiente sincronización para conocer la nueva revisión.

El editor autenticado compone y reabre v1 con el mismo lector que la recuperación. Rust comprueba permiso, caducidad, revisión, envoltorio y conservación del original antes de la escritura atómica. No se migran datos. El host confía en el editor para validar los ajustes y el historial de v1. El adaptador nunca recibe ni envía el proyecto. Una pestaña limpia del mismo origen con BroadcastChannel puede adoptar la siguiente revisión si coincide el original. Una pestaña con edición pendiente conserva su borrador y aplica la protección habitual ante conflicto.

Pruebas con síntesis de respuesta perdida, revisión ajena, intento de confirmar desde el adaptador, solicitud caducada, repetición, historial y borrador concurrente. Sigue pendiente verificar dos pestañas reales y la recuperación en Podman.

## 06 · PNG en la pestaña

`export_create` pide aprobación independiente para la revisión actual. Confirmar escala inferida en el editor antes. El editor enseña medidas y advertencias, usa el mismo worker y el render nativo del botón manual, comprueba la revisión otra vez y pide la descarga al navegador. `request_status` puede mostrar requested, rendering, generated, cancelled, failed, declined o expired. «generated» no confirma la descarga en disco. No se entrega archivo, ruta ni nombre a MCP. La última solicitud ya generada para la misma revisión devuelve su recibo. Cada solicitud nueva requiere otro clic.

Tras `npm run verify`, ejecutar `node --import tsx tests/editor.ts --share`. La prueba acciona el editor empaquetado con DOM simulado y conecta sus peticiones HTTP al enrutador Rust mediante tuberías, sin abrir puertos. Verifica autorización, cambio del ejemplo a 25,4 mm con eliminación de negro, aplicación, revisión, exportación de 300 px de ancho, igualdad byte a byte con la descarga manual y revocación. Esta prueba pasó aquí y no cubre el transporte rmcp, el comportamiento de descarga del navegador ni el cliente real.

## 07 · Lotes independientes

[Instrucciones](../../mcp/batch/README.md). En vez de introducir otro lector SVG para Rust, se reutilizan el filtro del editor, la rasterización resvg WASM, el planificador y procesador Rust nativo, las comprobaciones y la codificación PNG existentes. En Node se utilizan jsdom para el XML y pngjs para un subconjunto de PNG. El proceso de lotes se distribuye aparte y no se inicia durante el uso normal del editor.

La prueba `node --import tsx mcp/batch/test.mjs` pasó localmente tras `npm run verify`. Para dos figuras sintéticas equivalentes comparó PNG completos y píxeles con Rust WASM, verificó densidad, variante, rechazo de escalado PNG, contenido modificado, SVG con script, enlace simbólico, resultado vacío, nombres repetidos, hash de receta erróneo, no sobrescritura y cancelación previa al primer elemento. No valida toda la gama de PNG, fuentes, perfiles ICC, equivalencia entre navegadores o impresiones reales.

## Qué falta antes de fusionar

- Ejecutar `./mcp/verify-live.sh` en la rama con acceso al socket de Podman. Verificar compilación de rmcp y tests de su esquema, red interna, archivos montados, permisos de salida y enlaces duros en la máquina virtual. Aquí el socket denegó acceso y Cargo no pudo obtener las dependencias del registro. La versión anterior de la muestra aprobada no valida esta nueva imagen.
- Repetir `npm run test:browser` en un entorno que permita abrir Chromium. El arranque local fue bloqueado por macOS. El ensayo del editor con DOM simulado también cubrió deshacer y rehacer tras exportar, usando solicitudes HTTP en memoria.
- Validar el botón, la miniatura con cuatro esquinas, dos pestañas reales, pérdida de conexión y guardado en un volumen desechable. Confirmar con cada cliente el consumo de imágenes y las autorizaciones. No se configuraron clientes ni se accedió a proyectos del usuario.
- La sesión solo guarda en memoria el último recibo, sin registro duradero de acciones. El permiso de la pestaña se controla por plazo y se invalida al siguiente acceso si dejó de publicar. Una revisión confirmada exige volver a leer el estado. No hay migración de formato, acceso autónomo al proyecto, conexión al proveedor ni garantías de impresión.
