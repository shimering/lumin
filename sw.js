const LUMIN_CACHE = "lumin-dental-shell-v330";
const LUMIN_SHELL = [
  "/",
  "/manifest.webmanifest",
  "/icons/dental-icon-v1-32.png",
  "/icons/dental-icon-v1-180.png",
  "/icons/dental-icon-v1-192.png",
  "/icons/dental-icon-v1-512.png",
  "/icons/dental-icon-v1-maskable-512.png",
  "/lumin-app.css",
  "/lumin-accounts.js?v=1",
  "/lumin-accounts.css?v=1",
  "/lumin-consent-model.js?v=4",
  "/lumin-implant-consent.js?v=3",
  "/consent-print.html?v=6",
  "/lumin-consent-print-view.js?v=6",
  "/lumin-consent-print.js?v=7",
  "/lumin-consent-print.css?v=7",
  "/lumin-consent-pdf.mjs?v=4",
  "/lumin-consent-layout.js?v=2",
  "/lumin-consent-layout.css?v=2",
  "/vendor/html2canvas/html2canvas-1.4.1.min.js",
  "/vendor/pdf-lib-1.17.1.min.mjs",
  "/lumin-consents.js?v=13",
  "/lumin-consents.css?v=7",
  "/lumin-consent-document.js?v=7",
  "/lumin-consent-tables.js?v=3",
  "/lumin-consent-editor.js?v=6",
  "/lumin-consent-editor.css?v=9",
  "/vendor/quill/quill-2.0.2.js",
  "/vendor/quill/quill.core-2.0.2.css",
  "/vendor/dompurify/purify-3.4.17.min.js",
  "/assets/fonts/amiri/Amiri-Regular.ttf",
  "/lumin-dates.js?v=3",
  "/lumin-dates.css?v=1",
  "/lumin-loading.css?v=1",
  "/lumin-theme.css?v=30",
  "/lumin-backgrounds.css?v=1",
  "/lumin-dashboard-motion.js?v=3",
  "/lumin-dashboard-motion.css?v=2",
  "/lumin-dashboard-drawer.js?v=1",
  "/lumin-dashboard-drawer.css?v=1",
  "/lumin-whatsapp-actions.js?v=2",
  "/lumin-whatsapp-actions.css?v=2",
  "/lumin-appointment-status.js?v=2",
  "/lumin-appointment-status.css?v=3",
  "/lumin-appointment-operations.js?v=3",
  "/lumin-appointment-operations.css?v=2",
  "/lumin-appointment-details.js?v=4",
  "/lumin-appointment-details.css?v=2",
  "/lumin-loyalty.js?v=5",
  "/lumin-invoice-cards.js?v=3",
  "/lumin-invoice-cards.css?v=3",
  "/lumin-finance-sync.js?v=3",
  "/lumin-cash-flow.js?v=1",
  "/lumin-clinic-management.js?v=8",
  "/lumin-inventory-model.js?v=7",
  "/lumin-inventory-images.js?v=5",
  "/lumin-supplier-list-model.js?v=2",
  "/lumin-inventory-supplier.js?v=5",
  "/lumin-inventory.js?v=18",
  "/lumin-inventory.css?v=18",
  "/lumin-clinic-management.css?v=5",
  "/lumin-patient-scans.js?v=8",
  "/lumin-patient-scans.css?v=4",
  "/lumin-scan-worker.js",
  "/lumin-scan-viewer.js?v=4",
  "/vendor/three/build/three.module.js",
  "/vendor/three/build/three.core.js",
  "/vendor/three/examples/jsm/loaders/OBJLoader.js",
  "/vendor/three/examples/jsm/loaders/MTLLoader.js",
  "/vendor/three/examples/jsm/controls/OrbitControls.js",
  "/vendor/fflate/esm/browser.js",
  "/lumin-cash-flow.css?v=1",
  "/lumin-finance-sync.css?v=2",
  "/lumin-storage-sync.js?v=23",
  "/lumin-storage-sync.css?v=8",
  "/lumin-google-drive.js?v=2",
  "/lumin-r2.js?v=3",
  "/lumin-google-drive.css?v=1",
  "/lumin-modal-gestures.js?v=1",
  "/lumin-patient-swipe.js?v=2",
  "/lumin-patients.js?v=6",
  "/lumin-chart-sync.js?v=2",
  "/lumin-chart-media.js?v=23",
  "/lumin-xray-rotation.js?v=1",
  "/lumin-xray-rotation.css?v=1",
  "/lumin-tooth-notes.js?v=3",
  "/lumin-tooth-notes.css?v=5",
  "/lumin-chart-appointments.js?v=5",
  "/lumin-ortho-visits.js?v=3",
  "/lumin-ortho-visits.css?v=3",
  "/lumin-clinical-actions.js?v=15",
  "/lumin-quotation-model.js?v=1",
  "/lumin-dental-i18n.js?v=1",
  "/lumin-tooth-anatomy.js?v=4",
  "/lumin-tooth-images.css?v=3",
  "/assets/teeth-3d/implant.svg",
  "/assets/teeth-3d/incisor.webp",
  "/assets/teeth-3d/canine.webp",
  "/assets/teeth-3d/premolar.webp",
  "/assets/teeth-3d/molar.webp",
  "/assets/teeth-occlusal/incisor.png",
  "/assets/teeth-occlusal/canine.png",
  "/assets/teeth-occlusal/premolar.png",
  "/assets/teeth-occlusal/molar.png",
  "/lumin-quotation-view.js?v=5",
  "/lumin-quotations.js?v=6",
  "/lumin-quotations.css?v=7",
  "/lumin-clinical-actions.css?v=15",
  "/assets/ui-3d/dentition-adult.webp",
  "/assets/ui-3d/dentition-child.webp",
  "/assets/ui-3d/clinical-actions.webp",
  "/lumin-specialty-picker.js?v=3",
  "/assets/specialties-3d/dental-general.webp?v=2",
  "/assets/specialties-3d/dental-diagnosis.webp?v=2",
  "/assets/specialties-3d/dental-preventive.webp?v=2",
  "/assets/specialties-3d/dental-restorative.webp?v=2",
  "/assets/specialties-3d/dental-endodontics.webp?v=2",
  "/assets/specialties-3d/dental-crown.webp?v=2",
  "/assets/specialties-3d/dental-prosthodontics.webp?v=2",
  "/assets/specialties-3d/dental-implantology.webp?v=2",
  "/assets/specialties-3d/dental-periodontics.webp?v=2",
  "/assets/specialties-3d/dental-cosmetics.webp?v=2",
  "/assets/specialties-3d/dental-surgery.webp?v=2",
  "/assets/specialties-3d/dental-orthodontics.webp?v=2",
  "/assets/specialties-3d/dental-pediatric.webp?v=2",
  "/assets/specialties-3d/dental-imaging.webp?v=2",
  "/assets/specialties-3d/dental-oral-medicine.webp?v=2",
  "/lumin-chart-appointments.css?v=3",
  "/lumin-chart-dates.js?v=1",
  "/lumin-chart-dates.css?v=2",
  "/lumin-chart-media.css?v=9",
  "/lumin-media-teeth.js?v=2",
  "/lumin-media-teeth.css?v=1",
  "/lumin-patients.css?v=5",
  "/lumin-nav-motion.js?v=5",
  "/lumin-nav-motion.css?v=6",
  "/lumin-glass-surface.css?v=3",
  "/lumin-hr.css?v=1",
  "/lumin-mobile-nav.js?v=6",
  "/lumin-mobile-nav.css?v=7",
  "/vendor/lucide.min.js",
  "/vendor/supabase.js"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(LUMIN_CACHE)
      .then((cache) => Promise.allSettled(LUMIN_SHELL.map((url) => cache.add(url))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key.startsWith("lumin-dental-shell-") && key !== LUMIN_CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("message", (event) => {
  if (event.data?.type === "SKIP_WAITING") void self.skipWaiting();
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (
    url.origin !== self.location.origin ||
    url.pathname === "/r2" || url.pathname.startsWith("/r2/") ||
    url.pathname.startsWith("/push/onesignal/") ||
    url.pathname.endsWith("OneSignalSDKWorker.js") ||
    url.pathname.includes("OneSignal")
  ) return;

  // Public quotation navigations must never fall back to the clinic login or an offline copy.
  if (["/supplier-list", "/supplier-list/", "/supplier-list.html"].includes(url.pathname)) {
    event.respondWith(fetch(event.request,{cache:"no-store"}).catch(()=>new Response(
      '<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Supplier list unavailable</title><p>Connect to the internet to open this supplier list. / اتصل بالإنترنت لفتح قائمة المورد.</p>',
      {status:503,headers:{"Content-Type":"text/html; charset=utf-8","Cache-Control":"no-store"}}
    )));return;
  }
  if (["/quotation", "/quotation/", "/quotation.html", "/quotation-logo"].includes(url.pathname)) {
    event.respondWith(fetch(request, { cache: "no-store" }).catch(() => new Response(
      '<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Quotation unavailable</title><p>Connect to the internet to open this quotation. / اتصل بالإنترنت لفتح عرض الأسعار.</p>',
      { status: 503, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } }
    )));
    return;
  }

  if (url.pathname === "/app-version.json") {
    event.respondWith(fetch(request, { cache: "no-store" }));
    return;
  }

  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request)
        .then((response) => {
          const copy = response.clone();
          void caches.open(LUMIN_CACHE).then((cache) => cache.put(request, copy));
          return response;
        })
        .catch(async () => (await caches.match(request)) || (await caches.match("/")))
    );
    return;
  }

  event.respondWith(
    caches.match(request).then((cached) => {
      const network = fetch(request).then((response) => {
        if (response.ok) {
          const copy = response.clone();
          void caches.open(LUMIN_CACHE).then((cache) => cache.put(request, copy));
        }
        return response;
      });
      return cached || network;
    })
  );
});
