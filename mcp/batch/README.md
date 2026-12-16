# Lotes locales sin navegador · experimental

Este modo permite que un cliente ejecute una única receta revisada por el operador. Se usa una imagen separada de Podman con red desactivada. No conecta con el editor ni monta el volumen de proyectos. No añadas el servidor a un cliente al que no quieras conceder permiso para producir los archivos descritos.

## Preparación

1. Compila primero `./mcp/build.sh` y luego `./mcp/build-batch.sh` desde la raíz. La prueba `./mcp/verify-live.sh` también construye ambas imágenes.
2. Crea dos carpetas dedicadas, `~/RomyDTF-Batch/input` y `~/RomyDTF-Batch/output`. Coloca exclusivamente los originales autorizados y `manifest.json` en la primera. La segunda debe admitir escritura y enlaces duros. No uses enlaces simbólicos en las rutas. No abras acceso al directorio personal.
3. Calcula el SHA-256 de cada original con `shasum -a 256`. Revisa el ancho físico de cada diseño y los ajustes. En el siguiente ejemplo, sustituye el valor de sha256 por los 64 caracteres hexadecimales del SVG.

```json
{
  "version": 1,
  "defaults": { "width": 280, "ppi": 300, "screen": true, "lpi": 35, "angle": 22 },
  "items": [
    {
      "file": "montana.svg",
      "id": "montana-negro",
      "sha256": "REEMPLAZAR",
      "settings": { "black": true, "fine": true }
    }
  ]
}
```

4. Revisa el archivo final y calcula `shasum -a 256 ~/RomyDTF-Batch/input/manifest.json`. En el cliente usa la ruta absoluta a `mcp/batch.sh` y un único argumento fijo con ese hash en minúsculas. Cambiar un original o la receta requiere actualizar los hashes y autorizar otra sesión. No pases nombres ni carpetas como argumentos MCP.
5. `batch_inspect` comprueba la sesión. La lectura y la validación completa empiezan con `batch_run`. `batch_status` devuelve estado y contadores agregados. Repetir `batch_run` en la misma sesión devuelve el estado actual. `batch_cancel` pide parar en el próximo límite de procesamiento. Mantén abierto el cliente hasta que termine. Las herramientas no aceptan argumentos.

## Límites y recuperación

- Hasta 20 elementos en serie. Receta de 64 KiB como máximo. Cada id debe ser único, en minúsculas, con letras ASCII, números, guiones y guiones bajos. Usa un nombre simple para el original, sin rutas ni espacios. Crea variantes repitiendo el mismo original con id y ajustes distintos.
- Ancho en mm obligatorio con hasta tres decimales. El campo `settings` sustituye solo los ajustes indicados en `defaults`. Se usan los valores del [modelo](../../src/model.ts) para el resto. La receta no admite la forma `custom`, porque no incluye la imagen del patrón. El ancho explícito constituye la decisión del operador sobre escala. Máximo 12 millones de píxeles de salida por elemento. Sin fuentes externas.
- SVG sujeto al filtro del editor. PNG RGB o RGBA de 8 bits, sin entrelazado, perfiles, orientación, gamma personalizada ni escalado. El lector admite únicamente IHDR, IDAT, IEND, pHYs, sRGB, tEXt, iTXt y tIME. Revisa manualmente cada resultado antes de enviarlo al proveedor.
- Los archivos completos se publican como `id.png` y `report-UUID.json`. El informe incluye hash, dimensiones, píxeles por metro y [avisos por índice](../../src/checks.ts), o el motivo del error por elemento. No se reemplaza un archivo previo. Si el trabajo acaba de forma abrupta puede quedar un archivo oculto `.part` y faltar el informe. Conserva los PNG completos, comprueba los resultados y autoriza una receta nueva con solo los elementos pendientes. La sesión no reanuda trabajos de forma automática.
