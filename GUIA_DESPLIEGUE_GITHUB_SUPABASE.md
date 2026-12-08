# Guía de Despliegue: Almacén y Centro de Mando Emaús (GitHub Pages + Supabase)

Esta carpeta `app_emaus` es una **PWA (Aplicación Web Progresiva)** sin necesidad de compilación (`npm` o servidores propios). Puedes probarla ahora mismo de forma local o publicarla en 10 minutos para que todo el equipo la instale en sus celulares.

---

## Parte 1: Prueba rápida en tu PC (sin internet ni cuentas)

1. Puedes hacer doble clic directo en `index.html` o ejecutar `abrir_app_local.ps1` (PowerShell) para abrir `http://localhost:8080/`.
2. Ingresa en **Modo Local / Demo Viva** con:
   - **Celular:** `999000111`
   - **PIN:** `1234`
3. Explora las 16 cajas, prueba el contador `+ / -`, cambia `Caminantes` / `Servidores`, importa o exporta `Emaus_Inventario_Maestro_V1.xlsx` y revisa las 16 etiquetas QR.

---

## Parte 2: Configurar Base de Datos Segura en Tiempo Real (Supabase Gratis)

1. Crea una cuenta gratuita en [supabase.com](https://supabase.com) y pulsa **New Project** (ej. nombre: `emaus-nsr-logistica`, región cercana como `São Paulo`, contraseña de BD segura que guardes aparte).
2. Espera ~1 minuto a que el proyecto quede activo.
3. En el menú izquierdo ve a **SQL Editor > New Query**:
   - Copia todo el contenido de `supabase/01_schema_y_seguridad.sql`, pégalo y pulsa **Run**. Verifica que diga `Success`.
   - Abre otra consulta (**New Query**), copia todo el contenido de `supabase/02_seed_emaus.sql`, pégalo y pulsa **Run**. Esto cargará las **16 cajas**, **155 SKUs**, **180 líneas de stock** y el usuario coordinador inicial (`999000111` / PIN `1234`).
4. En el menú izquierdo ve a **Project Settings > API**:
   - Copia tu **Project URL** (`https://xxxx.supabase.co`).
   - Copia tu **anon public** key (`eyJ...`). *(Nunca copies la `service_role` key en el frontend).*
5. Abre `js/config.js` y pega esos dos valores dentro de `supabaseUrl` y `supabaseAnonKey`.
   - **Importante de seguridad:** Apenas inicies sesión por primera vez en Supabase (`999000111` / `1234`), entra a **Centro de Mando > Usuarios y Roles**, crea tu propio usuario `COORDINADOR` con tu celular y PIN personal, y desactiva o cambia el PIN del usuario inicial `999000111`.

---

## Parte 3: Publicar en GitHub Pages e Instalar en Celulares

1. Crea un repositorio en GitHub (ej. `emaus-nsr-almacen`).
2. Sube **únicamente el contenido de la carpeta `app_emaus/`** a la raíz del repositorio (`index.html`, `manifest.webmanifest`, `sw.js`, `icon.svg`, `css/`, `js/`).
   - *Recomendación:* No hace falta subir los archivos `.sql` al repositorio público de GitHub; déjalos solo en tu Google Drive por orden. Nunca subas archivos Excel con teléfonos de caminantes ni claves `service_role`.
3. En GitHub ve a **Settings > Pages > Source: Deploy from a branch (`main` / `(root)`)** y guarda.
4. En ~1 minuto GitHub te dará el enlace público (ej. `https://tu-usuario.github.io/emaus-nsr-almacen/`).
5. **Instalar en celular:**
   - **Android (Chrome):** abre el enlace y toca **"Instalar App"** (o menú `⋮ > Instalar aplicación`).
   - **iPhone (Safari):** abre el enlace, toca el botón **Compartir** y elige **"Agregar a pantalla de inicio"**.
6. **Imprimir QRs de las 16 Cajas:** entra a **Centro de Mando > Etiquetas QR**, verifica que el campo **URL base** tenga tu enlace de GitHub Pages y pulsa **Imprimir Etiquetas**. Al escanear cualquier caja con la cámara del celular se abrirá directamente esa caja en la app.
