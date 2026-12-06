# ConsumeLess

**Menos consumo, más posibilidades.**

ConsumeLess es una aplicación web de consumo responsable que utiliza inteligencia artificial para ayudar a las personas a aprovechar sus pertenencias antes de adquirir otras. Su primera versión se centra en la ropa y combina un armario digital, recomendaciones personalizadas y herramientas de reflexión sobre las compras.

Proyecto académico de Ingeniería en Datos e Inteligencia Artificial, Universidad Politécnica de Querétaro (UPQ), grupo IDIA231. Se relaciona con el ODS 12: Producción y consumo responsables.

## Funcionalidades

- Armario digital: registro manual y análisis multimodal de fotografías, atributos editables, filtros e historial de uso.
- Perfil avanzado: preferencias estéticas, colores, cortes, materiales, comodidad y referencias visuales opcionales.
- Outfits: combinaciones basadas en las prendas existentes, explicaciones, favoritos, registro de uso y composición visual flat lay con fotografías originales.
- Recuperación de prendas poco utilizadas.
- Evaluador de compras: identificación de artículos, similitud estética, alternativas funcionales y reflexión personalizada.
- Lista de espera: plazos configurables, actividades voluntarias y confirmación de decisiones.
- Estadísticas: aprovechamiento del armario, frecuencia y costo por uso, compras evitadas y gasto potencialmente evitado (no equivale a ahorro real).
- Segunda Vida: publicaciones locales de venta, intercambio y donación; simulación de exploración, reservas y adquisiciones en el modo de demostración.
- Modo de demostración: perfil ficticio, 25 fotografías de prendas de ejemplo, registros de uso y publicaciones circulares de prueba, separados del espacio personal.
- Respaldos, privacidad y temas claro y oscuro.

## Arquitectura y tecnologías

React 19, TypeScript, Tailwind CSS, Vite, Express, IndexedDB y el SDK `@google/genai`.

```text
Navegador (React)
  ├─ IndexedDB: perfil, prendas, imágenes e historial local
  ├─ Algoritmos locales: similitud, estadísticas y validación
  └─ API Express → plantillas de prompts → Gemini → validación → interfaz
```

El modelo configurado para texto y análisis visual es `gemini-3.1-flash-lite`. El modelo opcional de generación gráfica es `gemini-3.1-flash-lite-image`, deshabilitado por defecto. Los identificadores corresponden a la configuración del código; su disponibilidad depende de la API y de las cuotas de la cuenta utilizada.

## Instalación y ejecución local

Se requiere una versión reciente de Node.js compatible con Vite 8 (por ejemplo, Node.js 22.16 o superior dentro de una rama compatible; consultar los requisitos de las dependencias) y npm, o Bun compatible con el archivo de bloqueo incluido.

```bash
git clone https://github.com/bailarinabella/ConsumeLess.git
cd ConsumeLess
bun install --frozen-lockfile
```

Alternativamente, con npm: `npm install`. Esta alternativa resuelve las dependencias sin utilizar el bloqueo de Bun.

Crea un archivo `.env` local a partir de `.env.example` e introduce tu propia clave de Gemini si deseas utilizar las funciones de IA:

```dotenv
GEMINI_API_KEY=TU_CLAVE_LOCAL
ENABLE_GEMINI_IMAGE_GENERATION=false
```

No publiques tu archivo `.env` ni compartas claves. Sin una clave válida, las funciones manuales pueden seguir utilizándose; las operaciones que dependen de Gemini requieren acceso habilitado.

```bash
npm run dev
```

Abre `http://localhost:3000`. El servidor Express integra Vite en desarrollo y proporciona las rutas de IA. No basta con alojar únicamente los archivos estáticos en GitHub Pages.

Comprobaciones disponibles:

```bash
npm run lint
npm run build
```

Estos comandos comprueban tipos y compilación; no sustituyen las pruebas funcionales de navegador ni las llamadas reales a Gemini. La instalación y ejecución dependen del entorno y de las versiones de dependencias disponibles.

## Estructura del repositorio

