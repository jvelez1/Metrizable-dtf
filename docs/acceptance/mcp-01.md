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

### Segunda compilación de 0.1.1 con Cargo.lock en la rama

El operador repitió [la verificación](../../mcp/verify.sh) en su Mac con Apple Silicon. El código probado corresponde a [f5ceefb](https://github.com/jvelez1/romy-dtf/commit/f5ceefb51fa1f4b0df323e8b6e7acefd59d5fcef). La imagen `localhost/romy-dtf-mcp-probe:0.1.1` obtuvo el ID `9fd6f70fd7e408ffd693927931cc9c7d457f88e6b82b81dd9a31deeaf462d197`. Estos resultados proceden de la salida compartida por el operador. El entorno de revisión no tiene acceso al socket de Podman.

- [x] El archivo `Cargo.lock` extraído de la imagen coincidió byte a byte con [el de la rama](../../mcp/Cargo.lock). Esto verifica la resolución de dependencias. El ID de imagen cambió entre compilaciones.
- [x] Pasaron la muestra, los errores de protocolo, el límite de 64 KiB, la salida estándar limpia, el cierre y el reinicio.
- [x] Codex app-server descubrió y ejecutó la consulta. Claude Code se conectó y descubrió la herramienta. La prueba de Claude cubre el descubrimiento.
- [x] El lanzador con una etiqueta inexistente y `--pull=never` devolvió 125, indicó la etiqueta en stderr y dejó stdout vacío.
- [x] Tras el cierre, la consulta de Podman para la imagen de prueba no encontró contenedores, ni siquiera detenidos.

La prueba termina aquí. La muestra no requiere el editor y no accede a proyectos. No se registró el estado del editor durante la ejecución. Las pruebas no habilitan un servidor permanente ni autorizan el acceso a documentos reales.

### Licencias declaradas

El informe de `cargo tree` para todos los destinos mostró nueve expresiones distintas. Se conserva el detalle por paquete dentro de la imagen en `/usr/share/doc/romy-dtf-mcp-probe/dependencies.txt`.

- `(MIT OR Apache-2.0) AND Unicode-3.0`
- `Apache-2.0`
- `Apache-2.0 OR MIT`
- `Apache-2.0 WITH LLVM-exception OR Apache-2.0 OR MIT`
- `MIT`
- `MIT OR Apache-2.0`
- `MIT OR Apache-2.0 OR LGPL-2.1-or-later`
- `Unlicense OR MIT`
- `Zlib OR Apache-2.0 OR MIT`

Según la [sintaxis SPDX](https://spdx.github.io/spdx-spec/v3.0/annexes/SPDX-license-expressions/), LGPL aparece como alternativa a MIT o Apache-2.0. La primera expresión combina la opción MIT o Apache-2.0 con [Unicode-3.0](https://spdx.org/licenses/Unicode-3.0.html). Antes de redistribuir, revisar por componente las licencias y avisos que correspondan al binario y a la imagen base. La lista agrupa varios destinos y no determina qué se distribuye.

### Límites del ensayo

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
- La prueba inicial de 0.1.0 no comprobó la retirada de contenedores ni el fallo sin imagen. Ambas comprobaciones pasaron en la segunda ejecución de 0.1.1.
