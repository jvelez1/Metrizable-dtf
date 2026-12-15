# MCP 01 · conexión con una muestra sintética

**Pendiente de aceptación en Podman.** Prueba del 15 de diciembre de 2026 sobre la base de `main` en `911b74b`, con el [plan](../planning/mcp.md) y el incremento de esta rama. macOS 26.6.2 arm64, Rust 1.85.0, Node 22.23.3 y cliente Podman 6.1.0. [Procedimiento reproducible](../../mcp/README.md).

| Comprobación | Resultado |
|---|---|
| Rust nativo | Compilación release offline con lockfile y dependencia preparada. El núcleo existente calculó 3000 × 1500 px a 300 ppi. |
| Protocolo | Dos inicios independientes, saludo, solicitud prematura, notificaciones, ping, herramienta única, ID con escapes, rechazo de argumentos, métodos desconocidos, errores de JSON, límites de tamaño y profundidad, cierre por EOF y salida limpia. |
| Codex CLI 0.177.4 | Sesión efímera de app-server. Descubrió la herramienta y ejecutó la consulta. Coincidieron todos los campos estructurados de la muestra. |
| Claude Code 2.1.348 | Sesión temporal con configuración aislada. El estado pasó a conectado y la lista contenía solo la herramienta prevista. No se pidió al modelo que ejecutara una consulta. |
| Cliente externo de control | El SDK oficial de TypeScript 1.32.2, instalado solo en un directorio temporal, descubrió y ejecutó la consulta sobre el binario nativo. |
| Verificación del MVP | Pasó npm run verify. 12 pruebas Rust, 33 TypeScript, validación de Svelte sin errores ni avisos y pruebas del editor empaquetado. El auxiliar Rust de sockets se ejecuta por separado y quedó sin ejecutar. |
| Lanzador y aislamiento | Un sustituto local de la CLI de Podman comprobó los argumentos de ejecución y el contexto mínimo. Se compiló ese contexto para el Mac y se repitieron los tests de protocolo y clientes. Esta prueba no valida la imagen Linux, la red ni los permisos del contenedor. |
| Podman real | La conexión con la máquina fue denegada por el entorno de ejecución. La compilación y el lanzamiento devolvieron 125. El lanzamiento dejó stdout vacío. La comprobación previa de verify.sh detuvo el flujo antes de construir. |

## Diferencia con el plan

El registro de crates no estaba accesible desde Cargo y no había caché de rmcp. Se mantuvo intacto el compilador del editor. La prueba usa un adaptador limitado en Rust y [tinyjson 2.5.1](../../THIRD_PARTY.md) fijado por commit en una compilación aparte. Sigue pendiente elegir y probar una versión compatible del SDK Rust. Evitar extender este adaptador experimental a datos reales antes de revisar esa decisión.

## Para cerrar el hito

- [ ] Ejecutar `./mcp/verify.sh` con Podman accesible y registrar versiones y resultados. Confirmar que no quedan contenedores del sondeo tras cerrar los clientes.
- [ ] Con la imagen preparada, repetir ambas pruebas sin reconstruir. Comprobar en un entorno desechable que una imagen ausente falla sin descargar nada, sin modificar imágenes o servicios del operador.
- [ ] Revisar el resultado y decidir el SDK del siguiente incremento. Detenerse antes del emparejamiento con documentos reales.