| Ruta | Responsabilidad |
|---|---|
| `src/components/` | Pantallas y componentes de interfaz |
| `src/db/indexedDb.ts` | Persistencia local y separación de espacios real y demo |
| `src/constants/` | Identidad, datos ficticios y publicaciones de demostración |
| `src/services/aiClient.ts` | Comunicación del cliente con las rutas de IA |
| `src/services/circularMarketplace.ts` | Lógica local del espacio circular |
| `src/utils/` | Similitud, estadísticas, imágenes y validación de outfits |
| `src/types/domain.ts` | Entidades y tipos de dominio |
| `server.ts` | Servidor Express, rutas y controles de solicitudes |
| `server/gemini.ts` | Configuración de Gemini y esquemas de respuesta |
| `server/prompts.ts` | Plantillas centralizadas de ingeniería de prompts |
| `server/validators.ts` | Validación de resultados generados |
| `public/` | Recursos visuales y fotografías de ejemplo |

## Ingeniería de prompts

La aplicación utiliza asignación de roles, contextualización, ejemplos Few-Shot, descomposición de tareas, Prompt Chaining, respuestas JSON estructuradas y validación de resultados.

Los prompts internos se organizan en reconocimiento de prendas, análisis de referencias visuales, generación y visualización de outfits, identificación de artículos, reflexión de compras, actividades de lista de espera y redacción de publicaciones circulares.

En el evaluador de compras, la identificación mediante IA alimenta el algoritmo local de similitud, y sus resultados sirven de contexto para la reflexión. El modelo debe limitarse a los atributos disponibles y el código comprueba la validez de las prendas propuestas. Las estadísticas se calculan mediante código, no mediante estimaciones del modelo.

El servidor expone `/api/prompts-doc` para consultar la documentación de las plantillas y `/api/health` para conocer su configuración de disponibilidad. La disponibilidad indicada por esta última ruta no garantiza que una solicitud real a Gemini vaya a completarse correctamente.

## Modo de demostración

Desde la configuración del perfil se puede activar el espacio de demostración, explorar el armario ficticio y probar los módulos sin introducir cada dato manualmente. Los indicadores se calculan a partir de registros de prueba. El espacio real y el de demostración utilizan registros diferenciados en el almacenamiento local.

## Privacidad y seguridad

La aplicación mantiene la clave de Gemini en el servidor, contempla consentimiento para el procesamiento mediante IA, validación de solicitudes y resultados, saneamiento de datos y límites de solicitudes por IP. Los prompts tratan los textos e imágenes del usuario como datos no confiables. Estas medidas reducen riesgos, pero no garantizan inmunidad a ataques ni sustituyen una auditoría de seguridad.

## Limitaciones y alcance futuro

- Las publicaciones y operaciones del marketplace son locales o simuladas: no existe una red de compradores y vendedores reales, ni pagos, envíos o sincronización multiusuario.
- La generación gráfica se mantiene desactivada por defecto; el tablero flat lay utiliza fotografías originales y no representa una prueba virtual del ajuste corporal.
- Las recomendaciones dependen de la información disponible y pueden requerir corrección humana.
- Las llamadas a Gemini dependen de la conectividad, disponibilidad y cuotas del servicio.
- No se ha demostrado mediante un estudio longitudinal que la aplicación reduzca el consumo real ni se calculan beneficios ambientales sin evidencia.
- Como ampliaciones futuras se consideran la sincronización entre usuarios, un marketplace real con controles de seguridad y otras categorías de pertenencias.

## Equipo

**Universidad Politécnica de Querétaro — Ingeniería en Datos e Inteligencia Artificial**

Asignatura: Introducción a la Ingeniería en Datos e Inteligencia Artificial.

Profesor: M.T.A. Rene Francisco Santana Cruz.

Grupo: IDIA231.

- Ana Belén Jiménez Juárez
- Henry Isaac Servin Avila
- Gabriela Jaime Sanchez
- Areli Perez Toribio

Desarrollado con asistencia de ChatGPT, Gemini, Perplexity, NotebookLM, Claude y Google AI Studio, mediante investigación, ingeniería de prompts, diseño iterativo y pruebas supervisadas.
