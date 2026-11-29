# FINDEX CRM — Documentación Técnica y Operativa

## 1. Descripción General

**FINDEX CRM** es la primera aplicación modular nativa integrada en el **Motor Universal de Módulos** de la intranet corporativa `corporate-bi-platform`.

- **Ruta de acceso**: `/intranet/modulos/crm`
- **Identificador de módulo**: `slug: "crm"`, `module_type: "APP"`, `render_mode: "INTERNAL_COMPONENT"`, `config: { "app_key": "findex-crm", "full_bleed": true }`
- **Autenticación única**: Reutiliza íntegramente **Supabase Auth (cookies SSR)** y la tabla `public.profiles`. No existen logins paralelos ni tablas de usuarios duplicadas.
- **Autorización por módulo y rol**: Solo pueden ingresar usuarios autenticados activos en `public.profiles` con asignación vigente en `public.user_modules` (o administradores con rol `ADMIN`).
- **Identidad visual**: Paleta tricolor oficial Findex (`#0D1B2A` Azul Marino, `#159F91` Turquesa, `#D99A55` Ámbar Dorado).
- **Zona horaria oficial**: `America/Santiago`.

---

## 2. Arquitectura Modular y de Carpetas

```text
src/
├── types/crm.ts                                  # Contratos TypeScript del dominio CRM
├── lib/crm/
│   ├── auth.ts                                   # Verificación de sesión, CSRF Origin, módulo y auditoría
│   ├── rut.ts                                    # Validación módulo 11, normalización y formato de RUT chileno
│   ├── datetime.ts                               # Formateadores America/Santiago y conversión CLP/UF/USD
│   ├── validators.ts                             # Esquemas Zod para todas las entidades CRM
│   └── export.ts                                 # Exportación segura CSV (RFC-4180) y Excel (.xlsx via exceljs)
├── services/
│   └── crm-users.service.ts                      # Listado seguro de usuarios asignables desde public.profiles
├── app/api/crm/
│   ├── bootstrap/route.ts                        # Carga inicial de catálogos, usuarios, settings y alertas
│   ├── search/route.ts                           # Búsqueda global (empresas, contactos, leads, oportunidades, tareas)
│   ├── dashboard/route.ts                        # 14 KPIs ejecutivos + 8 series gráficas con filtros globales
│   ├── reports/route.ts                          # 13 reportes comerciales en JSON, CSV y Excel (.xlsx)
│   ├── config/route.ts                           # CRUD ADMIN de etapas, orígenes, tipos, productos, catálogos y parámetros
│   ├── companies/route.ts & [id]/route.ts        # CRUD empresas + Ficha 360° completa
│   ├── contacts/route.ts & [id]/route.ts         # CRUD contactos
│   ├── leads/route.ts, [id]/route.ts & [id]/convert/route.ts # CRUD prospectos + conversión deduplicada
│   ├── opportunities/route.ts, [id]/route.ts & [id]/stage/route.ts # Pipeline Kanban + historial de etapas
│   ├── activities/route.ts                       # Timeline de actividades comerciales
│   ├── tasks/route.ts & [id]/route.ts            # Gestión de tareas y vencimientos
│   ├── events/route.ts & [id]/route.ts           # Calendario (eventos + participantes + tareas con vencimiento)
│   ├── notes/route.ts                            # Notas fijables por entidad
│   ├── attachments/route.ts & [id]/route.ts      # Adjuntos privados en bucket Storage crm-attachments
│   └── import/route.ts                           # Importación CSV/XLSX en 2 pasos (preview + commit)
└── modules/
    ├── registry-meta.ts                          # Registro de metadatos "findex-crm"
    ├── registry.ts                               # Registro lazy-loaded del componente FindexCrmApp
    └── applications/crm/
        ├── FindexCrmApp.tsx                      # Entrypoint raíz del módulo CRM
        ├── components/
        │   ├── CrmShell.tsx                      # Sidebar interno de 10 secciones + búsqueda + alertas + retorno a intranet
        │   ├── CompanyDetail360.tsx              # Ficha 360° de empresa (9 pestañas)
        │   └── ImportWizardDialog.tsx            # Asistente de importación masiva con vista previa
        └── views/
            ├── DashboardView.tsx                 # Dashboard ejecutivo (14 KPIs + 8 gráficos Recharts)
            ├── CompaniesView.tsx                 # Empresas y acceso a Ficha 360°
            ├── ContactsView.tsx                  # Contactos
            ├── LeadsView.tsx                     # Prospectos y conversión
            ├── OpportunitiesView.tsx             # Oportunidades (Kanban drag-and-drop + Tabla)
            ├── CalendarView.tsx                  # Calendario (Mes/Semana/Día/Agenda + drag-and-drop + Personal/General)
            ├── ActivitiesView.tsx                # Timeline centralizado de actividades
            ├── TasksView.tsx                     # Tareas con alertas de vencimiento
            ├── ReportsView.tsx                   # 13 reportes comerciales con descarga CSV y XLSX
            └── SettingsView.tsx                  # Configuración administrativa (solo ADMIN)
```

