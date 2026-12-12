/**
 * In-app legal copy for Ghost Mode.
 *
 * *** DRAFT — REQUIRES COUNSEL REVIEW ***
 * Do not publish these texts as final privacy/terms until reviewed by qualified
 * counsel. Host reviewed documents at a public URL and update App Store Connect.
 * This copy reflects intended product behavior; it does not invent guarantees
 * beyond what the current implementation supports.
 */

const DRAFT_BANNER =
  'DRAFT FOR REVIEW ONLY — Not final legal advice. Do not treat this as a published privacy policy or terms of use until counsel has reviewed and approved it.';

export const LEGAL_DOCUMENTS = {
  safety: {
    id: 'safety',
    badge: 'Your wellbeing',
    title: 'Safety Disclaimer',
    subtitle:
      'Ghost Mode is here to support your healing journey — gently, and with clear boundaries.',
    highlight:
      'Ghost Mode is not therapy, medical advice, or crisis support. If you feel unsafe or may hurt yourself, contact emergency services or a crisis hotline immediately.',
    sections: [
      {
        title: 'What Ghost Mode is',
        body:
          'Ghost Mode offers journaling, mood tracking, reminders, and supportive coaching-style messages to help you stay in no-contact. It is a self-help tool — not a replacement for professional care.',
      },
      {
        title: 'When to reach out for help',
        body:
          'If you are in crisis, thinking about harming yourself or someone else, or need immediate support, please contact local emergency services (such as 911 in the U.S.) or a crisis hotline in your country (for example, call or text 988 in the U.S. or Canada). You deserve real-time help from trained professionals.',
      },
      {
        title: 'AI Coach limits',
        body:
          'The AI Coach can offer calm encouragement, but it cannot diagnose conditions, prescribe treatment, or respond to emergencies. If something feels overwhelming, pause and talk to someone you trust or a licensed provider.',
      },
    ],
    footer:
      'You are not alone. Reaching out for help is a sign of strength, not weakness.',
  },
  privacy: {
    id: 'privacy',
    badge: 'Privacy · DRAFT',
    title: 'Privacy Policy (Draft)',
    subtitle:
      'We believe your healing journey is personal. This draft explains how Ghost Mode is designed to handle your information.',
    highlight: DRAFT_BANNER,
    sections: [
      {
        title: 'What we collect',
        body:
          'Depending on which features you use, Ghost Mode may process journal entries, mood logs, streak and achievement data, reminder preferences, AI Coach conversation text, optional saved coach memories, optional recovery context (streak day, today’s mood, recovery goal), account details (such as name and email), subscription entitlement status from Apple/RevenueCat, and — if you use Voice Coach — microphone audio you choose to record for a turn. We do not collect payment card numbers in the app; Apple processes payments.',
      },
      {
        title: 'AI-generated coaching',
        body:
          'When you send an ordinary AI Coach message, recent conversation text may be sent to the Ghost Mode backend. If OpenAI is configured on the server, the backend asks OpenAI for a reply. The app does not embed OpenAI API keys. Coach replies are AI-generated and may be inaccurate. Crisis-detected messages are answered with on-device safety copy and are not sent for coaching completion.',
      },
      {
        title: 'Microphone and voice processing',
        body:
          'Voice Coach requests microphone permission only when you start a voice session. Audio you record for a turn may be uploaded to the Ghost Mode backend for speech-to-text and, when configured, speech synthesis. Audio is processed to provide the feature you requested. Do not assume recordings are retained indefinitely on the server; the current design meters usage and processes audio for the active request. Device OS permission settings control access to the microphone.',
      },
      {
        title: 'Cloud synchronization',
        body:
          'Cloud authentication and synchronization are optional and controlled by feature flags. When enabled and you sign in with a cloud account, selected account-scoped recovery data may sync through Firebase according to the project’s security rules. Until cloud features are enabled for your build, data primarily remains on-device (AsyncStorage). Silent migration of legacy data without consent is not performed.',
      },
      {
        title: 'Journaling and emotional wellness data',
        body:
          'Journal entries and mood history are treated as sensitive personal wellness information. Journal text is not included in AI Coach requests. Previously saved journals and mood history remain readable in the app without a paid subscription. You can delete entries in the app; device backups outside Ghost Mode are outside our control.',
      },
      {
        title: 'Consent-based AI memory',
        body:
          'Saved memories are short preferences you choose to keep. Sharing them with the AI Coach is optional and off by default. Memory consent is independent of subscription status. When sharing is on, sanitized memories may be included with ordinary coach requests (not crisis). You can view and delete memories in Settings.',
      },
      {
        title: 'Subscriptions, billing, and cancellation',
        body:
          'Optional Ghost Mode Pro subscriptions are billed by Apple through the App Store. Ghost Mode does not store your card details. Manage or cancel in your Apple ID subscriptions settings. Server-side App Store / RevenueCat notifications may update entitlement status. Refunds follow Apple’s policies.',
      },
      {
        title: 'Data retention and account deletion',
        body:
          'On-device data remains until you delete it or delete your account/local data in Settings. Delete account removes Ghost Mode data stored by the app on that device for that account. Logging out does not by itself wipe local data. Deleting in-app data does not erase copies already processed by third-party providers (for example OpenAI request processing) or device/iCloud backups.',
      },
      {
        title: 'AI limitations and emergency resources',
        body:
          'Ghost Mode is not therapy, medical advice, or crisis support. Crisis resources (including 988 guidance in supported regions) remain available without payment or AI quota. If you may be unsafe, contact emergency services immediately.',
      },
      {
        title: 'Third-party service providers',
        body:
          'Depending on configuration, Ghost Mode may use: Apple (App Store, StoreKit, notifications), RevenueCat (subscription status), Firebase (authentication/sync when enabled), Railway or similar hosting for the backend, OpenAI (text and optional voice models when keys are configured on the server), and Expo/EAS for builds. Each provider processes data under its own terms and policies.',
      },
      {
        title: 'Children’s privacy',
        body:
          'Ghost Mode is intended for people 13 and older. Before creating an account, you must confirm that you are 13 or older. That confirmation is your own statement. Ghost Mode does not ask for your birth date and does not verify your age.',
      },
      {
        title: 'Contact',
        body:
          'If you have questions about this draft policy, contact Mealcolist Jones at mealcolistjones@yahoo.com.',
      },
    ],
    footer:
      'DRAFT — Thank you for trusting Ghost Mode with your healing space. Final policy pending counsel review.',
  },
  terms: {
    id: 'terms',
    badge: 'Terms · DRAFT',
    title: 'Terms of Use (Draft)',
    subtitle:
      'These draft terms describe how Ghost Mode is meant to be used and what you can expect from the app.',
    highlight: DRAFT_BANNER,
    sections: [
      {
        title: 'Using Ghost Mode',
        body:
          'Ghost Mode is provided for personal, non-commercial use to support no-contact and emotional healing. You agree to use the app responsibly and not rely on it for medical, legal, or crisis decisions.',
      },
      {
        title: 'AI-generated content',
        body:
          'AI Coach and Voice Coach outputs are generated by software and may be incomplete or incorrect. They are not professional advice. You remain responsible for how you use the content.',
      },
      {
        title: 'Subscriptions',
        body:
          'Proposed Ghost Mode Pro pricing is $4.99 per month or $39.99 per year, subject to App Store localized pricing. Subscriptions auto-renew unless cancelled at least 24 hours before the end of the current period through Apple. Feature availability depends on server entitlements and feature flags. Free recovery tools (journaling, mood tracking, streaks, crisis resources, and saved history) are intended to remain available without a subscription.',
      },
      {
        title: 'Acceptable use and usage limits',
        body:
          'To protect service quality and operating costs, Ghost Mode may enforce AI message, voice, and spending limits. Attempting to bypass limits (including by spoofing account identity) is not allowed. Limits may change; unlimited AI usage is not promised.',
      },
      {
        title: 'Limitations of liability',
        body:
          'Ghost Mode is provided on an “as is” basis. To the extent permitted by law, we are not liable for indirect or consequential damages arising from your use of the app. These draft terms may be updated as the product evolves.',
      },
      {
        title: 'Emergency and crisis',
        body:
          'If you are in danger or in crisis, contact local emergency services or a crisis hotline. Ghost Mode’s crisis messages are informational safety redirects, not emergency services.',
      },
    ],
    footer:
      'DRAFT — We’re building Ghost Mode with care for your healing journey. Final terms pending counsel review.',
  },
};

export function getLegalDocument(documentId) {
  return LEGAL_DOCUMENTS[documentId] ?? null;
}

export const LEGAL_DOCUMENTS_ARE_DRAFTS = true;
