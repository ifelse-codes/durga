// True only when running under `npm run dev:fake` (Vite mode "fake").
export const isTestData = import.meta.env.MODE === 'fake';
