# EAMR Sensor Lab 1.1.1

PWA de sensores del teléfono con registro y exportación CSV, fichas, casos de uso y planes de lección STEM.

## Publicar en GitHub Pages
1. Crea un repositorio y sube todos los archivos a la raíz (sin carpetas).
2. Settings → Pages → Deploy from a branch → main / root.
3. Abre la URL https en el teléfono y usa "Instalar app" / "Añadir a pantalla de inicio".

Al publicar cambios, sube el número de versión en `sw.js` (constante `C`) y en `core.js` (`VERSION`).

## Activar magnetómetro y sensor de luz (Chrome / Brave)
`chrome://flags/#enable-experimental-web-platform-features` → Enabled → reiniciar. Activa también otras funciones experimentales del navegador.
Es una función experimental: puede cambiar o desaparecer. Samsung Internet puede no ofrecerla.

Brave bloquea los sensores de movimiento por omisión: permítelos en la configuración del sitio.

## Novedades 1.1.0
- Magnetismo: calibración guiada (sesgo y escala, con residuo y cobertura), filtros, cero de fondo, detector audible, brújula compensada por inclinación y declinación.
- Acústica: ponderación A/C/Z, Leq, calibración con referencia, afinador, barrido y ruido, osciloscopio con disparo.
- Espectro y espectrograma: FFT hasta 32768, cinco ventanas, bandas de octava, referencia, THD, cursor, cascada 3D, PNG y CSV.
- Robustez: recuperación de grabaciones, aviso de actualización y pantalla de Diagnóstico.

## Límites de una PWA (no son fallos)
| Función | Estado en la web | Qué hace la app |
|---|---|---|
| Barómetro | El A34 no tiene | Modelo Open-Meteo o captura manual |
| Proximidad | No accesible | Fotopuerta con cámara |
| Wi-Fi (dBm) | No accesible | Latencia y estimación de red |
| Satélites GPS | No accesible | Precisión en metros |
| Temperatura de batería | No accesible | Captura manual + % de batería |
| Frecuencia de muestreo | Limitada a unos 60 Hz | Muestra la tasa real |
| Grabar con pantalla apagada | No fiable | Al ocultar la app, guarda y detiene |

## Archivos
`index.html` interfaz · `boot.js` arranque y recuperación · `dsp.js` matemáticas · `acoustics.js` acústica · `magnet.js` magnetismo · `core.js` sensores, gráficas, CSV · `tools.js` herramientas · `info.js` contenido educativo · `sw.js` offline · `ping.txt` prueba de latencia.

## Privacidad
Los datos se quedan en el teléfono. Única salida: el Barómetro, al pulsar "Consultar", envía la ubicación redondeada a 2 decimales a open-meteo.com. Borrar los datos del sitio borra las grabaciones: exporta lo importante.

## Auditoría (marco PASEF v1.0 STABLE, sin modificarlo)
Se aplicó el ciclo Comprender → Entregar usando el Documento Maestro disponible (índice y decisiones; no el texto íntegro de los Libros I–V). No se emite CDE ni índices constitucionales: falta la validación en el dispositivo real.

Verificado en Chromium de escritorio con sensores simulados. Pendiente en el A34: sensores reales, flash, Compartir, Wake Lock, instalación y Samsung Internet.

### Lista de prueba en el teléfono
- [ ] Fuerza G en reposo: total ≈ 1.00
- [ ] Giro sobre la mesa: eje z del giroscopio responde
- [ ] Brújula coincide con otra brújula
- [ ] Magnetómetro tras activar la opción experimental
- [ ] Detector de tono con 440 Hz
- [ ] Estroboscopio enciende el flash
- [ ] Grabar → 📁 → Compartir a Drive
- [ ] Modo avión: la app abre
- [ ] Diagnóstico: copiar el informe
- [ ] Calibrar magnetómetro: residuo menor de 5 %
- [ ] Comparar el rumbo con otra brújula en 0°, 90°, 180° y 270°
- [ ] Analizador: un tono de 1000 Hz aparece en 1 kHz
