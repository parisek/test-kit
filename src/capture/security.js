// The browser side of the `security` artifact (R6.68): the `http:` requests of the cell, then one read of the navigation
// response, the cookies of the context and the settled DOM. The record is pure (`src/security/collect.js`).
import { securityRecord, MIXED_ATTRIBUTES } from '../security/collect.js';

const MAX_URLS = 10_000;

export function watchSecurity(page) {
  const requests = [];
  const onRequest = request => { const url = request.url(); if (url.startsWith('http:') && requests.length < MAX_URLS) requests.push(url); };
  page.on('request', onRequest);
  return {
    async read({ context, response }) {
      page.off('request', onRequest);
      let cookies = null;
      // R6.68: a list that cannot be read is null, never empty.
      try { cookies = await context.cookies(); } catch { cookies = null; }
      const dom = await page.evaluate(({ attributes, max }) => {
        const urls = [];
        for (const [tag, attribute] of Object.entries(attributes)) {
          const selector = tag === 'link' ? 'link[rel~="stylesheet" i][href]' : `${tag}[${attribute}]`;
          for (const node of document.querySelectorAll(selector)) {
            if (urls.length >= max) break;
            try { const url = new URL(node.getAttribute(attribute), document.baseURI).href; if (url.startsWith('http:')) urls.push({ element: tag, url }); } catch { /* Not a URL. */ }
          }
        }
        const meta = [...document.querySelectorAll('meta[http-equiv]')].find(node => node.getAttribute('http-equiv').trim().toLowerCase() === 'content-security-policy');
        return { urls, metaCsp: meta ? meta.getAttribute('content') ?? '' : null };
      }, { attributes: MIXED_ATTRIBUTES, max: MAX_URLS });
      return securityRecord({ url: response.url(), headers: response.headers(), cookies, dom, requests });
    },
  };
}
