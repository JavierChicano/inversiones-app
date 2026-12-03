/**
 * Constantes del modo privacidad (importes difuminados).
 *
 * Este módulo NO lleva 'use client' a propósito: lo importan tanto app/layout.js (componente de
 * servidor) como context/PrivacyContext.js (cliente). Un valor exportado desde un módulo
 * 'use client' llega al servidor como una referencia de cliente (una función), no como su valor,
 * y al interpolarlo en el script de abajo generaba JavaScript inválido.
 */

export const PRIVACY_STORAGE_KEY = 'privacy-mode';
export const PRIVACY_HTML_ATTR = 'data-privacy';

/**
 * Script inline que se ejecuta antes del primer pintado: si el modo privacidad estaba activo,
 * marca <html> para que los importes ya salgan difuminados al recargar (sin parpadeo).
 */
export const PRIVACY_INIT_SCRIPT = `try{if(localStorage.getItem(${JSON.stringify(PRIVACY_STORAGE_KEY)})==='on'){document.documentElement.setAttribute(${JSON.stringify(PRIVACY_HTML_ATTR)},'on')}}catch(e){}`;
