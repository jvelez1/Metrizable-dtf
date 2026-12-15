# RomyDTF · MCP 01.1 · SDK oficial de Rust

[Plan y puntos de parada](../docs/planning/mcp.md) · [Pruebas realizadas](../docs/acceptance/mcp-01.md)

Prueba aislada con una única herramienta de lectura, `romy_dtf_sample`. Sin argumentos. Llama al planificador de medidas de Rust con una muestra fija de 254 × 127 mm a 300 ppi. Devuelve texto y datos estructurados que identifican la muestra como sintética, con 3000 × 1500 px y sin conexión al editor. El proceso termina al cerrar la entrada estándar.

## Verificar en Apple Silicon

Desde la raíz de esta rama, con la máquina rootless `podman-machine-default` en marcha y Node, Codex y Claude Code disponibles en el PATH, ejecuta:

```sh
./mcp/verify.sh
```

La primera compilación necesita red para obtener las imágenes base y las dependencias de crates.io. Solo el constructor de MCP usa Rust 1.100.1. El editor mantiene su compilador y su propio Cargo.lock.

Si falta `mcp/Cargo.lock`, Cargo resuelve las versiones dentro del constructor. El script recupera el archivo de la imagen sin montar carpetas. Conservarlo para revisar y añadir a la rama antes de fusionar. Con el archivo presente, la compilación exige que coincida y falla si está desactualizado. El paso de compilación de Rust se ejecuta con `--offline --locked` tras preparar las dependencias.

El script copia a un directorio temporal solo el contexto de compilación, construye la imagen separada `localhost/romy-dtf-mcp-probe:0.1.1` y lanza los tests. La aplicación puede estar cerrada. La prueba no inicia ni sustituye el editor.

- `node mcp/test.mjs` prueba el protocolo, las respuestas, la salida limpia, el cierre y el reinicio.
- `node mcp/clients.mjs` usa directorios temporales para los clientes. Codex descubre y ejecuta la herramienta mediante app-server. Claude Code comprueba conexión y descubrimiento mediante su canal de control. No se envían instrucciones a modelos ni se instala una configuración personal de MCP.
- Para repetir sin reconstruir, ejecuta los dos comandos anteriores. Cada proceso usa la imagen local con la red deshabilitada, sin TTY, puertos, datos de proyectos ni secretos. La salida estándar queda reservada al protocolo. Los contenedores son efímeros. La imagen se conserva para repetir la prueba.
- Para retirar solo la imagen de prueba cuando haya terminado, usa `podman --connection podman-machine-default rmi localhost/romy-dtf-mcp-probe:0.1.1`. No es necesario borrar volúmenes o reiniciar la máquina.

Si falta la imagen o la conexión, el lanzador debe fallar y explicar el error en stderr. No se intenta sustituir el contenedor por una ejecución nativa. Los clientes usan interfaces de control que pueden cambiar según su versión. Las comprobaciones de CLI no añaden una herramienta a un chat ya abierto.

## Comprobar el binario nativo durante el desarrollo

La siguiente prueba sirve para diagnosticar el transporte independientemente de Podman. Requiere un compilador compatible con el SDK (la imagen usa Rust 1.100.1), el archivo mcp/Cargo.lock ya generado y acceso a crates.io en la primera preparación. Desde la raíz, ejecuta lo siguiente.

```sh
cargo fetch --manifest-path mcp/Cargo.toml --locked
cargo build --manifest-path mcp/Cargo.toml --offline --locked --release
node mcp/test.mjs ./mcp/target/release/romy-dtf-mcp-probe
node mcp/clients.mjs ./mcp/target/release/romy-dtf-mcp-probe
```

El [SDK oficial rmcp 3.15.0](https://github.com/modelcontextprotocol/rust-sdk/releases/tag/rmcp-v3.15.0) gestiona stdio, la negociación y el protocolo. Probamos los saludos 2025-11-25 y 2025-06-18. Se configura un límite de 64 KiB por línea y el SDK gestiona el análisis de JSON. El servidor solo anuncia herramientas y rechaza argumentos adicionales. No se conecta a proyectos, recursos, escritura ni HTTP. Detenerse aquí antes de MCP 02.
