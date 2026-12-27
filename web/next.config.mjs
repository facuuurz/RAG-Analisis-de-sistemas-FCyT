/** @type {import('next').NextConfig} */
export default {
  reactStrictMode: false,
  poweredByHeader: false,
  // Las imágenes del mapa casi no cambian: que no se vuelvan a bajar en cada visita.
  headers: async () => [
    { source: "/mapa/:archivo*", headers: [{ key: "cache-control", value: "public, max-age=86400, stale-while-revalidate=604800" }] },
  ],
};
