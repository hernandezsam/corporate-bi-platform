# Motor Universal de Módulos Corporativos — Findex

Guía técnica y operativa para incorporar, administrar y mantener módulos independientes dentro de la intranet de **Findex**.

---

## 1. Arquitectura General

La intranet de Findex actúa como **contenedor y administrador corporativo** (autenticación Supabase SSR, navegación, permisos RLS, favoritos y visor unificado), mientras cada módulo se desarrolla de forma desacoplada.

### Tipos de módulos soportados

| Tipo (`module_type`) | Modo de renderizado (`render_mode`) | Visor | Uso principal |
| :--- | :--- | :--- | :--- |
| `POWERBI` | `POWERBI_IFRAME` | `PowerBIViewer` | Informes Power BI embebidos con validación HTTPS y allowlist |
| `APP` | `INTERNAL_COMPONENT` | Registro controlado (`src/modules/registry.ts`) | Aplicaciones React/TypeScript independientes (simuladores, analizadores) |
| `TOOL` | `INTERNAL_COMPONENT` | Registro controlado (`src/modules/registry.ts`) | Utilidades corporativas rápidas (calculadoras UF/IVA, conversores) |
| `HTML` | `EXTERNAL_IFRAME` | `HTMLViewer` | Dashboards HTML/CSS/JS alojados externamente con `iframe sandbox` estricto |
| `PDF` | `PDF_VIEWER` | `PDFViewer` | Documentos PDF corporativos con descarga controlada |

### Estructura de carpetas

```text
src/
  types/modules.ts                # Tipos, etiquetas y render modes
  services/
    modules.service.ts            # Consultas server-side (catálogo sin source_url, visor por slug/id)
    permissions.service.ts        # Verificación explícita de acceso adicional a RLS
    powerbi.service.ts            # Servicio Power BI existente (conservado intacto)
  modules/
    registry-meta.ts              # Metadatos server-safe de apps nativas registradas
    registry.ts                   # Registro dinámico cliente (next/dynamic)
    ModuleRenderer.tsx            # Motor central que despacha al visor seguro
    shared/                       # ModuleContainer, ModuleHeader, ModuleLoading, ModuleError
    powerbi/PowerBIViewer.tsx
    html/HTMLViewer.tsx
    documents/PDFViewer.tsx
    applications/
      margin-simulator/           # APP demo funcional: Simulador de Margen y Punto de Equilibrio
      uf-iva-tool/                # TOOL demo funcional: Calculadora Financiera UF / IVA
```

---

## 2. Cómo incorporar una nueva Aplicación React Independiente (ej. Analizador de Cuentas Contables)

No es necesario modificar rutas, sidebar, autenticación ni control de permisos. Solo siga estos **4 pasos**:

1. **Cree su aplicación aislada** en `src/modules/applications/accounting-analyzer/AccountingAnalyzerApp.tsx`:
   ```tsx
   "use client";
   import type { RegisteredModuleProps } from "@/types/modules";

   export default function AccountingAnalyzerApp({ module, profile }: RegisteredModuleProps) {
     return (
       <div className="space-y-4">
         <h2 className="text-lg font-semibold text-[#0D1B2A]">{module.name}</h2>
         {/* Lógica propia de la aplicación */}
       </div>
     );
   }
   ```
2. **Registre sus metadatos** en `src/modules/registry-meta.ts`:
   ```ts
   {
     key: "accounting-analyzer",
     label: "Analizador de Cuentas Contables",
     description: "Análisis detallado de cuentas mayores y variaciones mensuales.",
     moduleType: "APP",
     defaultIcon: "FileSpreadsheet",
     defaultCategory: "Finanzas",
     version: "1.0.0",
   }
   ```
3. **Registre su carga dinámica** en `src/modules/registry.ts`:
   ```ts
   "accounting-analyzer": dynamic(
     () => import("@/modules/applications/accounting-analyzer/AccountingAnalyzerApp"),
     { loading: () => createElement(ModuleLoading, { label: "Cargando Analizador..." }) }
   ),
   ```
4. **Actívela desde el panel administrativo** (`/admin/modulos`):
   - Clic en **Nuevo módulo** → Tipo **Aplicación React nativa** → seleccione *Analizador de Cuentas Contables* → elija categoría, icono y usuarios autorizados → **Crear módulo**.

---

## 3. Cómo incorporar Aplicaciones HTML Externas o Documentos PDF

