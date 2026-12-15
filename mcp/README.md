# RomyDTF · MCP 01

[Plan y puntos de parada](../docs/planning/mcp.md) · [Pruebas realizadas](../docs/acceptance/mcp-01.md)

Prueba aislada con una única herramienta de lectura, `romy_dtf_sample`. Sin argumentos. Llama al planificador de medidas de Rust con una muestra fija de 254 × 127 mm a 300 ppi. Devuelve texto y datos estructurados que identifican la muestra como sintética, con 3000 × 1500 px y sin conexión al editor. El proceso termina al cerrar la entrada estándar.

## Verificar en Apple Silicon

Desde la raíz de esta rama, con la máquina rootless `podman-machine-default` en marcha y Node, Codex y Claude Code disponibles en el PATH, ejecuta:

```sh
./mcp/verify.sh
```

La primera compilación puede descargar las imágenes base y el código de la dependencia fijada en el lockfile. El script copia a un directorio temporal solo el contexto de compilación, construye la imagen separada `localhost/romy-dtf-mcp-probe:0.1.0` y lanza los tests. La aplicación puede estar cerrada. La prueba no inicia ni sustituye el editor.

- `node mcp/test.mjs` prueba el protocolo, las respuestas, la salida limpia, el cierre y el reinicio.
- `node mcp/clients.mjs` usa directorios temporales para los clientes. Codex descubre y ejecuta la herramienta mediante app-server. Claude Code comprueba conexión y descubrimiento mediante su canal de control. No se envían instrucciones a modelos ni se instala una configuración personal de MCP.
- Para repetir sin reconstruir, ejecuta los dos comandos anteriores. Cada proceso usa la imagen local con la red deshabilitada, sin TTY, puertos, datos de proyectos ni secretos. La salida estándar queda reservada al protocolo. Los contenedores son efímeros. La imagen se conserva para repetir la prueba.
- Para retirar solo la imagen de prueba cuando haya terminado, usa `podman --connection podman-machine-default rmi localhost/romy-dtf-mcp-probe:0.1.0`. No es necesario borrar volúmenes o reiniciar la máquina.

Si falta la imagen o la conexión, el lanzador debe fallar y explicar el error en stderr. No se intenta sustituir el contenedor por una ejecución nativa. Los clientes usan interfaces de control que pueden cambiar según su versión. Las comprobaciones de CLI no añaden una herramienta a un chat ya abierto.

## Comprobar el binario nativo durante el desarrollo

La siguiente prueba sirve para diagnosticar el transporte independientemente de Podman. Requiere Rust 1.85 y acceso a la fuente Git en la primera preparación. Desde la raíz:

```sh
cargo fetch --manifest-path mcp/Cargo.toml --locked
cargo build --manifest-path mcp/Cargo.toml --offline --locked --release
node mcp/test.mjs ./mcp/target/release/romy-dtf-mcp-probe
node mcp/clients.mjs ./mcp/target/release/romy-dtf-mcp-probe
```

La prueba implementa el subconjunto stdio necesario para negociar 2025-11-25 o 2025-06-18, ping, listado y llamada. Limita la entrada a 64 KiB por línea y 32 niveles de anidamiento. Admite IDs de texto y enteros representables con seguridad en JavaScript. No ofrece archivos, recursos, escritura ni HTTP. El transporte experimental se limita a este hito. Revisar la adopción del SDK oficial, el aislamiento de permisos y la validación de sesiones antes de conectar una pestaña real.
