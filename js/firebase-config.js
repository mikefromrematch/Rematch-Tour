/* Firebase project settings for live share links.
 * From Firebase console → Project settings → Your apps → Web app → "firebaseConfig".
 * These values are safe to publish; access is controlled by firestore.rules. */
window.FIREBASE_CONFIG = {
  apiKey: 'AIzaSyCJG0U8HQ1TmSqJBMMDqZi5q2GFSWr0r_8',
  authDomain: 'rematch-tour-d8c2a.firebaseapp.com',
  projectId: 'rematch-tour-d8c2a',
  storageBucket: 'rematch-tour-d8c2a.firebasestorage.app',
  messagingSenderId: '810931890757',
  appId: '1:810931890757:web:d6174d2cc3813164ce512c',
};

/* App Check site key (reCAPTCHA Enterprise / Fraud Defense key in the rematch-tour-d8c2a Cloud project,
 * public by design). Guards the AI features (flyer, advance
 * email, receipts) once Firebase enforces App Check for AI Logic. Empty = App Check off. */
window.RECAPTCHA_SITE_KEY = '6LdcE0UuAAAAABvXmrpBjgURmv2kupNwR7g73uHa';

/* Admin accounts: can see and edit every tour in the app (once their email is verified).
 * Must match the isAdmin() list in firestore.rules. */
window.ADMIN_EMAILS = ['mike@rematchtheband.com'];
