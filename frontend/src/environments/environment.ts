// Desarrollo local contra la API real (ng serve usa proxy.conf.json → http://localhost:3000).
export const environment = {
  mode: 'api' as 'api' | 'demo',
  apiUrl: ''
};
