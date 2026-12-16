# RomyDTF · MCP local con rmcp 3.15.0

[Plan y puntos de parada](../docs/planning/mcp.md) · [Pruebas realizadas](../docs/acceptance/mcp-01.md)

**En revisión.** Consulta las [pruebas y limitaciones de 02–07](../docs/acceptance/mcp-live.md). Los tres lanzadores usan stdio y no modifican la configuración de Codex ni de Claude Code. La imagen 0.2.0 tiene una etiqueta distinta de la prueba 0.1.1.

## Verificación completa aislada en Apple Silicon

Desde la raíz de la rama, con Podman rootless en marcha, Node 22, Codex y Claude Code en el PATH, ejecuta `./mcp/verify-live.sh`. Construye las dos imágenes MCP. Prueba los clientes con la muestra y usa un cliente de prueba local para las herramientas nuevas. Crea un host Rust desechable y una carpeta temporal con un SVG sintético. No publica puertos, monta proyectos ni sustituye el editor de trabajo. Limpia su host de prueba y su carpeta al terminar. Las imágenes quedan disponibles. La compilación inicial necesita red.

## Compartir el editor

El editor servido por Podman debe ser el de esta rama. El HTML abierto desde disco funciona sin MCP. Como comando de servidor stdio, usa la ruta absoluta de `mcp/editor.sh` sin argumentos. No incluyas la clave web. El botón MCP inicia la vinculación. Solicita `session_pair` al cliente y coteja el código antes de compartir. Una sesión autoriza una pestaña y expira a los 15 minutos. El cliente podría transmitir las medidas y cualquier miniatura autorizada a un proveedor externo.

1. Pide `document_state`. Conserva `documentId`, `sequence` y `revision` como cadenas. Usa esas tres claves en `geometry_measure`, `preflight_run` y `preview_render`. La imagen necesita un permiso adicional por consulta.
2. Pide `commands_propose` con las tres claves y `changes`. Por ejemplo, pide ancho 280 mm, 300 ppi, negro, trama a 35 LPI y 22°, y protección de detalles finos. La comparación y las advertencias aparecen en el editor. Solo se modifican los ajustes indicados. `document_state` informa también de tonos separados, bordes, trama estocástica, fuerza de protección y desgaste, y `commands_propose` puede cambiarlos. Así una sola propuesta puede contener una receta completa. La forma `custom` solo se elige en el editor, porque necesita una imagen, y esa imagen no se comparte.
3. Para solicitar la aplicación, usa `commands_apply` con las tres claves y el `proposalId`. Confirma en el editor. `history_undo` y `history_redo` también esperan tu decisión. `request_status` recibe solo el último `proposalId`. Espera una nueva instantánea guardada antes de continuar. Si recibes `stale`, `conflict` o `draft_pending`, vuelve a consultar el estado y revisa los cambios antes de repetir.
4. Solicita `export_create` con las tres claves de la versión final. Aprueba la descarga aparte. Tu navegador decide el destino. Ninguna herramienta envía un pedido.

## Lotes independientes

Consulta [preparación y recuperación](batch/README.md). Este modo requiere su propio lanzador y una receta aprobada. No accede al editor.

## Prueba original de conectividad

Prueba aislada con una única herramienta de lectura, `romy_dtf_sample`. Sin argumentos. Llama al planificador de medidas de Rust con una muestra fija de 254 × 127 mm a 300 ppi. Devuelve texto y datos estructurados que identifican la muestra como sintética, con 3000 × 1500 px y sin conexión al editor. El proceso termina al cerrar la entrada estándar.

## Verificar solo la muestra en Apple Silicon

Desde la raíz de esta rama, con la máquina rootless `podman-machine-default` en marcha y Node, Codex y Claude Code disponibles en el PATH, ejecuta:

```sh
./mcp/verify.sh
```

La primera compilación necesita red para obtener las imágenes base y las dependencias de crates.io. Solo el constructor de MCP usa Rust 1.100.1. El editor mantiene su compilador y su propio Cargo.lock.

La construcción requiere el [archivo de versiones de MCP](Cargo.lock) del repositorio. Cargo usa `fetch --locked` y luego compila con `--offline --locked`. El script compara la copia de la imagen con el archivo local y muestra las licencias declaradas por las dependencias para todos los destinos. El inventario completo queda en `/usr/share/doc/romy-dtf-mcp-probe/dependencies.txt` dentro de la imagen. El informe no sustituye la revisión de licencias antes de distribuir.

El script copia a un directorio temporal solo el contexto de compilación, construye la imagen separada `localhost/romy-dtf-mcp:0.2.0` y lanza los tests. La aplicación puede estar cerrada. La prueba no inicia ni sustituye el editor.

- `node --import tsx mcp/test.ts` prueba el protocolo, las respuestas, la salida limpia, el cierre y el reinicio.
- `node --import tsx mcp/clients.ts` usa directorios temporales para los clientes. Codex descubre y ejecuta la herramienta mediante app-server. Claude Code comprueba conexión y descubrimiento mediante su canal de control. No se envían instrucciones a modelos ni se instala una configuración personal de MCP.
- Después, el script comprueba la respuesta del lanzador con una etiqueta inexistente y que no queden contenedores de la imagen de prueba. Usa una copia efímera del lanzador con esa etiqueta y mantiene `--pull=never`. No elimina imágenes ni detiene servicios. Evita ejecutar otra sesión de la misma prueba a la vez.
- Para repetir solo las pruebas de protocolo y clientes sin reconstruir, ejecuta los dos comandos anteriores. Cada proceso usa la imagen local con la red deshabilitada, sin TTY, puertos, datos de proyectos ni secretos. La salida estándar queda reservada al protocolo. Los contenedores son efímeros. La imagen se conserva para repetir la prueba.
- Para retirar solo la imagen de prueba cuando haya terminado, usa `podman --connection podman-machine-default rmi localhost/romy-dtf-mcp:0.2.0`. No es necesario borrar volúmenes o reiniciar la máquina.

Si falta la imagen o la conexión, el lanzador debe fallar y explicar el error en stderr. No se intenta sustituir el contenedor por una ejecución nativa. Los clientes usan interfaces de control que pueden cambiar según su versión. Las comprobaciones de CLI no añaden una herramienta a un chat ya abierto.

## Comprobar el binario nativo durante el desarrollo

La siguiente prueba sirve para diagnosticar el transporte independientemente de Podman. Requiere un compilador compatible con el SDK (la imagen usa Rust 1.100.1), el archivo mcp/Cargo.lock de la rama y acceso a crates.io en la primera preparación. Desde la raíz, ejecuta lo siguiente.

```sh
cargo fetch --manifest-path mcp/Cargo.toml --locked
cargo build --manifest-path mcp/Cargo.toml --offline --locked --release
node --import tsx mcp/test.ts ./mcp/target/release/romy-dtf-mcp-probe
node --import tsx mcp/clients.ts ./mcp/target/release/romy-dtf-mcp-probe
```

El [SDK oficial rmcp 3.15.0](https://github.com/modelcontextprotocol/rust-sdk/releases/tag/rmcp-v3.15.0) gestiona stdio, la negociación y el protocolo. Probamos los saludos 2025-11-25 y 2025-06-18. Se configura un límite de 64 KiB por línea y el SDK gestiona el análisis de JSON. El servidor solo anuncia herramientas y rechaza argumentos adicionales. La muestra de este apartado no se conecta al editor.
