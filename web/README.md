# Licenciatura en Sistemas de Información FCyT

Interfaz web del asistente RAG de la Licenciatura en Sistemas de Información (FCyT, UADER): chat con las resoluciones, mapa 3D de correlatividades y seguimiento de avance.

## Correrlo

Hace falta Node 20 o más nuevo.

```bash
cd web
npm install
npm run dev
```

## Variables de entorno

| Variable | Para qué |
| --- | --- |
| `GOOGLE_API_KEY` | La misma clave de Gemini que usa `main.py`. Sin ella la web funciona igual, pero responde con los datos del plan y los fragmentos textuales, sin redactar. |
| `GEMINI_MODEL` | Opcional. Modelo que se prueba primero. Si falta, empieza por `gemini-3.5-flash-lite`; si uno tarda o falla, pasa solo al siguiente. |

## Cómo funciona

1. `scripts/indexar.mjs` corre antes de cada build: lee los PDF de `../Datos`, los parte por artículo o por materia y arma el índice. Para sumar un documento alcanza con dejar el PDF en esa carpeta.
2. `lib/buscar.ts` busca con BM25 en español (raíces y sinónimos). No usa embeddings ni ChromaDB, así no gasta cuota ni necesita una base aparte.
3. `app/api/preguntar` arma el prompt con los 8 mejores fragmentos y transmite la respuesta de Gemini con citas a la página del PDF.
4. `lib/plan.ts` tiene las 35 materias con sus correlatividades (Res. CS N° 397-10). Si cambia el plan, se edita ahí.
5. `lib/escena.ts` dibuja el mapa con three.js.
6. La piedra y los ríos de oro son imágenes ya dibujadas (`public/mapa`). Si cambian las materias o sus correlatividades, se vuelven a generar con `python herramientas/hornear.py`.
