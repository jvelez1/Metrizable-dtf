# MCP 01 · conexión con una muestra sintética

## MCP 01.1 · conexión verificada con el SDK oficial en la imagen 0.1.1

La rama sustituye el adaptador manual y tinyjson por [rmcp 3.15.0](https://github.com/modelcontextprotocol/rust-sdk/releases/tag/rmcp-v3.15.0) con las funciones de servidor y stdio. El [manifiesto del SDK](https://github.com/modelcontextprotocol/rust-sdk/blob/64dcfe7ca0ced60b010613888101f01bbfc8cf04/Cargo.toml) exige Rust 1.88 como mínimo. Solo el [constructor de MCP](../../mcp/Containerfile) cambia a Rust 1.100.1. El cálculo sigue en el núcleo de RomyDTF, con los mismos valores fijos.

- [x] Revisión de la API del SDK en su etiqueta oficial, formato Rust, metadatos del manifiesto sin dependencias y sintaxis de scripts. La prueba nueva rechaza el binario 0.1.0.
- [x] Prueba de scripts con un sustituto temporal de la CLI de Podman. Verificó el contexto mínimo, la recuperación y comparación del archivo de versiones, el rechazo de diferencias, la etiqueta nueva y el rechazo de argumentos. No ejecutó contenedores.
- [x] Verificación del editor con `npm run verify`. Pasaron 12 pruebas Rust y 33 TypeScript, la comprobación de Svelte y el paquete offline. La prueba auxiliar de sockets quedó excluida.
### Primera compilación de 0.1.1 en el Mac del operador

El 15 de diciembre de 2026 el operador compartió la salida de [verify.sh](../../mcp/verify.sh) con la rama en `3ac1718`. El script exigía una máquina rootless. Imagen `localhost/romy-dtf-mcp-probe:0.1.1`, ID `8ce376f5a06d9f8408714785809800e878d4edf870dedfb23f0a6f8e46fda97a`. Se generó el archivo de versiones dentro del constructor antes de compilar con `--offline --locked`.

- [x] Protocolo con rmcp, muestra aislada, errores, límite de 64 KiB, salida limpia, cierre por EOF y reinicio.
- [x] Codex app-server descubrió y ejecutó `romy_dtf_sample`. El test verificó 254 × 127 mm a 300 ppi, 3000 × 1500 px y los indicadores de muestra sintética sin editor.
- [x] Claude Code se conectó y descubrió la única herramienta. No se probó su ejecución desde Claude.
- [x] Revisión de [mcp/Cargo.lock](../../mcp/Cargo.lock) y incorporación a la rama. SHA-256 `c19464aa9b13ad1319c120dd2ac5521d30678568ac2b2068baa91301646d948b`. Hay 2 paquetes locales y 69 de crates.io con campos SHA-256 válidos en formato. El grafo está cerrado y coincide con las versiones directas del manifiesto, incluidas rmcp 3.15.0, Tokio 1.54.2 y serde_json 1.0.157. No quedan dependencias Git ni tinyjson. Esta comprobación estructural no descargó los paquetes para recalcular sus sumas.

### Verificación de la compilación con el archivo ya incorporado

Se retiró la generación automática. La verificación usa el archivo de la rama y lo compara con el que se incluye en la imagen. Se probó el script con una CLI simulada en un directorio temporal. Detectó archivo ausente o distinto, etiqueta de prueba ya existente, salida inesperada, error de conexión y contenedores pendientes. El entorno de revisión sigue sin poder conectarse a la máquina Podman.

- [ ] Repetir [la verificación](../../mcp/README.md) en el Mac, confirmar la comparación de versiones y los dos clientes. Registrar el ID de la nueva compilación.
- [ ] Comprobar en Podman la ausencia de contenedores de prueba tras el cierre y el fallo controlado con una etiqueta inexistente. No borrar imágenes ni detener servicios del usuario.
- [ ] Revisar el informe de licencias declaradas que genera el constructor. Completar la revisión de avisos y licencias transitivas antes de redistribuir.

El [transporte del SDK](https://github.com/modelcontextprotocol/rust-sdk/blob/64dcfe7ca0ced60b010613888101f01bbfc8cf04/crates/rmcp/src/transport/async_rw.rs) se limita a 64 KiB por línea. La prueba espera cada respuesta antes de cerrar stdin. Un JSON incompleto se ignora y una petición demasiado larga con identificador recuperable debe producir -32600. El SDK decide la profundidad de JSON y el ciclo de vida. No se conserva el límite manual de 32 niveles. La muestra sigue aislada de pestañas, documentos y claves. MCP 02 queda fuera de esta prueba.

## Historial · adaptador experimental 0.1.0

Estos resultados corresponden únicamente al binario anterior. Prueba del 15 de diciembre de 2026 sobre la base de `main` en `911b74b`, con el [plan](../planning/mcp.md) y el incremento de esta rama. macOS 26.6.2 arm64, Rust 1.85.0, Node 22.23.3 y cliente Podman 6.1.0. [Procedimiento reproducible](../../mcp/README.md).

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

### Resultado del operador en Podman con 0.1.0

El operador compartió la salida de `./mcp/verify.sh` para la prueba de la PR #32. La rama contenía `ae56d9f` en la fecha del informe. La salida identifica la imagen `localhost/romy-dtf-mcp-probe:0.1.0` con ID `448e0a478ea8d0cc32d39e340a853d46a28b622969282499a073a2eb2412975b`. El script exige una conexión rootless antes de construir.

- [x] Pasaron el ciclo de vida, los errores, los límites, la salida estándar limpia, el cierre y el reinicio.
- [x] Codex app-server descubrió y ejecutó `romy_dtf_sample` en el contenedor. Verificó la muestra de 254 × 127 mm a 300 ppi y el resultado de 3000 × 1500 px.
- [x] Claude Code se conectó y descubrió la herramienta. La prueba de Claude no ejecuta la llamada.
- [ ] Comprobar si quedan contenedores después del cierre y el fallo controlado cuando falta la imagen en un entorno desechable. El informe del operador no incluye estas comprobaciones.
