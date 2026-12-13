// Central API configuration for ScamShieldAI
// - When VITE_API_URL is set, use it directly.
// - When running standalone Vite dev server on port 5173, point to local Express on port 5001.
// - On Vercel (production/preview) and `vercel dev`, use same-origin relative `/api/...` routes.
const isStandaloneViteDev =
  typeof window !== 'undefined' && window.location.port === '5173';

export const API_BASE_URL =
  import.meta.env.VITE_API_URL || (isStandaloneViteDev ? 'http://localhost:5001' : '');