---

## 3. Modelo de Datos y Seguridad (Supabase PostgreSQL + RLS)

### 3.1 Tablas creadas (18 tablas con RLS activo)
Migraciones reversibles en `supabase/migrations/`:
- `20261129_findex_crm_schema_up.sql` / `20261129_findex_crm_schema_down.sql`
- `20261129_findex_crm_storage_up.sql` / `20261129_findex_crm_storage_down.sql`

| Categoría | Tablas |
| :--- | :--- |
| Configuración y catálogos | `crm_settings`, `crm_catalog_items`, `crm_lead_sources`, `crm_activity_types`, `crm_products`, `crm_pipeline_stages` |
| Núcleo comercial | `crm_companies` (índice único parcial en `rut_normalized`), `crm_contacts`, `crm_leads`, `crm_opportunities` (`weighted_value` generada), `crm_stage_history` (trigger automático `trg_crm_opportunities_stage_history`) |
| Productividad y colaboración | `crm_activities`, `crm_tasks`, `crm_events`, `crm_event_attendees`, `crm_notes`, `crm_attachments` |
| Auditoría | `crm_audit_logs` |

### 3.2 Bucket de Storage Privado
- **Bucket**: `crm-attachments` (`public = false`, límite 15 MB por archivo).
- **Acceso**: Exclusivamente vía API `/api/crm/attachments` y `/api/crm/attachments/[id]` validando sesión, módulo CRM y visibilidad RLS de la entidad padre.

### 3.3 Funciones de Seguridad (`private.*`) y RLS
Todas las tablas `crm_*` tienen `ENABLE ROW LEVEL SECURITY` y políticas explícitas basadas en:
- `private.has_crm_access()`: Verifica usuario autenticado, perfil activo y asignación al módulo `slug = 'crm'` (o rol `ADMIN`).
- `private.crm_visibility_scope()`: Lee `crm_settings.visibility_scope` (`own` por defecto o `all`).
- `private.crm_can_access_record(assigned_to, created_by)`:
  - `ADMIN`: acceso global.
  - `USER` con `visibility_scope = 'own'`: solo registros propios (`created_by = auth.uid()`) o asignados (`assigned_to = auth.uid()`).
  - `USER` con `visibility_scope = 'all'`: acceso compartido del equipo comercial.
- `private.crm_can_access_event(...)`: Respeta bandera `is_private` (solo responsable, creador, participantes invitados o `ADMIN`).

### 3.4 Seguridad de APIs y Exportaciones
- Cada Route Handler bajo `/api/crm/**` invoca `verifyCrmApiRequest(request)` (en mutaciones verifica cabecera `Origin` contra CSRF).
- Endpoints de configuración (`/api/crm/config`) exigen `{ requireOrgAdmin: true }` (`ADMIN` global u `ORG_ADMIN` operando solo sobre su propia `organization_id`).
- Exportaciones CSV y Excel (`src/lib/crm/export.ts`) utilizan `exceljs` y neutralizan inyección de fórmulas (`=`, `+`, `-`, `@`, `\t`, `\r`).
- Ninguna política RLS de `public.profiles` fue relajada; los responsables asignables se resuelven del lado del servidor mediante `src/services/crm-users.service.ts` filtrando estrictamente por `organization_id`.

### 3.5 Arquitectura Multi-Empresa (Multi-Tenant)
- **Tablas corporativas**: `public.organizations`, `public.organization_modules` y columna `organization_id` en `public.profiles` y en las **18 tablas `crm_*`**.
- **Roles soportados**:
  - `ADMIN`: superadministrador global de Findex; administra `/admin/empresas` y cuenta con un **Selector de Empresa** en la barra superior del CRM (cookie `httpOnly` `crm_active_org_id` vía `POST /api/crm/organization`).
  - `ORG_ADMIN`: administrador de su propia empresa cliente; supervisa el CRM y edita etapas/catálogos/visibilidad **solo de su organización**, sin acceso al `/admin` global de Findex.
  - `USER`: opera estrictamente dentro de su `organization_id`.
