// Static HTML deployment: use the plain-script Vercel Web Analytics integration.
// The local development server does not serve Vercel's analytics endpoint.
if (!['localhost', '127.0.0.1', '::1', '[::1]'].includes(location.hostname)) {
  window.va = window.va || function () { (window.vaq = window.vaq || []).push(arguments); };
  const script = document.createElement('script');
  script.src = '/_vercel/insights/script.js';
  script.defer = true;
  document.head.appendChild(script);
}
