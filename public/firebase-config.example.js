// Copy to firebase-config.js (git-ignored) and paste your web app config from
// Firebase console -> Project settings -> Your apps -> Web app.
// These values identify the project; they are not secrets. Access is enforced
// by Firestore rules and App Check, not by hiding this file.
export const firebaseConfig = {
  apiKey: '<FIREBASE_WEB_API_KEY>',
  authDomain: '<PROJECT_ID>.firebaseapp.com',
  projectId: '<PROJECT_ID>',
  storageBucket: '<PROJECT_ID>.firebasestorage.app',
  messagingSenderId: '<SENDER_ID>',
  appId: '<APP_ID>',
};

// Fraud Defense (reCAPTCHA Enterprise) site key for App Check. '' = off, but AI Logic enforces App Check.
export const appCheckSiteKey = '';

// Gemini model used by AI Logic. Check the console for current free models.
export const aiModel = 'gemini-3.5-flash-lite';

// Optional: free OMDb key (https://www.omdbapi.com/apikey.aspx) to show IMDb ratings.
// It is visible to visitors like the rest of this file; '' = show only the IMDb link.
export const omdbKey = '';

// Optional: donation links, shown in Settings. '' = hidden.
// Stripe: Dashboard -> Payment Links (https://buy.stripe.com/...). PayPal: https://paypal.me/<name>.
export const donate = { stripe: '', paypal: '' };

// Address for the feedback button in Settings (visible to everyone). Empty = no button.
export const feedback = '';