- **Migraciones**:
  - `supabase/migrations/20261129_multitenant_organizations_up.sql` (esquema completo).
  - `supabase/migrations/20261129_multitenant_constraints_and_seed_up.sql` (constraints únicos por empresa, rol `ORG_ADMIN` y trigger de seed automático de catálogos CRM al crear nuevas empresas — ejecutar una vez en Supabase SQL Editor).
  - Tag de rollback previo a multi-empresa: `pre-multitenant`.

---

## 4. Manual de Administración

1. **Asignación de usuarios al CRM**:
   - Ingresar a **Panel Administrativo → Usuarios / Módulos**.
   - Asignar el módulo **Findex CRM** (`crm`) a cada ejecutivo que requiera acceso. No se crean usuarios aparte.
2. **Alcance de visibilidad del equipo**:
   - Dentro del CRM, ir a **Configuración → Parámetros generales**.
   - Seleccionar `own` (cada comercial ve su cartera) o `all` (cartera compartida). El cambio aplica inmediatamente en PostgreSQL RLS.
3. **Personalización comercial**:
   - Administrar etapas del Kanban (probabilidad por defecto, color, orden), orígenes de prospectos, tipos de actividad, productos/servicios Findex y catálogos dinámicos desde **Configuración**.

---

## 5. Manual de Usuario Comercial

1. **Acceso**: Desde el Dashboard de la intranet, hacer clic en la tarjeta **Findex CRM** (o navegar a `/intranet/modulos/crm`).
2. **Navegación interna**: Usar la barra lateral del CRM (10 secciones) sin perder el contexto. El botón **Volver a la Intranet** regresa al dashboard general.
3. **Prospección y conversión**: Crear prospectos en **Prospectos** y usar **Convertir** para generar automáticamente (sin duplicados por RUT/email) Empresa, Contacto y Oportunidad.
4. **Ficha 360°**: Hacer clic en cualquier empresa (o usar la búsqueda global superior) para ver KPIs, contactos, oportunidades, actividades, tareas, calendario, documentos adjuntos y notas en una sola vista.
5. **Pipeline Kanban**: Arrastrar oportunidades entre columnas en **Oportunidades**. Al cerrar como perdida solicita motivo; al cerrar como ganada actualiza automáticamente el estado de la empresa a cliente activo.
6. **Calendario y Tareas**: Alternar entre **Calendario general** y **Mi calendario**, cambiar entre vistas Mes/Semana/Día/Agenda y arrastrar eventos entre días para reprogramarlos.
7. **Importación y Reportes**: Importar empresas/contactos desde CSV o Excel con vista previa en **Empresas** / **Contactos**, y descargar cualquiera de los 13 reportes en CSV o `.xlsx` desde **Reportes**.

---

## 6. Datos Demostrativos (Solo Desarrollo / Staging)

La base de datos de producción **no contiene datos comerciales ficticios** (solo catálogos base). Si se requiere poblar un entorno de desarrollo/staging con registros de ejemplo:

```bash
ALLOW_CRM_DEMO_SEED=true node scripts/seed-crm-demo.mjs
```

---

## 7. Despliegue y Rollback

### Despliegue en Render.com
1. Las migraciones SQL ya fueron aplicadas en el proyecto Supabase `hnoxvlbsbneljjookohf`.
2. Subir el código a la rama `main` (`git push origin main`) para disparar el despliegue automático en Render.

### Plan de Rollback Seguro
Existe un tag de respaldo previo al CRM: `pre-findex-crm`.

1. **Rollback de código**:
   ```bash
   git checkout pre-findex-crm
   ```
2. **Rollback de base de datos y Storage** (solo si se requiere desinstalar completamente el CRM):
   - Ejecutar `supabase/migrations/20261129_findex_crm_storage_down.sql`.
   - Ejecutar `supabase/migrations/20261129_findex_crm_schema_down.sql`.
   - Ninguna tabla previa de la intranet (`profiles`, `reports`, `user_reports`, `modules`, `categories`) resulta afectada.
