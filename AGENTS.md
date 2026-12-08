# FigTracker Importer

El alcance y el estado del proyecto se registran en la [raíz documental](../../../AGENTS.md). Aplica la [estrategia de validación](../../../../Scaffold%202.0/02_DEVELOPMENT/qa/validation.md) y [Definition of Done](../../../../Scaffold%202.0/02_DEVELOPMENT/docs/figtracker-api/calidad.md) de Scaffold 2.0.

- Identifica los comandos, archivos, componentes y dependencias afectados. Selecciona los archivos de pruebas del CLI, normalizador o persistencia que comprueben el cambio. Usa una base aislada para los cambios que afecten persistencia o permisos.
- Para cambios exclusivamente visuales, compila, prueba e inspecciona solo la superficie afectada. Mantén Docker, Testcontainers y SonarQube completo fuera de esa comprobación.
- Conserva las suites y umbrales. Reserva la validación completa para releases, integración de ramas, cambios arquitectónicos globales, cambios transversales que la requieran y auditorías completas solicitadas. Reutiliza las auditorías vigentes y limita el commit local a la solicitud actual.
