# MCP 01 · conexión con una muestra sintética

**Prueba de conexión superada en Podman con datos sintéticos.** El adaptador experimental sigue en revisión. Prueba del 15 de diciembre de 2026 sobre la base de `main` en `911b74b`, con el [plan](../planning/mcp.md) y el incremento de esta rama. macOS 26.6.2 arm64, Rust 1.85.0, Node 22.23.3 y cliente Podman 6.1.0. [Procedimiento reproducible](../../mcp/README.md).

| Comprobación | Resultado |
|---|---|
| Rust nativo | Compilación release offline con lockfile y dependencia preparada. El núcleo existente calculó 3000 × 1500 px a 300 ppi. |
| Protocolo | Dos inicios independientes, saludo, solicitud prematura, notificaciones, ping, herramienta única, ID con escapes, rechazo de argumentos, métodos desconocidos, errores de JSON, límites de tamaño y profundidad, cierre por EOF y salida limpia. |
| Codex CLI 0.177.4 | Sesión efímera de app-server. Descubrió la herramienta y ejecutó la consulta. Coincidieron todos los campos estructurados de la muestra. |
| Claude Code 2.1.348 | Sesión temporal con configuración aislada. El estado pasó a conectado y la lista contenía solo la herramienta prevista. No se pidió al modelo que ejecutara una consulta. |
| Cliente externo de control | El SDK oficial de TypeScript 1.32.2, instalado solo en un directorio temporal, descubrió y ejecutó la consulta sobre el binario nativo. |
| Verificación del MVP | Pasó npm run verify. 12 pruebas Rust, 33 TypeScript, validación de Svelte sin errores ni avisos y pruebas del editor empaquetado. El auxiliar Rust de sockets se ejecuta por separado y quedó sin ejecutar. |
| Lanzador y aislamiento | Un sustituto local de la CLI de Podman comprobó los argumentos de ejecución y el contexto mínimo. Se compiló ese contexto para el Mac y se repitieron los tests de protocolo y clientes. Esta prueba no valida la imagen Linux, la red ni los permisos del contenedor. |
| Podman desde el entorno de revisión | La conexión con la máquina fue denegada por el entorno de ejecución. La compilación y el lanzamiento devolvieron 125. El lanzamiento dejó stdout vacío. La comprobación previa de verify.sh detuvo el flujo antes de construir. |

## Resultado del operador en Podman

El operador compartió la salida de `./mcp/verify.sh` para la prueba de la PR #32. La rama contenía `ae56d9f` en la fecha del informe. La salida identifica la imagen `localhost/romy-dtf-mcp-probe:0.1.0` con ID `448e0a478ea8d0cc32d39e340a853d46a28b622969282499a073a2eb2412975b`. El script exige una conexión rootless antes de construir.

- [x] Pasaron el ciclo de vida, los errores, los límites, la salida estándar limpia, el cierre y el reinicio.
- [x] Codex app-server descubrió y ejecutó `romy_dtf_sample` en el contenedor. Verificó la muestra de 254 × 127 mm a 300 ppi y el resultado de 3000 × 1500 px.
- [x] Claude Code se conectó y descubrió la herramienta. La prueba de Claude no ejecuta la llamada.
- [ ] Comprobar si quedan contenedores después del cierre y el fallo controlado cuando falta la imagen en un entorno desechable. El informe del operador no incluye estas comprobaciones.

## Diferencia con el plan y recomendación

La prueba utiliza [tinyjson 2.5.1](../../THIRD_PARTY.md) para interpretar JSON. El [adaptador](../../mcp/src/main.rs) implementa a mano la negociación, el ciclo de vida y el despacho de herramientas. La única operación llama a la función de medidas existente en Rust con valores fijos. El adaptador no dispone de acceso al editor, sus claves ni sus proyectos. La prueba demuestra interoperabilidad para esa operación.

Se obtuvo el código de la [versión oficial rmcp 3.15.0](https://github.com/modelcontextprotocol/rust-sdk/releases/tag/rmcp-v3.15.0) por Git. Cargo confirmó en el [manifiesto](https://github.com/modelcontextprotocol/rust-sdk/blob/64dcfe7ca0ced60b010613888101f01bbfc8cf04/Cargo.toml) Rust 1.88 como mínimo y licencia Apache-2.0. El registro de crates no resolvió desde el entorno de revisión y faltaban dependencias. El SDK no se compiló. La imagen de prueba utiliza Rust 1.85 en su propio [Containerfile](../../mcp/Containerfile).

**Propuesta antes de MCP 02.** Sustituir el adaptador de prueba por el SDK oficial manteniendo la misma muestra. Preparar un compilador compatible solo en la imagen de MCP, fijar dependencias y revisar licencias. Mantener el editor y WASM en su configuración actual. Evitar mantener dos implementaciones del protocolo.

1. Verificar el paquete publicado y sus dependencias, activar solo las funciones necesarias para servidor y stdio. Revisar la memoria del contenedor y configurar límites de entrada deliberadamente. El [transporte de referencia](https://github.com/modelcontextprotocol/rust-sdk/blob/64dcfe7ca0ced60b010613888101f01bbfc8cf04/crates/rmcp/src/transport/async_rw.rs) admite por defecto líneas de hasta 16 MiB frente a los 64 KiB de la prueba.
2. Conservar el contrato de la herramienta y repetir las pruebas nativas y de Podman con los dos clientes. Documentar diferencias justificadas en errores y cierre de sesión. Eliminar el adaptador manual y su dependencia directa al verificar la sustitución.
3. Revisar las pruebas antes de habilitar datos reales. El SDK no concede permisos ni resuelve la privacidad, la selección de pestaña o los conflictos de edición.