Por seguridad (OWASP Top 10), la intranet **nunca ejecuta HTML arbitrario** ni utiliza `dangerouslySetInnerHTML`, y exige dominios explícitamente autorizados en las variables de entorno (tanto en `.env.local` como en **Render.com**):

### Aplicaciones HTML externas y Google AppSheet (`HTML`)
1. En `/admin/modulos` → **Nuevo módulo** → Tipo **App HTML externa**.
2. Ingrese la URL HTTPS pública (ej. `https://www.appsheet.com/start/<app-id>` o `https://apps.findex.cl/mi-dashboard`).
3. **Google AppSheet**: los dominios `www.appsheet.com` y `*.appsheet.com` vienen preautorizados y el formulario aplica automáticamente los permisos seguros de `sandbox` cross-origin (`allow-scripts`, `allow-same-origin`, `allow-forms`, `allow-popups`, `allow-popups-to-escape-sandbox`, `allow-downloads`) manteniendo aislamiento total del DOM, cookies y sesión de Findex.
   - En el editor de AppSheet habilite **Allow app embedding** (*Settings → Security → Options*).
   - Si una app AppSheet exige inicio de sesión Google/Microsoft, el botón **Abrir en pestaña** del visor permite abrirla directamente sin bloqueos de cookies de terceros.
4. Para cualquier otro dominio nuevo, deje marcada la opción **Autorizar y habilitar el dominio automáticamente al guardar**: se registrará en `public.allowed_module_hosts` y se inyectará al instante en la política CSP (`frame-src`) sin redesplegar.
5. Puede administrar o revocar dominios en cualquier momento desde el botón **Dominios autorizados** en `/admin/modulos`.

### Documentos PDF (`PDF`)
- **Subida directa segura (recomendado)**: Desde `/admin/modulos` (crear o editar módulo) el administrador puede subir archivos `.pdf` de hasta **20 MB** mediante `POST /api/admin/modules/upload-pdf`.
  - El servidor verifica extensión `.pdf`, tipo MIME y firma binaria (`%PDF-`), y almacena el archivo en el bucket privado `corporate-documents` de Supabase Storage.
  - Los usuarios autorizados visualizan el PDF a través de `/api/modules/[id]/document`, que valida sesión activa, RLS y asignación en cada solicitud.
  - Si se reemplaza el archivo o se elimina el módulo, el PDF anterior se elimina automáticamente de Storage.
- **URL externa HTTPS (alternativa)**: También puede enlazar un PDF en Supabase Storage (`*.supabase.co`) o en dominios configurados en `ALLOWED_DOCUMENT_HOSTS` / `NEXT_PUBLIC_ALLOWED_DOCUMENT_HOSTS`.
- En `/admin/modulos` puede activar o desactivar el botón **Descargar PDF** por documento (`config.allow_download`).

---

## 4. Seguridad y Compatibilidad

- **Doble capa de permisos**: Row Level Security (RLS) en `public.modules` y `public.user_modules` + validación en servidor (`permissions.service.ts`).
- **Mínimo privilegio en payload**: El layout y catálogo de intranet no serializan `source_url` hasta abrir el visor `/intranet/modulos/[slug]`.
- **Protección anti-tamper en favoritos**: El trigger `trg_user_modules_prevent_tamper` permite a los usuarios actualizar únicamente `is_favorite` sobre sus propios módulos asignados.
- **Compatibilidad hacia atrás**:
  - Las tablas originales `public.reports` y `public.user_reports` permanecen intactas.
  - Los enlaces antiguos `/intranet/reportes/[id]` redirigen automáticamente a `/intranet/modulos/[slug]`.
  - `/admin/informes` y `/admin/informes/[id]` redirigen automáticamente a `/admin/modulos` y `/admin/modulos/[id]`.

---

## 5. Reversión Segura (Rollback)

Si alguna vez necesitara volver al estado previo al Motor Universal de Módulos:

1. **Código (Git)**:
   ```bash
   git checkout pre-universal-modules
   # O para revertir en la rama actual sin reescribir historial:
   git revert --no-commit pre-universal-modules..HEAD
   ```
2. **Base de datos (Supabase)**:
   Ejecute `supabase/migrations/20261128_universal_modules_down.sql` en el SQL Editor de Supabase. Las tablas `reports` y `user_reports` originales nunca fueron modificadas ni eliminadas.
