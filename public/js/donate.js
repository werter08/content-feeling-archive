// Donation links from firebase-config.js. Only Stripe and PayPal pages are accepted:
// people pay there, no card data ever touches this site.
const SERVICES = [
  ['stripe', 'Stripe', ['buy.stripe.com', 'donate.stripe.com']],
  ['paypal', 'PayPal', ['paypal.me', 'www.paypal.me', 'paypal.com', 'www.paypal.com']],
];

/** { stripe, paypal } -> [{ name, url }], skipping empty, unknown and Stripe test links. */
export function donateLinks(cfg) {
  return SERVICES.flatMap(([key, name, hosts]) => {
    let u;
    try { u = new URL(cfg?.[key]); } catch { return []; }
    return u.protocol === 'https:' && !u.username && hosts.includes(u.hostname) && !u.pathname.startsWith('/test_') ? [{ name, url: u.href }] : [];
  });
}

/** mailto: link for a plain address, or '' when there is none. */
export const feedbackLink = (email, subject) => (/^[\w.+-]+@[\w-]+(\.[\w-]+)+$/.test(email || '') ? `mailto:${email}?subject=${encodeURIComponent(subject)}` : '');
