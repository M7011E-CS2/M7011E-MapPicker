import Keycloak from 'keycloak-js';

const keycloak = new Keycloak({
  url: import.meta.env.VITE_KEYCLOAK_URL,  
  realm: import.meta.env.VITE_KEYCLOAK_REALM,                                    
  clientId: import.meta.env.VITE_KEYCLOAK_CLIENT_ID                       
});

// Runs keycloak.init() only once, even if called several times (e.g. React StrictMode
// runs effects twice in dev). Resolves to true when the user is logged in.
export const initializeKeycloak = (() => {
  let promise: Promise<boolean> | undefined;
  return (): Promise<boolean> => promise ||= keycloak.init({
    onLoad: 'login-required',
    checkLoginIframe: false,
    pkceMethod: 'S256'
  });
})();

export default keycloak;